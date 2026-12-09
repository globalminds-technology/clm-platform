-- 0005_hub_substation_jobs
-- Hub (Go service) <-> substation (Go agent) model:
--   * substations authenticate with an mTLS client certificate issued at enrollment
--   * the control plane (NestJS) writes jobs; the hub signs and hands them out on poll
--   * substations cache jobs locally and run them on time even if the hub is down
--
-- Job hold rule: a job can only wait as long as its certificate is valid.
-- expires_at is mandatory; for certificate installs it is capped at the certificate's
-- notAfter by the control plane. The substation refuses anything past expires_at.

-- ---------------------------------------------------------------------------
-- Substation identity, placement and health
-- ---------------------------------------------------------------------------
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS agent_kind VARCHAR(16) NOT NULL DEFAULT 'LEGACY';
  -- LEGACY (runner.js / heartbeat secret) | SUBSTATION (Go agent, mTLS)
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS environment VARCHAR(16) NOT NULL DEFAULT 'PROD';
  -- PROD | DR | UAT | DEV
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS location_type VARCHAR(16) NOT NULL DEFAULT 'ON_PREM';
  -- AWS | AZURE | GCP | OCI | ON_PREM | K8S
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS region VARCHAR(64);
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS site_label VARCHAR(128);
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS os VARCHAR(64);
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS poll_interval_sec INT NOT NULL DEFAULT 300;
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS prefetch_window_days INT NOT NULL DEFAULT 90;
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS client_cert_fingerprint VARCHAR(64);
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS client_cert_serial VARCHAR(64);
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS client_cert_expires_at TIMESTAMPTZ;
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS last_poll_at TIMESTAMPTZ;
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS health_state VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN';
  -- UNKNOWN | HEALTHY | LATE | MISSED | OFFLINE
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS metrics JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gateways_poll_interval_range') THEN
    ALTER TABLE gateways ADD CONSTRAINT gateways_poll_interval_range CHECK (poll_interval_sec BETWEEN 30 AND 900);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gateways_prefetch_window_range') THEN
    ALTER TABLE gateways ADD CONSTRAINT gateways_prefetch_window_range CHECK (prefetch_window_days BETWEEN 1 AND 90);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_gateways_client_cert_fingerprint
  ON gateways (client_cert_fingerprint) WHERE client_cert_fingerprint IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Jobs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS gateway_jobs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  gateway_id       UUID NOT NULL REFERENCES gateways (id) ON DELETE CASCADE,
  kind             VARCHAR(16) NOT NULL,   -- EXECUTION | DISCOVERY | MAINTENANCE
  type             VARCHAR(48) NOT NULL,   -- GENERATE_CSR | INSTALL_CERT | SCAN_NETWORK | SCAN_FILES |
                                           -- HTTP01_PUBLISH | HTTP01_CLEANUP | UPGRADE_AGENT
  status           VARCHAR(16) NOT NULL DEFAULT 'SCHEDULED',
                   -- SCHEDULED | DELIVERED | IN_PROGRESS | COMPLETED | FAILED | CANCELLED | EXPIRED
  not_before       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at       TIMESTAMPTZ NOT NULL,
  payload          JSONB NOT NULL,
  -- sha256 of payload::text, computed by the database so every reader hashes the same bytes
  payload_sha256   VARCHAR(64) NOT NULL,
  idempotency_key  VARCHAR(128) NOT NULL,
  attempts         INT NOT NULL DEFAULT 0,
  delivered_at     TIMESTAMPTZ,
  started_at       TIMESTAMPTZ,
  completed_at     TIMESTAMPTZ,
  result           JSONB,
  result_processed_at TIMESTAMPTZ,         -- set by the control plane after ingesting the result
  error_message    TEXT,
  certificate_id   UUID REFERENCES certificates (id) ON DELETE SET NULL,
  created_by       VARCHAR(255),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT gateway_jobs_window CHECK (expires_at > not_before),
  CONSTRAINT gateway_jobs_kind CHECK (kind IN ('EXECUTION', 'DISCOVERY', 'MAINTENANCE')),
  CONSTRAINT gateway_jobs_status CHECK (status IN ('SCHEDULED', 'DELIVERED', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED')),
  UNIQUE (gateway_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_gateway_jobs_due ON gateway_jobs (gateway_id, status, not_before);
CREATE INDEX IF NOT EXISTS idx_gateway_jobs_tenant ON gateway_jobs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gateway_jobs_unprocessed
  ON gateway_jobs (completed_at) WHERE status = 'COMPLETED' AND result_processed_at IS NULL;

CREATE TABLE IF NOT EXISTS gateway_job_events (
  id         BIGSERIAL PRIMARY KEY,
  tenant_id  UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  job_id     UUID NOT NULL REFERENCES gateway_jobs (id) ON DELETE CASCADE,
  at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  level      VARCHAR(8) NOT NULL DEFAULT 'INFO',
  message    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gateway_job_events_job ON gateway_job_events (job_id, id);

-- Tenant isolation (same policy as 0002)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['gateway_jobs', 'gateway_job_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I FOR ALL '
      'USING (current_setting(''app.is_system'', true) = ''true'' '
      '       OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) '
      'WITH CHECK (current_setting(''app.is_system'', true) = ''true'' '
      '       OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  END LOOP;
END $$;
