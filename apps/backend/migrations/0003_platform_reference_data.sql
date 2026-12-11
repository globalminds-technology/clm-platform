-- 0003_platform_reference_data: data every environment needs.
-- (Demo tenants, users and sample data live in scripts/seed-dev.sql, never here.)

-- The platform operator tenant that owns platform-level users (super admin, operators).
INSERT INTO tenants (id, name, slug, status, tier, max_certificates, max_gateways)
VALUES ('00000000-0000-0000-0000-000000000000', 'CLM SaaS Platform Operator', 'clm-operator-system',
        'ACTIVE', 'ENTERPRISE', 99999, 999)
ON CONFLICT (id) DO NOTHING;

-- Default subscription plans (editable later in the Super Admin portal).
INSERT INTO plans (id, tier, name, max_certificates, max_gateways, price_monthly, features, effective_date)
VALUES
  ('plan_community', 'COMMUNITY', 'Community Plan', 50, 2, 0,
   '["Up to 50 SSL certificates", "2 On-Prem Gateway daemons", "Community Support", "Basic Auto-Renewal"]'::jsonb, '2026-01-01T00:00:00Z'),
  ('plan_paygo', 'AWS_MARKETPLACE_PAYGO', 'AWS Marketplace PayGO', 250, 10, 299,
   '["Up to 250 SSL certificates", "10 Local Gateways", "Hourly Metering via AWS", "AWS ALB & ACM Integration"]'::jsonb, '2026-01-01T00:00:00Z'),
  ('plan_pro', 'PROFESSIONAL', 'Professional Team', 500, 15, 599,
   '["Up to 500 SSL certificates", "15 Gateways", "Team RBAC & Audit Trails", "Priority Email Support"]'::jsonb, '2026-01-01T00:00:00Z'),
  ('plan_enterprise', 'ENTERPRISE', 'Enterprise Dedicated', 1000, 25, 1299,
   '["Unlimited / 1000+ Certificates", "25+ High Availability Gateways", "Dedicated 24/7 SLA", "Custom RLS Partitioning"]'::jsonb, '2026-01-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;
