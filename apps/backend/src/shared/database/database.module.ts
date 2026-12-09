import { Module, Global, Logger, OnApplicationShutdown, OnModuleInit, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';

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
        const appUser = configService.get('POSTGRES_APP_USER') || configService.get('POSTGRES_USER', 'clm_app');
        const appPass = configService.get('POSTGRES_APP_PASSWORD') || configService.get('POSTGRES_PASSWORD', 'clm_app_secret');

        const databaseUrl = configService.get<string>('DATABASE_URL');
        const primaryConn =
          databaseUrl ||
          `postgresql://${appUser}:${appPass}@${host}:${port}/${database}`;

        const useSsl =
          !!databaseUrl &&
          !databaseUrl.includes('127.0.0.1') &&
          !databaseUrl.includes('localhost');

        const pool = new Pool({
          connectionString: primaryConn,
          max: 20,
          idleTimeoutMillis: 10000,
          connectionTimeoutMillis: 10000,
          keepAlive: true,
          keepAliveInitialDelayMillis: 10000,
          ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
        });

        pool.on('error', err => {
          logger.warn(`Idle PostgreSQL client error (handled): ${err.message}`);
        });

        pool.on('connect', client => {
          client.on('error', err => {
            logger.warn(`PostgreSQL client socket error (handled): ${err.message}`);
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
          .catch(async err => {
            if (databaseUrl) {
              logger.error(`Failed to connect to PostgreSQL via DATABASE_URL: ${err.message}`);
              return;
            }
            logger.warn(`Connection with '${appUser}' failed (${err.message}). Attempting automated self-healing fallback...`);

            try {
              const maintConn = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`;
              const maintPool = new Pool({
                connectionString: maintConn,
                connectionTimeoutMillis: 3000,
              });
              const mClient = await maintPool.connect();

              const checkDb = await mClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
              if (checkDb.rowCount === 0) {
                await mClient.query(`CREATE DATABASE "${database}";`);
                logger.log(`Auto-created missing database '${database}'.`);
              }

              await mClient.query(`
                DO $$
                BEGIN
                  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'clm_app') THEN
                    CREATE ROLE clm_app WITH LOGIN PASSWORD 'clm_app_secret' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
                  ELSE
                    ALTER ROLE clm_app WITH PASSWORD 'clm_app_secret';
                  END IF;
                END
                $$;
              `);
              await mClient.query(`GRANT ALL PRIVILEGES ON DATABASE "${database}" TO clm_app;`);
              mClient.release();
              await maintPool.end();

              const dbConn = `postgresql://postgres:postgres@127.0.0.1:${port}/${database}`;
              const dbPool = new Pool({ connectionString: dbConn, connectionTimeoutMillis: 3000 });
              const dbClient = await dbPool.connect();
              await dbClient.query('GRANT USAGE, CREATE ON SCHEMA public TO clm_app;');
              await dbClient.query('GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO clm_app;');
              await dbClient.query('GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO clm_app;');
              dbClient.release();
              await dbPool.end();

              logger.log(`Successfully provisioned database '${database}' and role 'clm_app'.`);
            } catch (fbErr: any) {
              logger.warn(`PostgreSQL self-healing note: ${fbErr.message}`);
            }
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
    await this.ensureBaseSeeds();
    if (!this.configService.get<string>('DATABASE_URL')) {
      await this.syncRlsPolicies();
    }
  }

  private async ensureBaseSeeds() {
    try {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN;');
        await client.query("SELECT set_config('app.is_system', 'true', true);");

        // 1. Ensure password_reset_tokens table exists
        await client.query(`
          CREATE TABLE IF NOT EXISTS password_reset_tokens (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            email CITEXT NOT NULL,
            token_hash VARCHAR(255) NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            used_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_email ON password_reset_tokens (email);
        `);

        // 2. Ensure cloud_accounts table exists
        await client.query(`
          CREATE TABLE IF NOT EXISTS cloud_accounts (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
            provider VARCHAR(50) NOT NULL,
            name VARCHAR(255) NOT NULL,
            auth_type VARCHAR(50) NOT NULL DEFAULT 'ACCESS_KEY',
            status VARCHAR(50) NOT NULL DEFAULT 'CONNECTED',
            region VARCHAR(64),
            aws_account_id VARCHAR(64),
            aws_role_arn VARCHAR(255),
            azure_tenant_id VARCHAR(255),
            azure_client_id VARCHAR(255),
            gcp_project_id VARCHAR(255),
            encrypted_credentials TEXT NOT NULL,
            encryption_iv VARCHAR(64) NOT NULL,
            encryption_tag VARCHAR(64) NOT NULL,
            masked_secret VARCHAR(64) NOT NULL,
            last_sync_at TIMESTAMPTZ,
            error_message TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
        `);

        // 3. Ensure System Tenant (for Super Admin operations)
        await client.query(`
          INSERT INTO tenants (id, name, slug, status, tier, max_certificates, max_gateways)
          VALUES (
            '00000000-0000-0000-0000-000000000000',
            'CLM SaaS Platform Operator',
            'clm-operator-system',
            'ACTIVE',
            'ENTERPRISE',
            99999,
            999
          )
          ON CONFLICT (id) DO NOTHING;
        `);

        // 4. Ensure Super Admin Users
        const fixedHash = '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc'; // Password123!

        await client.query(`
          INSERT INTO users (id, tenant_id, email, password_hash, first_name, last_name, role, status)
          VALUES
            ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'superadmin@clm.platform', $1, 'Super', 'Admin', 'SUPER_ADMIN', 'ACTIVE'),
            ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'superadmin@clm.internal', $1, 'Super', 'Admin', 'SUPER_ADMIN', 'ACTIVE'),
            ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'operator@clm.platform', $1, 'SaaS', 'Operator', 'SAAS_OPERATOR', 'ACTIVE')
          ON CONFLICT (tenant_id, email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = EXCLUDED.role;
        `, [fixedHash]);

        // 5. Ensure Acme Corp Demo Tenant exists
        await client.query(`
          INSERT INTO tenants (id, name, slug, status, tier, max_certificates, max_gateways)
          VALUES (
            'a0000000-0000-0000-0000-000000000001',
            'Acme Global Corp',
            'acme-global',
            'ACTIVE',
            'ENTERPRISE',
            1000,
            25
          )
          ON CONFLICT (id) DO NOTHING;
        `);

        // 6. Ensure the 5 distinct Tenant Portal roles exist in Acme Corp for RBAC verification
        await client.query(`
          INSERT INTO users (id, tenant_id, email, password_hash, first_name, last_name, role, status)
          VALUES
            ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'admin@acme.com', $1, 'Alice', 'Vance', 'TENANT_ADMIN', 'ACTIVE'),
            ('10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'devops@acme.com', $1, 'Bob', 'Stone', 'DEVOPS_ENGINEER', 'ACTIVE'),
            ('10000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001', 'security@acme.com', $1, 'Sarah', 'Connor', 'SECURITY_LEAD', 'ACTIVE'),
            ('10000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000001', 'auditor@acme.com', $1, 'Arthur', 'Dent', 'AUDITOR', 'ACTIVE'),
            ('10000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000001', 'readonly@acme.com', $1, 'Rachel', 'Green', 'READ_ONLY', 'ACTIVE')
          ON CONFLICT (tenant_id, email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = EXCLUDED.role;
        `, [fixedHash]);

        // 7. Ensure Beta Corp (Company B) exists for cross-tenant multi-tenancy verification
        await client.query(`
          INSERT INTO tenants (id, name, slug, status, tier, max_certificates, max_gateways)
          VALUES (
            'b0000000-0000-0000-0000-000000000001',
            'Beta Dynamics Inc',
            'beta-dynamics',
            'ACTIVE',
            'ENTERPRISE',
            500,
            15
          )
          ON CONFLICT (id) DO NOTHING;
        `);

        await client.query(`
          INSERT INTO users (id, tenant_id, email, password_hash, first_name, last_name, role, status)
          VALUES
            ('20000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'admin@beta.com', $1, 'Bruce', 'Wayne', 'TENANT_ADMIN', 'ACTIVE'),
            ('20000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'devops@beta.com', $1, 'Barry', 'Allen', 'DEVOPS_ENGINEER', 'ACTIVE')
          ON CONFLICT (tenant_id, email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = EXCLUDED.role;
        `, [fixedHash]);

        // 8. Ensure sample certificate for Company A (Acme) and Company B (Beta) for isolation proof
        await client.query(`
          INSERT INTO certificates (
            id, tenant_id, domain, sans, status, issuer, serial_number, fingerprint_sha256, not_before, not_after, auto_renew, renew_before_days
          )
          VALUES (
            'a1111111-1111-1111-1111-111111111111',
            'a0000000-0000-0000-0000-000000000001',
            'api.acme-corp.internal',
            ARRAY['api.acme-corp.internal', 'app.acme-corp.internal'],
            'ACTIVE',
            'Let''s Encrypt Authority X3',
            '4a:5b:6c:7d:8e:9f:01',
            '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
            NOW() - INTERVAL '30 days',
            NOW() + INTERVAL '60 days',
            true,
            30
          )
          ON CONFLICT (id) DO NOTHING;

          INSERT INTO certificates (
            id, tenant_id, domain, sans, status, issuer, serial_number, fingerprint_sha256, not_before, not_after, auto_renew, renew_before_days
          )
          VALUES (
            'b1111111-1111-1111-1111-111111111111',
            'b0000000-0000-0000-0000-000000000001',
            'portal.beta-dynamics.io',
            ARRAY['portal.beta-dynamics.io'],
            'ACTIVE',
            'DigiCert Global Root CA',
            '01:23:45:67:89:ab:cd',
            '5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8',
            NOW() - INTERVAL '10 days',
            NOW() + INTERVAL '80 days',
            true,
            30
          )
          ON CONFLICT (id) DO NOTHING;
        `);

        // 9. Ensure SSL Vendor Accounts & Reseller Orders tables exist
        await client.query(`
          CREATE TABLE IF NOT EXISTS vendor_accounts (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            vendor VARCHAR(64) NOT NULL,
            name VARCHAR(255) NOT NULL,
            tier VARCHAR(64) NOT NULL DEFAULT 'COMMERCIAL',
            balance_cents BIGINT NOT NULL DEFAULT 0,
            currency VARCHAR(16) NOT NULL DEFAULT 'USD',
            api_endpoint TEXT NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'CONNECTED',
            auto_refill BOOLEAN NOT NULL DEFAULT false,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          CREATE TABLE IF NOT EXISTS ssl_vendor_orders (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            vendor_account_id UUID NOT NULL REFERENCES vendor_accounts (id) ON DELETE CASCADE,
            tenant_id UUID REFERENCES tenants (id) ON DELETE SET NULL,
            domain VARCHAR(255) NOT NULL,
            order_type VARCHAR(64) NOT NULL DEFAULT 'PURCHASE',
            amount_cents BIGINT NOT NULL DEFAULT 0,
            status VARCHAR(32) NOT NULL DEFAULT 'COMPLETED',
            external_order_id VARCHAR(255),
            created_by VARCHAR(255),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_ssl_vendor_orders_vendor ON ssl_vendor_orders (vendor_account_id, created_at DESC);
        `);

        const vendorCountRes = await client.query('SELECT COUNT(*)::int AS cnt FROM vendor_accounts;');
        if ((vendorCountRes.rows[0]?.cnt ?? 0) === 0) {
          await client.query(`
            INSERT INTO vendor_accounts (vendor, name, tier, balance_cents, currency, api_endpoint, status, auto_refill)
            VALUES
              ('DIGICERT', 'DigiCert CertCentral API', 'ENTERPRISE_PREMIUM', 1425000, 'USD', 'https://www.digicert.com/services/v2', 'CONNECTED', true),
              ('SECTIGO', 'Sectigo Certificate Manager (SCM)', 'COMMERCIAL', 680000, 'USD', 'https://cert-manager.com/api/v1', 'CONNECTED', false),
              ('ENTRUST', 'Entrust Certificate Services', 'ENTERPRISE', 950000, 'USD', 'https://api.entrust.net/enterprise/v2', 'CONNECTED', false),
              ('LETS_ENCRYPT', 'Let''s Encrypt EAB Integration', 'AUTOMATED_ACME', 0, 'USD', 'https://acme-v02.api.letsencrypt.org/directory', 'CONNECTED', false);
          `);
        }

        // 10. Ensure Plans, Billing Invoices, Gateway Releases & Tenant Settings tables exist
        await client.query(`
          CREATE TABLE IF NOT EXISTS plans (
            id VARCHAR(64) PRIMARY KEY,
            tier VARCHAR(64) NOT NULL UNIQUE,
            name VARCHAR(255) NOT NULL,
            max_certificates INT NOT NULL DEFAULT 50,
            max_gateways INT NOT NULL DEFAULT 2,
            price_monthly INT NOT NULL DEFAULT 0,
            features JSONB NOT NULL DEFAULT '[]'::jsonb,
            effective_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          CREATE TABLE IF NOT EXISTS billing_invoices (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
            period_start TIMESTAMPTZ NOT NULL,
            period_end TIMESTAMPTZ NOT NULL,
            active_certs INT NOT NULL DEFAULT 0,
            online_gateways INT NOT NULL DEFAULT 0,
            paid_ca_orders INT NOT NULL DEFAULT 0,
            amount_cents BIGINT NOT NULL DEFAULT 0,
            status VARCHAR(32) NOT NULL DEFAULT 'SYNCED_AWS',
            aws_metering_record_id VARCHAR(255),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_billing_invoices_tenant ON billing_invoices (tenant_id, created_at DESC);

          CREATE TABLE IF NOT EXISTS gateway_releases (
            id VARCHAR(64) PRIMARY KEY,
            version VARCHAR(64) NOT NULL UNIQUE,
            released_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            channel VARCHAR(64) NOT NULL DEFAULT 'STABLE_ENTERPRISE',
            download_url TEXT NOT NULL DEFAULT '',
            sha256 VARCHAR(128) NOT NULL DEFAULT '',
            summary TEXT NOT NULL DEFAULT '',
            cve_patches JSONB NOT NULL DEFAULT '[]'::jsonb,
            pqc_enabled BOOLEAN NOT NULL DEFAULT true,
            adapters_added JSONB NOT NULL DEFAULT '[]'::jsonb,
            adoption_rate VARCHAR(64) NOT NULL DEFAULT 'Rolling out (0%)',
            min_supported_version VARCHAR(64) NOT NULL DEFAULT '1.0.0',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          CREATE TABLE IF NOT EXISTS tenant_settings (
            tenant_id UUID PRIMARY KEY REFERENCES tenants (id) ON DELETE CASCADE,
            alert_recipient_email VARCHAR(255) NOT NULL DEFAULT '',
            slack_webhook_url TEXT NOT NULL DEFAULT '',
            alert_threshold_days INT NOT NULL DEFAULT 7,
            crypto_policies JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          CREATE TABLE IF NOT EXISTS verified_domains (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
            domain VARCHAR(255) NOT NULL,
            verification_method VARCHAR(32) NOT NULL DEFAULT 'DNS_TXT',
            verification_token VARCHAR(128) NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
            verified_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (tenant_id, domain)
          );
          CREATE INDEX IF NOT EXISTS idx_verified_domains_tenant ON verified_domains (tenant_id, status);

          -- Per-gateway ingress credential (sha256 of the secret issued at enrollment)
          ALTER TABLE gateways ADD COLUMN IF NOT EXISTS credential_hash VARCHAR(128);
          ALTER TABLE gateways ADD COLUMN IF NOT EXISTS credential_issued_at TIMESTAMPTZ;
        `);

        const plansCountRes = await client.query('SELECT COUNT(*)::int AS cnt FROM plans;');
        if ((plansCountRes.rows[0]?.cnt ?? 0) === 0) {
          await client.query(`
            INSERT INTO plans (id, tier, name, max_certificates, max_gateways, price_monthly, features, effective_date)
            VALUES
              ('plan_community', 'COMMUNITY', 'Community Plan', 50, 2, 0, '["Up to 50 SSL certificates", "2 On-Prem Gateway daemons", "Community Support", "Basic Auto-Renewal"]'::jsonb, '2026-01-01T00:00:00.000Z'),
              ('plan_paygo', 'AWS_MARKETPLACE_PAYGO', 'AWS Marketplace PayGO', 250, 10, 299, '["Up to 250 SSL certificates", "10 Local Gateways", "Hourly Metering via AWS", "AWS ALB & ACM Integration"]'::jsonb, '2026-01-01T00:00:00.000Z'),
              ('plan_pro', 'PROFESSIONAL', 'Professional Team', 500, 15, 599, '["Up to 500 SSL certificates", "15 Gateways", "Team RBAC & Audit Trails", "Priority Email Support"]'::jsonb, '2026-01-01T00:00:00.000Z'),
              ('plan_enterprise', 'ENTERPRISE', 'Enterprise Dedicated', 1000, 25, 1299, '["Unlimited / 1000+ Certificates", "25+ High Availability Gateways", "Dedicated 24/7 SLA", "Custom RLS Partitioning"]'::jsonb, '2026-01-01T00:00:00.000Z');
          `);
        }

        const relCountRes = await client.query('SELECT COUNT(*)::int AS cnt FROM gateway_releases;');
        if ((relCountRes.rows[0]?.cnt ?? 0) === 0) {
          await client.query(`
            INSERT INTO gateway_releases (id, version, released_at, channel, download_url, sha256, summary, cve_patches, pqc_enabled, adapters_added, adoption_rate, min_supported_version)
            VALUES
              ('rel-110', '1.1.0', '2026-12-03T00:00:00Z', 'STABLE_ENTERPRISE', 'https://cdn.clm-platform.internal/dist/gateway/v1.1.0/clm-gateway-linux-amd64.tar.gz', '', 'Adds zero-downtime self-upgrade over heartbeat, strict PEM validation, and auto key-directory creation.', '["CVE-2026-CLM-01"]'::jsonb, true, '["NGINX", "Apache", "AWS-ACM", "AWS-ALB"]'::jsonb, 'Latest', '1.0.0'),
              ('rel-100', '1.0.0', '2026-11-26T00:00:00Z', 'STABLE_ENTERPRISE', 'https://cdn.clm-platform.internal/dist/gateway/v1.0.0/clm-gateway-linux-amd64.tar.gz', '', 'Initial Satellite Gateway baseline release (v1.0.0) with mTLS control plane sync and local keystore.', '[]'::jsonb, false, '["NGINX", "Apache", "AWS-ACM", "AWS-ALB"]'::jsonb, 'Baseline', '1.0.0');
          `);
        }

        await client.query('COMMIT;');
        this.logger.log('Base schema verification & seed accounts initialized successfully.');
      } catch (err: any) {
        await client.query('ROLLBACK;').catch(() => {});
        this.logger.warn(`Base schema seed note: ${err.message}`);
      } finally {
        client.release();
      }
    } catch (poolErr: any) {
      this.logger.warn(`Could not connect to pool for base seeds: ${poolErr.message}`);
    }
  }

  private async syncRlsPolicies() {
    const host = this.configService.get('POSTGRES_HOST', '127.0.0.1');
    const port = this.configService.get<number>('POSTGRES_PORT', 5432);
    const database = this.configService.get('POSTGRES_DB', 'clm_db');
    const superUser = this.configService.get('POSTGRES_USER', 'postgres');
    const superPass = this.configService.get('POSTGRES_PASSWORD', 'postgres');

    const maintConn = `postgresql://${superUser}:${superPass}@${host}:${port}/${database}`;
    let maintPool: Pool | null = null;
    try {
      maintPool = new Pool({ connectionString: maintConn, connectionTimeoutMillis: 2000 });
      const client = await maintPool.connect();
      try {
        await client.query(`
          DO $$
          DECLARE
            t TEXT;
            tenant_tables TEXT[] := ARRAY[
              'users',
              'gateways',
              'gateway_enrollment_tokens',
              'certificates',
              'deploy_targets',
              'deployment_records',
              'gateway_commands',
              'cloud_accounts',
              'audit_logs'
            ];
          BEGIN
            FOREACH t IN ARRAY tenant_tables LOOP
              EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I;', t);
              EXECUTE format(
                'CREATE POLICY tenant_isolation_policy ON %I ' ||
                'FOR ALL TO clm_app ' ||
                'USING (current_setting(''app.is_system'', true) = ''true'' OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) ' ||
                'WITH CHECK (current_setting(''app.is_system'', true) = ''true'' OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid);',
                t
              );
            END LOOP;
          END
          $$;
        `);

        await client.query('GRANT ALL PRIVILEGES ON password_reset_tokens TO clm_app;');
        await client.query('GRANT ALL PRIVILEGES ON cloud_accounts TO clm_app;');

        this.logger.log('PostgreSQL Row-Level Security (RLS) system bypass policies successfully synchronized.');
      } finally {
        client.release();
      }
    } catch (err: any) {
      this.logger.debug?.(`RLS sync note: ${err.message}`);
    } finally {
      if (maintPool) {
        await maintPool.end().catch(() => { });
      }
    }
  }

  async onApplicationShutdown() {
    this.logger.log('Draining PostgreSQL connection pool');
    await this.pool.end().catch(() => { });
  }
}
