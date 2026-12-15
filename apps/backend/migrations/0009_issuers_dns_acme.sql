-- 0009_issuers_dns_acme
-- Phase 4: issuers (purchased from vs issued by), issuer orders with DCV, DNS automation
-- (provider accounts + published records), cloud certificate locations (one certificate
-- seen in many accounts/regions), and the ACME server (RFC 8555) with external account binding.

ALTER TABLE certificates ADD COLUMN IF NOT EXISTS purchased_from VARCHAR(64);
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS issued_by VARCHAR(255);

-- DNS provider accounts used to publish validation records (TXT / CNAME).
CREATE TABLE IF NOT EXISTS dns_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  provider VARCHAR(32) NOT NULL CHECK (provider IN ('ROUTE53', 'CLOUDFLARE', 'GODADDY', 'NAMECHEAP', 'AZURE_DNS', 'GCP_DNS', 'OCI_DNS')),
  name VARCHAR(128) NOT NULL,
  zones TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],   -- zones this account serves, e.g. {acme.com}
  encrypted_credentials TEXT NOT NULL,             -- AES-256-GCM JSON {ciphertext, iv, tag}
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ERROR')),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, name)
);

-- Every record we ask to exist: published automatically, or shown for manual entry.
CREATE TABLE IF NOT EXISTS dns_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  dns_provider_id UUID REFERENCES dns_providers (id) ON DELETE SET NULL,
  purpose VARCHAR(32) NOT NULL,                    -- ACME_DNS01 | CA_DCV | DOMAIN_VERIFY
  reference_id VARCHAR(128),                       -- order / challenge this belongs to
  zone VARCHAR(255),
  name VARCHAR(255) NOT NULL,
  type VARCHAR(8) NOT NULL CHECK (type IN ('TXT', 'CNAME')),
  value TEXT NOT NULL,
  mode VARCHAR(8) NOT NULL CHECK (mode IN ('AUTO', 'MANUAL')),
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PUBLISHED', 'VERIFIED', 'FAILED', 'REMOVED')),
  error_message TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dns_records_ref ON dns_records (tenant_id, reference_id);

-- Orders placed with external issuers (may wait for DCV / CA processing).
CREATE TABLE IF NOT EXISTS issuer_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  placement_id UUID REFERENCES certificate_placements (id) ON DELETE SET NULL,
  certificate_id UUID REFERENCES certificates (id) ON DELETE SET NULL,
  ca_integration_id UUID REFERENCES ca_integrations (id) ON DELETE SET NULL,
  provider VARCHAR(32) NOT NULL,
  external_order_id VARCHAR(255),
  names TEXT[] NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('PENDING_DCV', 'PENDING_ISSUANCE', 'ISSUED', 'FAILED', 'CANCELLED')),
  dcv JSONB NOT NULL DEFAULT '[]'::jsonb,
  cost_cents BIGINT,
  purchased_from VARCHAR(64),
  issued_by VARCHAR(255),
  error_message TEXT,
  attempts INT NOT NULL DEFAULT 0,
  next_check_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_issuer_orders_due ON issuer_orders (status, next_check_at);

-- Where a certificate lives in clouds. The same certificate (fingerprint) imported in
-- two accounts or regions is one certificate with two locations.
CREATE TABLE IF NOT EXISTS certificate_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  certificate_id UUID NOT NULL REFERENCES certificates (id) ON DELETE CASCADE,
  cloud_account_id UUID REFERENCES cloud_accounts (id) ON DELETE CASCADE,
  provider VARCHAR(32) NOT NULL,                   -- AWS_ACM | GCP_CERTIFICATE_MANAGER | AZURE_KEY_VAULT | OCI_CERTIFICATES
  account_ref VARCHAR(255),                        -- AWS account id / subscription / project / tenancy
  region VARCHAR(64),
  resource_id VARCHAR(1024) NOT NULL,              -- ARN / resource name / OCID
  in_use BOOLEAN,
  exportable BOOLEAN,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, resource_id)
);

-- ACME server
CREATE TABLE IF NOT EXISTS acme_eab_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  kid VARCHAR(64) NOT NULL UNIQUE,
  encrypted_hmac TEXT NOT NULL,
  name VARCHAR(128) NOT NULL,
  product_id UUID REFERENCES products (id) ON DELETE SET NULL,
  issuer VARCHAR(64) NOT NULL DEFAULT 'INTERNAL',
  allowed_names TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], -- empty = the product's domains
  max_validity_days INT NOT NULL DEFAULT 90,
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
  used_at TIMESTAMPTZ,
  created_by VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS acme_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  eab_key_id UUID NOT NULL REFERENCES acme_eab_keys (id) ON DELETE CASCADE,
  jwk JSONB NOT NULL,
  thumbprint VARCHAR(64) NOT NULL UNIQUE,
  contact TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  status VARCHAR(16) NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'deactivated', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS acme_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES acme_accounts (id) ON DELETE CASCADE,
  identifiers JSONB NOT NULL,
  status VARCHAR(16) NOT NULL CHECK (status IN ('pending', 'ready', 'processing', 'valid', 'invalid')),
  expires_at TIMESTAMPTZ NOT NULL,
  not_before TIMESTAMPTZ,
  not_after TIMESTAMPTZ,
  certificate_id UUID REFERENCES certificates (id) ON DELETE SET NULL,
  certificate_pem TEXT,
  error JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS acme_authorizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES acme_orders (id) ON DELETE CASCADE,
  identifier VARCHAR(255) NOT NULL,
  wildcard BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(16) NOT NULL CHECK (status IN ('pending', 'valid', 'invalid', 'deactivated', 'expired', 'revoked')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS acme_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  authorization_id UUID NOT NULL REFERENCES acme_authorizations (id) ON DELETE CASCADE,
  type VARCHAR(16) NOT NULL CHECK (type IN ('http-01', 'dns-01')),
  token VARCHAR(64) NOT NULL,
  status VARCHAR(16) NOT NULL CHECK (status IN ('pending', 'processing', 'valid', 'invalid')),
  validated_at TIMESTAMPTZ,
  error JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Nonces are not tenant data (issued before the account is known).
CREATE TABLE IF NOT EXISTS acme_nonces (
  nonce VARCHAR(64) PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);

-- Tenant isolation (same policy as 0002)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['dns_providers', 'dns_records', 'issuer_orders', 'certificate_locations', 'acme_eab_keys',
                           'acme_accounts', 'acme_orders', 'acme_authorizations', 'acme_challenges'] LOOP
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
