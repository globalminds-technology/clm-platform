-- 0002_row_level_security: tenant isolation on every table with a tenant_id.
--
-- RLS is enabled and FORCED (so it also applies to the table owner, e.g. a managed
-- database owner role). The policy applies to every non-superuser role; superusers
-- bypass RLS, which is why the application must connect as an unprivileged role.
--
-- A request sets either:
--   app.tenant_id = '<uuid>'   (tenant-scoped work), or
--   app.is_system = 'true'     (platform/system work, e.g. schedulers, admin).

DO $$
DECLARE
  t TEXT;
  tenant_tables TEXT[] := ARRAY[
    'users',
    'gateways',
    'gateway_enrollment_tokens',
    'certificates',
    'deploy_targets',
    'deployment_records',
    'gateway_commands',
    'cloud_accounts',
    'ca_integrations',
    'audit_logs',
    'billing_invoices',
    'ssl_vendor_orders',
    'tenant_settings',
    'verified_domains',
    'discovery_jobs',
    'discovery_installations'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I FOR ALL '
      'USING (current_setting(''app.is_system'', true) = ''true'' '
      '       OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) '
      'WITH CHECK (current_setting(''app.is_system'', true) = ''true'' '
      '       OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t
    );
  END LOOP;
END
$$;
