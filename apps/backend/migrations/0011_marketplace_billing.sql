-- 0011_marketplace_billing: Phase 6, AWS Marketplace (SaaS) billing.
--  * marketplace_subscriptions   one row per AWS agreement (license). Created when the buyer lands on
--                                our fulfillment URL; linked to a tenant when onboarding completes.
--  * marketplace_dimensions      how listing dimensions map to plans (contract) or usage (metered).
--  * marketplace_metering_records hourly usage sent with BatchMeterUsage (idempotent per hour/dimension).
--  * marketplace_events          SNS / EventBridge notifications (subscribe, unsubscribe, entitlement change).
--  * billing_change_requests     tenant asks for an upgrade, renewal, term change or cancellation.

CREATE TABLE IF NOT EXISTS marketplace_dimensions (
  dimension VARCHAR(64) PRIMARY KEY,                -- API name of the dimension in the AWS listing
  name VARCHAR(128) NOT NULL,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('CONTRACT', 'METERED')),
  -- CONTRACT: the plan the tenant gets while entitled. METERED: what is counted each hour.
  tier VARCHAR(64),
  max_certificates INT,
  max_gateways INT,
  metric VARCHAR(32) CHECK (metric IS NULL OR metric IN ('CERTIFICATES', 'SUBSTATIONS', 'PAID_CA_ORDERS')),
  -- METERED: only usage above this many units is reported (included in the contract).
  included_units INT NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO marketplace_dimensions (dimension, name, kind, tier, max_certificates, max_gateways, metric, included_units) VALUES
  ('professional', 'Professional plan', 'CONTRACT', 'PROFESSIONAL', 500, 15, NULL, 0),
  ('enterprise', 'Enterprise plan', 'CONTRACT', 'ENTERPRISE', 1000, 25, NULL, 0),
  ('managed_certificates', 'Managed certificates (per hour)', 'METERED', NULL, NULL, NULL, 'CERTIFICATES', 0),
  ('substations', 'Online substations (per hour)', 'METERED', NULL, NULL, NULL, 'SUBSTATIONS', 0)
ON CONFLICT (dimension) DO NOTHING;

CREATE TABLE IF NOT EXISTS marketplace_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants (id) ON DELETE SET NULL,   -- NULL until onboarding completes
  provider VARCHAR(16) NOT NULL DEFAULT 'AWS',
  customer_aws_account_id VARCHAR(32),
  customer_identifier VARCHAR(255),                 -- legacy integrations only
  product_code VARCHAR(255) NOT NULL,
  license_arn VARCHAR(512),
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING_ONBOARDING'
    CHECK (status IN ('PENDING_ONBOARDING', 'ACTIVE', 'UNSUBSCRIBE_PENDING', 'CANCELLED', 'FAILED', 'EXPIRED')),
  pricing_model VARCHAR(32) NOT NULL DEFAULT 'USAGE' CHECK (pricing_model IN ('CONTRACT', 'USAGE', 'CONTRACT_WITH_USAGE')),
  entitlements JSONB NOT NULL DEFAULT '[]'::jsonb,  -- [{dimension, value, expiresAt}]
  contract_expires_at TIMESTAMPTZ,
  onboarding_token_hash VARCHAR(64),
  onboarding_expires_at TIMESTAMPTZ,
  last_entitlement_sync_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mp_sub_license ON marketplace_subscriptions (license_arn) WHERE license_arn IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_mp_sub_customer ON marketplace_subscriptions (product_code, customer_identifier) WHERE customer_identifier IS NOT NULL AND license_arn IS NULL;
CREATE INDEX IF NOT EXISTS idx_mp_sub_tenant ON marketplace_subscriptions (tenant_id);
CREATE INDEX IF NOT EXISTS idx_mp_sub_account ON marketplace_subscriptions (customer_aws_account_id);

CREATE TABLE IF NOT EXISTS marketplace_metering_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  subscription_id UUID NOT NULL REFERENCES marketplace_subscriptions (id) ON DELETE CASCADE,
  usage_hour TIMESTAMPTZ NOT NULL,
  dimension VARCHAR(64) NOT NULL,
  quantity INT NOT NULL CHECK (quantity >= 0),
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DUPLICATE', 'FAILED', 'EXPIRED')),
  metering_record_id VARCHAR(255),
  error TEXT,
  attempts INT NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (subscription_id, usage_hour, dimension)
);
CREATE INDEX IF NOT EXISTS idx_mp_meter_status ON marketplace_metering_records (status, usage_hour);
CREATE INDEX IF NOT EXISTS idx_mp_meter_tenant ON marketplace_metering_records (tenant_id, usage_hour DESC);

CREATE TABLE IF NOT EXISTS marketplace_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source VARCHAR(16) NOT NULL CHECK (source IN ('SNS', 'EVENTBRIDGE', 'MANUAL')),
  message_id VARCHAR(255) NOT NULL UNIQUE,
  event_type VARCHAR(64) NOT NULL,
  customer_aws_account_id VARCHAR(32),
  customer_identifier VARCHAR(255),
  license_arn VARCHAR(512),
  payload JSONB NOT NULL,
  processed_at TIMESTAMPTZ,
  error TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS billing_change_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('UPGRADE', 'DOWNGRADE', 'RENEWAL', 'TERM_CHANGE', 'CANCEL')),
  requested_tier VARCHAR(64),
  term VARCHAR(16) CHECK (term IS NULL OR term IN ('ONE_TIME', 'MONTHLY', 'QUARTERLY', 'YEARLY', 'MULTI_YEAR')),
  message TEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'OFFER_SENT', 'DONE', 'DECLINED', 'WITHDRAWN')),
  owner_note TEXT,
  requested_by VARCHAR(255),
  handled_by VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bcr_status ON billing_change_requests (status, created_at DESC);

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS billing_channel VARCHAR(32) NOT NULL DEFAULT 'DIRECT';
UPDATE tenants SET billing_channel = 'AWS_MARKETPLACE' WHERE aws_customer_identifier IS NOT NULL AND billing_channel = 'DIRECT';

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['marketplace_subscriptions', 'marketplace_metering_records', 'billing_change_requests'] LOOP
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

-- Every new tenant starts with the available products that are on by default (CLM).
-- (0010 only backfilled tenants that existed then.)
CREATE OR REPLACE FUNCTION tenants_default_products() RETURNS trigger AS $$
BEGIN
  INSERT INTO tenant_products (tenant_id, product_code, enabled, changed_by)
  SELECT NEW.id, p.code, TRUE, 'default' FROM platform_products p WHERE p.code = 'CLM' AND p.status = 'AVAILABLE'
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tenants_default_products ON tenants;
CREATE TRIGGER trg_tenants_default_products AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION tenants_default_products();

INSERT INTO tenant_products (tenant_id, product_code, enabled, changed_by)
SELECT t.id, 'CLM', TRUE, 'default' FROM tenants t
 WHERE NOT EXISTS (SELECT 1 FROM tenant_products tp WHERE tp.tenant_id = t.id)
ON CONFLICT DO NOTHING;
