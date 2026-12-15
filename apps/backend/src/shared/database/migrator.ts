import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { Pool } from 'pg';

/**
 * Minimal versioned SQL migration runner.
 *
 * - Migrations are `migrations/NNNN_name.sql` files, applied in order, each in its
 *   own transaction, and recorded in `schema_migrations` with a SHA-256 checksum.
 * - An applied migration must never be edited: a checksum mismatch stops the run.
 * - A transaction-scoped advisory lock makes concurrent instances take turns (safe behind
 *   a transaction pooler such as PgBouncer).
 * - Must run with the schema owner (not the unprivileged app role).
 */

export interface MigrationLogger {
  log(message: string): void;
}

export interface MigrationResult {
  applied: string[];
  alreadyApplied: number;
}

const LOCK_KEY = 728_411_903; // arbitrary constant shared by all instances

export function resolveMigrationsDir(): string {
  const candidates = [
    process.env.MIGRATIONS_DIR,
    path.resolve(__dirname, '../../../migrations'), // src/shared/database or dist/shared/database
    path.resolve(__dirname, '../../../../migrations'),
    path.resolve(process.cwd(), 'migrations'),
    path.resolve(process.cwd(), 'apps/backend/migrations'),
  ].filter((p): p is string => !!p);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, '0001_baseline.sql'))) return dir;
  }
  throw new Error(`Migrations directory not found (looked in: ${candidates.join(', ')})`);
}

export function listMigrations(dir: string): { version: string; name: string; sql: string; checksum: string }[] {
  return fs
    .readdirSync(dir)
    .filter(f => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map(file => {
      // Normalise line endings so checksums match across Windows/Linux checkouts.
      const sql = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
      return {
        version: file.slice(0, 4),
        name: file.replace(/\.sql$/, ''),
        sql,
        checksum: crypto.createHash('sha256').update(sql).digest('hex'),
      };
    });
}

export async function runMigrations(
  pool: Pool,
  logger: MigrationLogger,
  options: { appRole?: string; dir?: string } = {},
): Promise<MigrationResult> {
  const dir = options.dir ?? resolveMigrationsDir();
  const migrations = listMigrations(dir);
  const client = await pool.connect();
  const applied: string[] = [];

  // Works through a transaction pooler (PgBouncer on Neon) as well as a direct connection:
  // nothing depends on session state. Every step is its own transaction that
  //  - runs as the login role, whatever a previous user of the connection switched to, and
  //  - holds a transaction-scoped advisory lock, so concurrent instances take turns and a
  //    lock can never outlive its transaction on a pooled server connection.
  const inTx = async <T>(work: () => Promise<T>): Promise<T> => {
    await client.query(`BEGIN; SET LOCAL ROLE NONE; SELECT pg_advisory_xact_lock(${LOCK_KEY});`);
    try {
      const result = await work();
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  };

  try {
    const done = await inTx(async () => {
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version VARCHAR(4) PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          checksum VARCHAR(64) NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      return new Map<string, { name: string; checksum: string }>(
        (await client.query('SELECT version, name, checksum FROM schema_migrations')).rows.map(r => [r.version, r]),
      );
    });

    for (const m of migrations) {
      const prior = done.get(m.version);
      if (prior) {
        if (prior.checksum !== m.checksum) {
          throw new Error(
            `Migration ${m.name} was modified after it was applied (checksum mismatch). ` +
              'Never edit an applied migration; add a new one instead.',
          );
        }
        continue;
      }
      const ran = await inTx(async () => {
        // Another instance may have applied it while this one waited for the lock.
        const again = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [m.version]);
        if (again.rowCount) return false;
        await client.query(m.sql);
        await client.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [
          m.version,
          m.name,
          m.checksum,
        ]);
        return true;
      }).catch((err: any) => {
        throw new Error(`Migration ${m.name} failed: ${err.message}`);
      });
      if (ran) {
        applied.push(m.name);
        logger.log(`Applied migration ${m.name}`);
      }
    }

    // The app role needs DML on every table, including ones created just now.
    const appRole = options.appRole;
    if (appRole) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(appRole)) throw new Error(`Invalid app role: ${appRole}`);
      await inTx(async () => {
        const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [appRole]);
        if (!exists.rowCount) {
          // A fresh database (e.g. a new Neon project) has no app role yet. Runtime queries
          // SET LOCAL ROLE to it, so it needs no login or password of its own.
          try {
            await client.query(`CREATE ROLE "${appRole}" NOLOGIN`);
          } catch (err: any) {
            throw new Error(`The app role '${appRole}' does not exist and could not be created (${err.message}). Create it, or give the DATABASE_URL role CREATEROLE.`);
          }
          logger.log(`Created the app role '${appRole}' (no login; runtime queries switch to it).`);
        }
        const r = `"${appRole}"`;
        await client.query(`GRANT USAGE ON SCHEMA public TO ${r}`);
        await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${r}`);
        await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${r}`);
        // The app role must not alter migration history.
        await client.query(`REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM ${r}`);
        // Let this role switch to the app role: runtime transactions SET LOCAL ROLE to it,
        // and handing objects to it (next) needs the same right. Must come first.
        await client.query(allowSetRoleStatement(appRole));
        // The job queue (pg-boss) works as the app role and manages its own schema, so the
        // app role must own it, even if another role created it earlier.
        await client.query(pgBossOwnershipStatement(appRole));
        // pg-boss runs CREATE SCHEMA IF NOT EXISTS pgboss on start, which needs CREATE on
        // the database even when the schema already exists.
        await client.query(`DO $$ BEGIN EXECUTE format('GRANT CREATE ON DATABASE %I TO ${r}', current_database()); END $$`);
      });
    }
    return { applied, alreadyApplied: migrations.length - applied.length };
  } finally {
    client.release();
  }
}

/** Creates the pg-boss schema for the app role, or hands an existing one and everything in it to the app role. */
export function pgBossOwnershipStatement(appRole: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(appRole)) throw new Error(`Invalid app role: ${appRole}`);
  return `DO $$
DECLARE o record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'pgboss') THEN
    -- The app role may not create schemas in the database: create it for the job queue.
    EXECUTE 'CREATE SCHEMA pgboss AUTHORIZATION "${appRole}"';
    RETURN;
  END IF;
  IF pg_get_userbyid((SELECT nspowner FROM pg_namespace WHERE nspname = 'pgboss')) <> '${appRole}' THEN
    EXECUTE 'ALTER SCHEMA pgboss OWNER TO "${appRole}"';
  END IF;
  FOR o IN SELECT c.oid::regclass AS name FROM pg_class c
            WHERE c.relnamespace = 'pgboss'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm')
              AND pg_get_userbyid(c.relowner) <> '${appRole}' LOOP
    EXECUTE format('ALTER TABLE %s OWNER TO "${appRole}"', o.name);
  END LOOP;
  FOR o IN SELECT c.oid::regclass AS name FROM pg_class c
            WHERE c.relnamespace = 'pgboss'::regnamespace AND c.relkind = 'S'
              AND pg_get_userbyid(c.relowner) <> '${appRole}' LOOP
    BEGIN
      EXECUTE format('ALTER SEQUENCE %s OWNER TO "${appRole}"', o.name);
    EXCEPTION WHEN others THEN NULL; -- sequences owned by a table follow the table
    END;
  END LOOP;
  FOR o IN SELECT t.oid::regtype AS name FROM pg_type t
            WHERE t.typnamespace = 'pgboss'::regnamespace AND t.typtype IN ('e', 'd')
              AND pg_get_userbyid(t.typowner) <> '${appRole}' LOOP
    EXECUTE format('ALTER TYPE %s OWNER TO "${appRole}"', o.name);
  END LOOP;
  FOR o IN SELECT p.oid::regprocedure AS name FROM pg_proc p
            WHERE p.pronamespace = 'pgboss'::regnamespace
              AND pg_get_userbyid(p.proowner) <> '${appRole}' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO "${appRole}"', o.name);
  END LOOP;
END $$`;
}

/**
 * On PostgreSQL 16+ a role that only has ADMIN on the app role (as Neon's owner role
 * does for roles it created) cannot SET ROLE to it. Grant itself the SET option.
 */
export function allowSetRoleStatement(appRole: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(appRole)) throw new Error(`Invalid app role: ${appRole}`);
  return `DO $$
BEGIN
  IF current_setting('server_version_num')::int >= 160000
     AND current_user <> '${appRole}'
     AND NOT pg_has_role(current_user, '${appRole}', 'SET')
     AND pg_has_role(current_user, '${appRole}', 'MEMBER WITH ADMIN OPTION') THEN
    EXECUTE format('GRANT "${appRole}" TO %I WITH SET TRUE', current_user);
  END IF;
END $$`;
}
