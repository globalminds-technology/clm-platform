-- Phase 7: security event log for the SOC, anomaly alerts, SIEM forwarding.

-- Append-only security events. tenant_id is NULL for platform-level events (e.g. a
-- failed login for an unknown e-mail). Each tenant's events form a SHA-256 hash chain
-- (hash = sha256(prev_hash || canonical event)), so deletion or editing is detectable.
CREATE TABLE IF NOT EXISTS security_events (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID REFERENCES tenants(id) ON DELETE CASCADE,
  seq          BIGSERIAL,
  occurred_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  category     VARCHAR(20) NOT NULL CHECK (category IN ('AUTH', 'ACCESS', 'KEY', 'SUBSTATION', 'CERTIFICATE', 'ADMIN', 'ANOMALY')),
  event_type   VARCHAR(60) NOT NULL,
  severity     VARCHAR(10) NOT NULL CHECK (severity IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  outcome      VARCHAR(10) NOT NULL DEFAULT 'SUCCESS' CHECK (outcome IN ('SUCCESS', 'FAILURE', 'BLOCKED')),
  actor_id     UUID,
  actor_email  VARCHAR(255),
  source_ip    VARCHAR(64),
  user_agent   VARCHAR(255),
  target_type  VARCHAR(40),
  target_id    VARCHAR(128),
  message      TEXT NOT NULL,
  details      JSONB NOT NULL DEFAULT '{}'::jsonb,
  prev_hash    CHAR(64),
  hash         CHAR(64) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_security_events_tenant_time ON security_events (tenant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_events_type_time ON security_events (event_type, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_events_ip_time ON security_events (source_ip, occurred_at DESC) WHERE source_ip IS NOT NULL;

-- Append-only: no UPDATE or DELETE, except tenant removal (cascade).
CREATE OR REPLACE FUNCTION security_events_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'security_events is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_security_events_no_update ON security_events;
CREATE TRIGGER trg_security_events_no_update BEFORE UPDATE ON security_events
  FOR EACH ROW EXECUTE FUNCTION security_events_append_only();

CREATE TABLE IF NOT EXISTS security_alerts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE,
  rule            VARCHAR(60) NOT NULL,
  dedupe_key      VARCHAR(255) NOT NULL,
  severity        VARCHAR(10) NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  title           VARCHAR(255) NOT NULL,
  details         JSONB NOT NULL DEFAULT '{}'::jsonb,
  event_count     INTEGER NOT NULL DEFAULT 1,
  first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status          VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
  handled_by      VARCHAR(255),
  handled_at      TIMESTAMPTZ,
  note            TEXT,
  notified_at     TIMESTAMPTZ
);
-- One open/acknowledged alert per rule + key; repeats raise its count.
CREATE UNIQUE INDEX IF NOT EXISTS uq_security_alerts_active
  ON security_alerts (COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), rule, dedupe_key)
  WHERE status <> 'RESOLVED';
CREATE INDEX IF NOT EXISTS idx_security_alerts_tenant ON security_alerts (tenant_id, status, last_seen_at DESC);

-- SIEM forwarding (per tenant): HTTPS webhook, body signed with HMAC-SHA256.
ALTER TABLE tenant_settings ADD COLUMN IF NOT EXISTS siem_webhook_url TEXT NOT NULL DEFAULT '';
ALTER TABLE tenant_settings ADD COLUMN IF NOT EXISTS siem_secret_enc JSONB;
ALTER TABLE tenant_settings ADD COLUMN IF NOT EXISTS siem_min_severity VARCHAR(10) NOT NULL DEFAULT 'LOW';

ALTER TABLE security_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE security_events FORCE ROW LEVEL SECURITY;
ALTER TABLE security_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE security_alerts FORCE ROW LEVEL SECURITY;
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['security_events', 'security_alerts'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I FOR ALL '
      'USING (current_setting(''app.is_system'', true) = ''true'' '
      '       OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) '
      'WITH CHECK (current_setting(''app.is_system'', true) = ''true'' '
      '       OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  END LOOP;
END $$;
