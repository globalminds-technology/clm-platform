-- 0013_hub_instances
-- Main gateway (hub) health for the SaaS Controller. Each hub process upserts its own
-- row every 30 seconds; a row older than 2 minutes means that hub is down. Platform
-- data only (no tenant rows), so no RLS. Staff read it through /admin/hub/*.
CREATE TABLE IF NOT EXISTS hub_instances (
  instance_id              VARCHAR(128) PRIMARY KEY,   -- hostname:listen-addr
  hostname                 VARCHAR(255) NOT NULL,
  listen_addr              VARCHAR(64)  NOT NULL,
  version                  VARCHAR(32)  NOT NULL,
  started_at               TIMESTAMPTZ  NOT NULL,
  last_heartbeat_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  ca_cert_expires_at       TIMESTAMPTZ,
  server_cert_expires_at   TIMESTAMPTZ,
  signing_key_fingerprint  VARCHAR(64),
  stats                    JSONB NOT NULL DEFAULT '{}'::jsonb  -- polls/enrollments/errors since start
);
CREATE INDEX IF NOT EXISTS idx_hub_instances_heartbeat ON hub_instances (last_heartbeat_at DESC);
