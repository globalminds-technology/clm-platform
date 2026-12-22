-- 0007_certificate_workflow
-- Phase 3: products and owners, domain entries, certificate requests with approvals,
-- certificate placements (DC/DR/...), apply modes, and the per-tenant internal CA.

-- Products own domains and pay for certificates; their approvers approve requests.
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  name VARCHAR(128) NOT NULL,
  description TEXT,
  budget_cents BIGINT,
  budget_period VARCHAR(16) NOT NULL DEFAULT 'YEAR' CHECK (budget_period IN ('MONTH', 'QUARTER', 'YEAR')),
  approvals_required INT NOT NULL DEFAULT 1 CHECK (approvals_required BETWEEN 1 AND 5),
  auto_approve_renewals BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS product_members (
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL CHECK (role IN ('OWNER', 'APPROVER')),
  PRIMARY KEY (product_id, user_id)
);

-- Names (exact or parent domains) mapped to products. Unknown names referenced by a
-- request are auto-created as UNASSIGNED for the Tenant Admin to assign.
CREATE TABLE IF NOT EXISTS domain_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  product_id UUID REFERENCES products (id) ON DELETE SET NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'ASSIGNED' CHECK (status IN ('ASSIGNED', 'UNASSIGNED')),
  auto_created BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS certificate_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  certificate_id UUID REFERENCES certificates (id) ON DELETE SET NULL,
  request_type VARCHAR(16) NOT NULL CHECK (request_type IN ('NEW', 'RENEWAL', 'IMPORT')),
  cert_type VARCHAR(16) NOT NULL CHECK (cert_type IN ('SINGLE', 'WILDCARD', 'SAN', 'INTERNAL')),
  common_name VARCHAR(255) NOT NULL,
  sans TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  key_algorithm VARCHAR(16) NOT NULL DEFAULT 'ECDSA_P256',
  issuer VARCHAR(64) NOT NULL,                 -- 'INTERNAL' or a ca_integrations id
  product_id UUID REFERENCES products (id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('PENDING_ASSIGNMENT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED',
                                                'ISSUING', 'ISSUED', 'FAILED', 'CANCELLED')),
  approvals_required INT NOT NULL DEFAULT 1,
  policy_result JSONB NOT NULL DEFAULT '{}'::jsonb,
  estimated_cost_cents BIGINT,
  apply_mode VARCHAR(16) NOT NULL DEFAULT 'AUTO' CHECK (apply_mode IN ('AUTO', 'MANUAL', 'SCHEDULED')),
  apply_at TIMESTAMPTZ,
  justification TEXT,
  requested_by UUID REFERENCES users (id) ON DELETE SET NULL,
  requested_by_email VARCHAR(255),
  error_message TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (apply_mode <> 'SCHEDULED' OR apply_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_cert_requests_status ON certificate_requests (tenant_id, status);

CREATE TABLE IF NOT EXISTS certificate_request_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  request_id UUID NOT NULL REFERENCES certificate_requests (id) ON DELETE CASCADE,
  approver_id UUID REFERENCES users (id) ON DELETE SET NULL,
  approver_email VARCHAR(255) NOT NULL,
  decision VARCHAR(8) NOT NULL CHECK (decision IN ('APPROVE', 'REJECT', 'AUTO')),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (request_id, approver_id)
);

-- One logical certificate, installed in several places. Each placement has its own key
-- generated on (or imported into) its substation, and its own issued certificate.
CREATE TABLE IF NOT EXISTS certificate_placements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  certificate_id UUID NOT NULL REFERENCES certificates (id) ON DELETE CASCADE,
  label VARCHAR(64) NOT NULL,
  gateway_id UUID REFERENCES gateways (id) ON DELETE SET NULL,
  cloud_account_id UUID REFERENCES cloud_accounts (id) ON DELETE SET NULL,
  region VARCHAR(64),
  profile VARCHAR(16) NOT NULL DEFAULT 'NGINX',
  overrides JSONB NOT NULL DEFAULT '{}'::jsonb,       -- install paths, verify host/port
  cloud_resource_id VARCHAR(512),
  key_id VARCHAR(128),
  csr_pem TEXT,
  certificate_pem TEXT,
  chain_pem TEXT,
  fingerprint_sha256 VARCHAR(64),
  not_after TIMESTAMPTZ,
  deployed_fingerprint VARCHAR(64),
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'KEY_PENDING', 'ISSUING', 'ISSUED',
                                                                  'AWAITING_APPLY', 'SCHEDULED', 'DEPLOYING', 'DEPLOYED', 'FAILED')),
  last_job_id UUID,
  error_message TEXT,
  deployed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (certificate_id, label)
);

ALTER TABLE certificates ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES products (id) ON DELETE SET NULL;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS chain_pem TEXT;
ALTER TABLE gateway_jobs ADD COLUMN IF NOT EXISTS placement_id UUID REFERENCES certificate_placements (id) ON DELETE SET NULL;
ALTER TABLE gateway_jobs ADD COLUMN IF NOT EXISTS request_id UUID REFERENCES certificate_requests (id) ON DELETE SET NULL;
ALTER TABLE gateways ADD COLUMN IF NOT EXISTS kek_public_key VARCHAR(64);

-- Per-tenant internal CA (signs CSRs for internal names). The key is encrypted at rest.
CREATE TABLE IF NOT EXISTS internal_cas (
  tenant_id UUID PRIMARY KEY REFERENCES tenants (id) ON DELETE CASCADE,
  certificate_pem TEXT NOT NULL,
  encrypted_private_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tenant isolation (same policy as 0002)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['products', 'product_members', 'domain_entries', 'certificate_requests',
                           'certificate_request_approvals', 'certificate_placements', 'internal_cas'] LOOP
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
