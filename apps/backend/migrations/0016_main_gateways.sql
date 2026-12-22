-- 0016_main_gateways
-- Tenants can own main gateways (hubs) beside the shared one:
--   DEDICATED: we host it for them in a region from our list (staff approve and provision).
--   ON_PREM:   the customer runs it in their own network, set up from the tenant portal.
-- Each substation belongs to exactly one main gateway; NULL means the shared hub.
-- Region is required for owned gateways and can never change after creation.

-- Plan limit: main gateways included in the plan. tenants.max_main_gateways is a staff
-- override (NULL = take the plan's value); approved add-ons raise it.
ALTER TABLE plans   ADD COLUMN IF NOT EXISTS max_main_gateways INT NOT NULL DEFAULT 0;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS max_main_gateways INT;
UPDATE plans SET max_main_gateways = 1 WHERE tier = 'PROFESSIONAL' AND max_main_gateways = 0;
UPDATE plans SET max_main_gateways = 3 WHERE tier = 'ENTERPRISE'   AND max_main_gateways = 0;

-- Regions we can host a dedicated main gateway in (platform data, no RLS).
CREATE TABLE IF NOT EXISTS main_gateway_regions (
  code       VARCHAR(32) PRIMARY KEY,
  name       VARCHAR(120) NOT NULL,
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 100
);
INSERT INTO main_gateway_regions (code, name, sort_order) VALUES
  ('ap-south-1',     'Asia Pacific (Mumbai)',     10),
  ('ap-southeast-1', 'Asia Pacific (Singapore)',  20),
  ('us-east-1',      'US East (N. Virginia)',     30),
  ('us-west-2',      'US West (Oregon)',          40),
  ('eu-west-1',      'Europe (Ireland)',          50),
  ('eu-central-1',   'Europe (Frankfurt)',        60)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS main_gateways (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  name                   VARCHAR(120) NOT NULL,
  hosting                VARCHAR(16) NOT NULL CHECK (hosting IN ('DEDICATED', 'ON_PREM')),
  -- DEDICATED: a main_gateway_regions code. ON_PREM: the customer's own location label.
  region                 VARCHAR(120) NOT NULL CHECK (length(btrim(region)) > 0),
  status                 VARCHAR(24) NOT NULL DEFAULT 'REQUESTED'
                         CHECK (status IN ('REQUESTED', 'PROVISIONING', 'AWAITING_SETUP', 'ACTIVE', 'REJECTED', 'DECOMMISSIONED')),
  -- TRUE when it was asked for beyond the plan's included count (an add-on purchase).
  is_addon               BOOLEAN NOT NULL DEFAULT FALSE,
  public_url             VARCHAR(512),          -- where substations reach this hub
  setup_token_hash       VARCHAR(64),           -- ON_PREM one-time setup token (SHA-256)
  setup_token_expires_at TIMESTAMPTZ,
  requested_by           VARCHAR(255),
  decided_by             VARCHAR(255),
  decided_at             TIMESTAMPTZ,
  decision_note          TEXT,
  hub_version            VARCHAR(32),
  activated_at           TIMESTAMPTZ,
  decommissioned_at      TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_main_gateways_tenant ON main_gateways (tenant_id);
CREATE INDEX IF NOT EXISTS idx_main_gateways_status ON main_gateways (status);
-- One live main gateway per region per tenant; names unique among live ones.
CREATE UNIQUE INDEX IF NOT EXISTS uq_main_gateways_region_live ON main_gateways (tenant_id, lower(region))
  WHERE status NOT IN ('REJECTED', 'DECOMMISSIONED');
CREATE UNIQUE INDEX IF NOT EXISTS uq_main_gateways_name_live ON main_gateways (tenant_id, lower(name))
  WHERE status NOT IN ('REJECTED', 'DECOMMISSIONED');
CREATE UNIQUE INDEX IF NOT EXISTS uq_main_gateways_setup_token ON main_gateways (setup_token_hash)
  WHERE setup_token_hash IS NOT NULL;

-- Region and hosting are fixed for the life of the gateway. To move, create a new one.
CREATE OR REPLACE FUNCTION main_gateways_immutable() RETURNS trigger AS $$
BEGIN
  IF NEW.region IS DISTINCT FROM OLD.region THEN
    RAISE EXCEPTION 'main gateway region cannot be changed; create a new main gateway and move the substations';
  END IF;
  IF NEW.hosting IS DISTINCT FROM OLD.hosting OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'main gateway hosting and tenant cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_main_gateways_immutable ON main_gateways;
CREATE TRIGGER trg_main_gateways_immutable BEFORE UPDATE ON main_gateways
  FOR EACH ROW EXECUTE FUNCTION main_gateways_immutable();

ALTER TABLE main_gateways ENABLE ROW LEVEL SECURITY;
ALTER TABLE main_gateways FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON main_gateways;
CREATE POLICY tenant_isolation_policy ON main_gateways FOR ALL
  USING (current_setting('app.is_system', true) = 'true'
         OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (current_setting('app.is_system', true) = 'true'
         OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- Which main gateway serves each substation (NULL = the shared hub).
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS main_gateway_id UUID REFERENCES main_gateways (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_gateways_main_gateway ON gateways (main_gateway_id);

-- Which main gateway a hub process serves (NULL = the shared hub).
ALTER TABLE hub_instances ADD COLUMN IF NOT EXISTS main_gateway_id UUID;
CREATE INDEX IF NOT EXISTS idx_hub_instances_main_gateway ON hub_instances (main_gateway_id);
