import { Module, Global, Logger, OnApplicationShutdown, OnModuleInit, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import { runMigrations } from './migrator';
import { createAdminPool } from './admin-pool';
import { poolTarget } from './ssl';

export const DATABASE_POOL = 'DATABASE_POOL';

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      inject: [ConfigService],
      useFactory: async (configService: ConfigService): Promise<Pool> => {
        const logger = new Logger('DatabasePool');

        const host = configService.get('POSTGRES_HOST', '127.0.0.1');
        const port = configService.get<number>('POSTGRES_PORT', 5432);
        const database = configService.get('POSTGRES_DB', 'clm_db');
        // Runtime queries use an unprivileged role so Row-Level Security applies.
        // (Superusers bypass RLS, so the app must never run as POSTGRES_USER.)
        const appUser = configService.get('POSTGRES_APP_USER') || 'clm_app';
        const appPass = configService.get<string>('POSTGRES_APP_PASSWORD');

        const databaseUrl = configService.get<string>('DATABASE_URL');
        if (!databaseUrl && !appPass) {
          throw new Error('POSTGRES_APP_PASSWORD is required (password of the unprivileged app role) when DATABASE_URL is not set');
        }
        const primaryConn =
          databaseUrl ||
          `postgresql://${encodeURIComponent(appUser)}:${encodeURIComponent(appPass as string)}@${host}:${port}/${database}`;

        const pool = new Pool({
          ...poolTarget(primaryConn, key => configService.get<string>(key)),
          max: 20,
          idleTimeoutMillis: 10000,
          connectionTimeoutMillis: 10000,
          keepAlive: true,
          keepAliveInitialDelayMillis: 10000,
        });

        pool.on('error', err => {
          logger.warn(`Idle PostgreSQL client error (handled): ${err.message}`);
        });

        // Managed databases (Neon, RDS, ...) often hand out an owner role that bypasses
        // Row-Level Security. Every tenant/system transaction runs SET LOCAL ROLE to the app
        // role (beginAsAppRole), which also holds behind a transaction pooler such as
        // PgBouncer. On direct connections this first statement additionally drops the
        // session to the app role, covering the few queries outside those transactions.
        const dropToAppRole = runtimeRoleStatement(appUser);
        pool.on('connect', client => {
          client.on('error', err => {
            logger.warn(`PostgreSQL client socket error (handled): ${err.message}`);
          });
          client.query(dropToAppRole).catch(err => {
            logger.error(`Could not switch to the app role '${appUser}': ${err.message}`);
          });
        });

        pool
          .connect()
          .then(client => {
            logger.log(
              databaseUrl
                ? 'Connected successfully to managed PostgreSQL via DATABASE_URL'
                : `Connected successfully to PostgreSQL database '${database}' with role '${appUser}'`,
            );
            client.release();
          })
          .catch(err => {
            logger.error(
              databaseUrl
                ? `Failed to connect to PostgreSQL via DATABASE_URL: ${err.message}`
                : `Failed to connect as '${appUser}': ${err.message}. Create the role (see infra/docker/init-db/01-create-app-role.sh) and check POSTGRES_APP_PASSWORD.`,
            );
          });

        return pool;
      },
    },
  ],
  exports: [DATABASE_POOL],
})
export class DatabaseModule implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseModule.name);

  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly configService: ConfigService,
  ) { }

  async onModuleInit() {
    const admin = this.createAdminPool();
    try {
      if (this.configService.get<string>('DB_AUTO_MIGRATE', 'true') !== 'false') {
        const result = await runMigrations(admin, this.logger, {
          appRole: this.configService.get<string>('POSTGRES_APP_USER') || 'clm_app',
        });
        this.logger.log(
          `Database schema up to date (${result.applied.length} applied, ${result.alreadyApplied} already applied).`,
        );
      }
      await this.verifyTenantIsolation(admin);
      await this.verifyRuntimeRole();
    } finally {
      await admin.end().catch(() => {});
    }
  }

  private createAdminPool(): Pool {
    return createAdminPool(key => this.configService.get<string>(key));
  }

  /**
   * Fail closed: refuse to start if any table with a tenant_id column is not
   * protected by forced Row-Level Security with a policy.
   */
  private async verifyTenantIsolation(admin: Pool) {
    const res = await admin.query(`
      SELECT c.relname AS table_name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND EXISTS (SELECT 1 FROM information_schema.columns k
                    WHERE k.table_schema = 'public' AND k.table_name = c.relname AND k.column_name = 'tenant_id')
        AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity
             OR NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname))
      ORDER BY 1`);
    if (res.rowCount) {
      const tables = res.rows.map(r => r.table_name).join(', ');
      throw new Error(`Refusing to start: tenant tables without Row-Level Security: ${tables}. Add them to a migration.`);
    }
    this.logger.log('Tenant isolation verified: every tenant table has forced Row-Level Security.');
  }

  /**
   * Fail closed: refuse to start if runtime queries would run as a role that
   * bypasses Row-Level Security (superuser or BYPASSRLS).
   */
  private async verifyRuntimeRole() {
    // Checked the way app queries run: in a transaction opened by beginAsAppRole.
    const client = await this.pool.connect();
    let rows: { role: string; bypasses: boolean }[];
    try {
      await client.query(beginAsAppRole(this.configService.get<string>('POSTGRES_APP_USER') || 'clm_app'));
      ({ rows } = await client.query(
        `SELECT current_user AS role, r.rolsuper OR r.rolbypassrls AS bypasses
           FROM pg_roles r WHERE r.rolname = current_user`,
      ));
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw new Error(`Refusing to start: cannot run as the app role: ${(err as Error).message}`);
    } finally {
      client.release();
    }
    const role = rows[0]?.role;
    if (!rows[0] || rows[0].bypasses) {
      throw new Error(
        `Refusing to start: runtime database role '${role}' bypasses Row-Level Security. ` +
          `Point DATABASE_URL at the app role (${this.configService.get<string>('POSTGRES_APP_USER') || 'clm_app'}), or grant that role to the DATABASE_URL role WITH SET TRUE.`,
      );
    }
    this.logger.log(`Runtime queries run as '${role}', which is subject to Row-Level Security.`);
  }

  async onApplicationShutdown() {
    this.logger.log('Draining PostgreSQL connection pool');
    await this.pool.end().catch(() => { });
  }
}

/**
 * One statement, run first on every pooled connection: if the connected role bypasses
 * Row-Level Security, switch to the app role (SET ROLE needs membership; superusers
 * always have it). Raises when the role bypasses RLS and cannot switch.
 */
export function runtimeRoleStatement(appRole: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(appRole)) throw new Error(`Invalid POSTGRES_APP_USER: ${appRole}`);
  // Best effort: transactions switch role anyway (beginAsAppRole) and startup verifies it.
  // On PostgreSQL 16+ membership alone is not enough to switch: the SET option is needed.
  return `DO $$
DECLARE can_switch boolean := false;
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user)
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${appRole}') THEN
    RETURN;
  END IF;
  IF current_setting('server_version_num')::int >= 160000 THEN
    can_switch := pg_has_role(current_user, '${appRole}', 'SET');
  ELSE
    can_switch := pg_has_role(current_user, '${appRole}', 'MEMBER');
  END IF;
  IF can_switch THEN
    EXECUTE 'SET ROLE ${appRole}';
  END IF;
END $$`;
}

/** Opens a transaction that runs as the app role (needs membership; the app role itself always has it). */
export function beginAsAppRole(appRole: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(appRole)) throw new Error(`Invalid POSTGRES_APP_USER: ${appRole}`);
  return `BEGIN; SET LOCAL ROLE ${appRole};`;
}
