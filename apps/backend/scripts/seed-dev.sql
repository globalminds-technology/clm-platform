-- DEVELOPMENT / TEST SEED DATA ONLY. Never run against production.
-- Run with: npm run db:seed:dev   (refuses when NODE_ENV=production)
--
-- Demo tenants: Acme Global Corp (a000...), Beta Dynamics Inc (b000...)
-- All demo users share the password "Password123!".
-- Every insert uses ON CONFLICT DO NOTHING, so re-running never resets data or passwords.

INSERT INTO
    tenants (
        id,
        name,
        slug,
        status,
        tier,
        max_certificates,
        max_gateways
    )
VALUES (
        '00000000-0000-0000-0000-000000000000',
        'CLM SaaS Platform Operator',
        'clm-operator-system',
        'ACTIVE',
        'ENTERPRISE',
        99999,
        999
    ),
    (
        'a0000000-0000-0000-0000-000000000001',
        'Acme Global Corp',
        'acme-global',
        'ACTIVE',
        'ENTERPRISE',
        1000,
        25
    )
ON CONFLICT (id) DO NOTHING;

-- Demo Super Admin (Platform Operator) & 5 Tenant Portal Roles
-- Password for all demo users: "Password123!" (Argon2id)
INSERT INTO
    users (
        id,
        tenant_id,
        email,
        password_hash,
        first_name,
        last_name,
        role,
        status
    )
VALUES 
    (
        '00000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000000',
        'superadmin@clm.platform',
        '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc',
        'Super',
        'Admin',
        'SUPER_ADMIN',
        'ACTIVE'
    ),
    (
        '10000000-0000-0000-0000-000000000001',
        'a0000000-0000-0000-0000-000000000001',
        'admin@acme.com',
        '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc',
        'Alice',
        'Vance',
        'TENANT_ADMIN',
        'ACTIVE'
    ),
    (
        '10000000-0000-0000-0000-000000000002',
        'a0000000-0000-0000-0000-000000000001',
        'devops@acme.com',
        '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc',
        'Bob',
        'Stone',
        'DEVOPS_ENGINEER',
        'ACTIVE'
    ),
    (
        '10000000-0000-0000-0000-000000000003',
        'a0000000-0000-0000-0000-000000000001',
        'security@acme.com',
        '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc',
        'Sarah',
        'Connor',
        'SECURITY_LEAD',
        'ACTIVE'
    ),
    (
        '10000000-0000-0000-0000-000000000004',
        'a0000000-0000-0000-0000-000000000001',
        'auditor@acme.com',
        '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc',
        'Arthur',
        'Dent',
        'AUDITOR',
        'ACTIVE'
    ),
    (
        '10000000-0000-0000-0000-000000000005',
        'a0000000-0000-0000-0000-000000000001',
        'readonly@acme.com',
        '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc',
        'Rachel',
        'Green',
        'READ_ONLY',
        'ACTIVE'
    )
ON CONFLICT (tenant_id, email) DO NOTHING;

-- Demo Gateway
INSERT INTO
    gateways (
        id,
        tenant_id,
        name,
        hostname,
        ip_address,
        version,
        status,
        target_types_supported,
        last_heartbeat_at
    )
VALUES (
        '20000000-0000-0000-0000-000000000001',
        'a0000000-0000-0000-0000-000000000001',
        'us-east-1-prod-gateway',
        'gw-prod-01.acme.internal',
        '10.0.1.15',
        '1.0.0',
        'ONLINE',
        ARRAY['AWS_ACM', 'AWS_ALB', 'NGINX'],
        NOW()
    )
ON CONFLICT (id) DO NOTHING;

-- Demo Certificate
INSERT INTO
    certificates (
        id,
        tenant_id,
        domain,
        sans,
        status,
        key_algorithm,
        issuer,
        serial_number,
        fingerprint_sha256,
        not_before,
        not_after,
        auto_renew,
        renew_before_days,
        gateway_id
    )
VALUES 
    (
        '30000000-0000-0000-0000-000000000001',
        'a0000000-0000-0000-0000-000000000001',
        'payments.example.com',
        ARRAY['payments.example.com', 'www.payments.example.com'],
        'ACTIVE',
        'RSA_2048',
        'DigiCert TLS RSA CA',
        '4a2b9c8d1e7f0a3b5c7d',
        'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        NOW() - INTERVAL '30 days',
        NOW() + INTERVAL '6 days',
        true,
        30,
        '20000000-0000-0000-0000-000000000001'
    ),
    (
        '30000000-0000-0000-0000-000000000002',
        'a0000000-0000-0000-0000-000000000001',
        'api.example.com',
        ARRAY['api.example.com'],
        'EXPIRING_SOON',
        'RSA_2048',
        'Sectigo RSA DV',
        '7b8c9d0e1f2a3b4c5d6e',
        '1234c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        NOW() - INTERVAL '350 days',
        NOW() + INTERVAL '14 days',
        true,
        30,
        '20000000-0000-0000-0000-000000000001'
    ),
    (
        '30000000-0000-0000-0000-000000000003',
        'a0000000-0000-0000-0000-000000000001',
        'auth.example.com',
        ARRAY['auth.example.com', 'sso.example.com'],
        'ACTIVE',
        'ECDSA_P256',
        'Let''s Encrypt R3',
        '9f8e7d6c5b4a3b2c1d',
        'abcd44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        NOW() - INTERVAL '45 days',
        NOW() + INTERVAL '45 days',
        true,
        30,
        '20000000-0000-0000-0000-000000000001'
    ),
    (
        '30000000-0000-0000-0000-000000000004',
        'a0000000-0000-0000-0000-000000000001',
        'admin.example.com',
        ARRAY['admin.example.com'],
        'ACTIVE',
        'RSA_2048',
        'DigiCert TLS RSA CA',
        '3c4d5e6f7a8b9c0d1e',
        '5544c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        NOW() - INTERVAL '15 days',
        NOW() + INTERVAL '120 days',
        true,
        30,
        '20000000-0000-0000-0000-000000000001'
    ),
    (
        '30000000-0000-0000-0000-000000000005',
        'a0000000-0000-0000-0000-000000000001',
        'app.example.com',
        ARRAY['app.example.com'],
        'ACTIVE',
        'ECDSA_P384',
        'GlobalSign RSA OV',
        '8a7b6c5d4e3f2a1b0c',
        '7766c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        NOW() - INTERVAL '40 days',
        NOW() + INTERVAL '140 days',
        true,
        30,
        '20000000-0000-0000-0000-000000000001'
    ),
    (
        '30000000-0000-0000-0000-000000000006',
        'a0000000-0000-0000-0000-000000000001',
        'static.example.com',
        ARRAY['static.example.com'],
        'EXPIRED',
        'RSA_2048',
        'Let''s Encrypt R3',
        '1f2e3d4c5b6a7b8c9d',
        '9988c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        NOW() - INTERVAL '400 days',
        NOW() - INTERVAL '5 days',
        false,
        30,
        '20000000-0000-0000-0000-000000000001'
    )
ON CONFLICT (id) DO NOTHING;

-- Extra platform users
INSERT INTO users (id, tenant_id, email, password_hash, first_name, last_name, role, status) VALUES
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'superadmin@clm.internal', '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc', 'Super', 'Admin', 'SUPER_ADMIN', 'ACTIVE'),
  ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'operator@clm.platform', '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc', 'SaaS', 'Operator', 'SAAS_OPERATOR', 'ACTIVE')
ON CONFLICT (tenant_id, email) DO NOTHING;

-- Acme roles (any missing from the block above)
INSERT INTO users (id, tenant_id, email, password_hash, first_name, last_name, role, status) VALUES
  ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'admin@acme.com', '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc', 'Alice', 'Vance', 'TENANT_ADMIN', 'ACTIVE'),
  ('10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'devops@acme.com', '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc', 'Bob', 'Stone', 'DEVOPS_ENGINEER', 'ACTIVE'),
  ('10000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001', 'security@acme.com', '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc', 'Sarah', 'Connor', 'SECURITY_LEAD', 'ACTIVE'),
  ('10000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000001', 'auditor@acme.com', '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc', 'Arthur', 'Dent', 'AUDITOR', 'ACTIVE'),
  ('10000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000001', 'readonly@acme.com', '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc', 'Rachel', 'Green', 'READ_ONLY', 'ACTIVE')
ON CONFLICT (tenant_id, email) DO NOTHING;

-- Second tenant for cross-tenant isolation tests
INSERT INTO tenants (id, name, slug, status, tier, max_certificates, max_gateways)
VALUES ('b0000000-0000-0000-0000-000000000001', 'Beta Dynamics Inc', 'beta-dynamics', 'ACTIVE', 'ENTERPRISE', 500, 15)
ON CONFLICT (id) DO NOTHING;
INSERT INTO users (id, tenant_id, email, password_hash, first_name, last_name, role, status) VALUES
  ('20000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'admin@beta.com', '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc', 'Bruce', 'Wayne', 'TENANT_ADMIN', 'ACTIVE'),
  ('20000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'devops@beta.com', '$argon2id$v=19$m=65536,t=3,p=4$6HjL+7JfsReqtNVEejxDYA$Lz/iape+CZYS7eUjt5rXQ+qwvBukbFG57AXboUAZegc', 'Barry', 'Allen', 'DEVOPS_ENGINEER', 'ACTIVE')
ON CONFLICT (tenant_id, email) DO NOTHING;

-- Sample inventory records (tracking-only, no certificate material)
INSERT INTO certificates (id, tenant_id, domain, sans, status, issuer, serial_number, fingerprint_sha256, not_before, not_after, auto_renew, renew_before_days)
VALUES
  ('a1111111-1111-1111-1111-111111111111', 'a0000000-0000-0000-0000-000000000001', 'api.acme-corp.internal',
   ARRAY['api.acme-corp.internal', 'app.acme-corp.internal'], 'ACTIVE', 'Let''s Encrypt Authority X3',
   '4a:5b:6c:7d:8e:9f:01', '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
   NOW() - INTERVAL '30 days', NOW() + INTERVAL '60 days', true, 30),
  ('b1111111-1111-1111-1111-111111111111', 'b0000000-0000-0000-0000-000000000001', 'portal.beta-dynamics.io',
   ARRAY['portal.beta-dynamics.io'], 'ACTIVE', 'DigiCert Global Root CA',
   '01:23:45:67:89:ab:cd', '5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8',
   NOW() - INTERVAL '10 days', NOW() + INTERVAL '80 days', true, 30)
ON CONFLICT (id) DO NOTHING;

-- Sample reseller vendor accounts (demo balances)
INSERT INTO vendor_accounts (vendor, name, tier, balance_cents, currency, api_endpoint, status, auto_refill)
SELECT * FROM (VALUES
  ('DIGICERT', 'DigiCert CertCentral API', 'ENTERPRISE_PREMIUM', 1425000::bigint, 'USD', 'https://www.digicert.com/services/v2', 'CONNECTED', true),
  ('SECTIGO', 'Sectigo Certificate Manager (SCM)', 'COMMERCIAL', 680000::bigint, 'USD', 'https://cert-manager.com/api/v1', 'CONNECTED', false),
  ('ENTRUST', 'Entrust Certificate Services', 'ENTERPRISE', 950000::bigint, 'USD', 'https://api.entrust.net/enterprise/v2', 'CONNECTED', false),
  ('LETS_ENCRYPT', 'Let''s Encrypt EAB Integration', 'AUTOMATED_ACME', 0::bigint, 'USD', 'https://acme-v02.api.letsencrypt.org/directory', 'CONNECTED', false)
) AS v(vendor, name, tier, balance_cents, currency, api_endpoint, status, auto_refill)
WHERE NOT EXISTS (SELECT 1 FROM vendor_accounts);

-- Sample gateway releases
INSERT INTO gateway_releases (id, version, released_at, channel, download_url, sha256, summary, cve_patches, pqc_enabled, adapters_added, adoption_rate, min_supported_version)
VALUES
  ('rel-110', '1.1.0', '2026-12-03T00:00:00Z', 'STABLE_ENTERPRISE', 'https://cdn.clm-platform.internal/dist/gateway/v1.1.0/clm-gateway-linux-amd64.tar.gz', '', 'Adds zero-downtime self-upgrade over heartbeat, strict PEM validation, and auto key-directory creation.', '["CVE-2026-CLM-01"]'::jsonb, true, '["NGINX", "Apache", "AWS-ACM", "AWS-ALB"]'::jsonb, 'Latest', '1.0.0'),
  ('rel-100', '1.0.0', '2026-11-26T00:00:00Z', 'STABLE_ENTERPRISE', 'https://cdn.clm-platform.internal/dist/gateway/v1.0.0/clm-gateway-linux-amd64.tar.gz', '', 'Initial Satellite Gateway baseline release (v1.0.0).', '[]'::jsonb, false, '["NGINX", "Apache", "AWS-ACM", "AWS-ALB"]'::jsonb, 'Baseline', '1.0.0')
ON CONFLICT (id) DO NOTHING;
