-- Phase 5: identity (Keycloak organizations, customer IdPs, group -> role mapping),
-- per-product roles, and platform products enabled per tenant and per substation.

-- ---------------------------------------------------------------- platform products
CREATE TABLE IF NOT EXISTS platform_products (
  code VARCHAR(32) PRIMARY KEY,                     -- CLM | MONITORING
  name VARCHAR(128) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'COMING_SOON', 'RETIRED')),
  runs_on_substation BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0
);

INSERT INTO platform_products (code, name, description, status, runs_on_substation, sort_order) VALUES
  ('CLM', 'Certificate Lifecycle', 'Discover, request, approve, issue, deploy and renew certificates.', 'AVAILABLE', true, 1),
  ('MONITORING', 'Monitoring', 'Logs, metrics, alarms and dashboards from substations.', 'COMING_SOON', true, 2)
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, runs_on_substation = EXCLUDED.runs_on_substation, sort_order = EXCLUDED.sort_order;

CREATE TABLE IF NOT EXISTS tenant_products (
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  product_code VARCHAR(32) NOT NULL REFERENCES platform_products (code),
  enabled BOOLEAN NOT NULL DEFAULT true,
  changed_by VARCHAR(255),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, product_code)
);

-- Every existing tenant keeps Certificate Lifecycle.
INSERT INTO tenant_products (tenant_id, product_code, enabled, changed_by)
SELECT id, 'CLM', true, 'migration' FROM tenants
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS gateway_products (
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  gateway_id UUID NOT NULL REFERENCES gateways (id) ON DELETE CASCADE,
  product_code VARCHAR(32) NOT NULL REFERENCES platform_products (code),
  changed_by VARCHAR(255),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (gateway_id, product_code)
);

-- Every existing substation keeps Certificate Lifecycle.
INSERT INTO gateway_products (tenant_id, gateway_id, product_code, changed_by)
SELECT tenant_id, id, 'CLM', 'migration' FROM gateways
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- identity
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS keycloak_org_id VARCHAR(64);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS keycloak_org_alias VARCHAR(255);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tenants_keycloak_org_alias ON tenants (keycloak_org_alias) WHERE keycloak_org_alias IS NOT NULL;
-- Local password login can be switched off once SSO works (admins keep a break-glass account).
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS password_login_enabled BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_source VARCHAR(16) NOT NULL DEFAULT 'LOCAL';
ALTER TABLE users ADD COLUMN IF NOT EXISTS external_id VARCHAR(255);         -- Keycloak subject
ALTER TABLE users ADD COLUMN IF NOT EXISTS identity_provider VARCHAR(128);   -- IdP alias used at last login
ALTER TABLE users ADD COLUMN IF NOT EXISTS role_overridden BOOLEAN NOT NULL DEFAULT false; -- admin changed the role; SSO mapping stops applying
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;                 -- SSO users have no local password
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_external_id ON users (tenant_id, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS tenant_identity_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  alias VARCHAR(128) NOT NULL UNIQUE,                -- Keycloak IdP alias (global in the realm)
  kind VARCHAR(32) NOT NULL CHECK (kind IN ('ENTRA_ID', 'GOOGLE', 'AWS_IAM_IDENTITY_CENTER', 'AD_FS', 'OKTA', 'OIDC', 'SAML')),
  protocol VARCHAR(8) NOT NULL CHECK (protocol IN ('OIDC', 'SAML')),
  display_name VARCHAR(128) NOT NULL,
  domains TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],  -- email domains routed to this IdP
  config JSONB NOT NULL DEFAULT '{}'::jsonb,         -- non-secret settings (issuer, metadata URL, client id, ...)
  encrypted_secret TEXT,                             -- {ciphertext, iv, tag} of the client secret (OIDC)
  groups_claim VARCHAR(255),
  default_role VARCHAR(50) NOT NULL DEFAULT 'AUDITOR',
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACTIVE', 'ERROR', 'DISABLED')),
  last_error TEXT,
  last_login_at TIMESTAMPTZ,
  created_by VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- IdP group -> tenant role, optionally scoped to one certificate product.
CREATE TABLE IF NOT EXISTS sso_group_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  idp_group VARCHAR(512) NOT NULL,
  role VARCHAR(50) NOT NULL,
  product_id UUID REFERENCES products (id) ON DELETE CASCADE,
  product_role VARCHAR(16) CHECK (product_role IN ('OWNER', 'APPROVER', 'MANAGER', 'CREATOR', 'VIEWER')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, idp_group, role, product_id)
);

-- Per-product roles: owners/approvers decide; managers/creators request; viewers read.
ALTER TABLE product_members DROP CONSTRAINT IF EXISTS product_members_role_check;
ALTER TABLE product_members ADD CONSTRAINT product_members_role_check CHECK (role IN ('OWNER', 'APPROVER', 'MANAGER', 'CREATOR', 'VIEWER'));
ALTER TABLE product_members ADD COLUMN IF NOT EXISTS source VARCHAR(16) NOT NULL DEFAULT 'MANUAL'; -- MANUAL | SSO

-- Tenant isolation (same policy as 0002)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['tenant_products', 'gateway_products', 'tenant_identity_providers', 'sso_group_mappings'] LOOP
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


