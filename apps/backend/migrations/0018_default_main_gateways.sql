-- 0018_default_main_gateways
-- Every customer gets their own main gateway record (Provisioning, already approved). Staff deploy the
-- hub and mark it active; until then substations keep using the shared main gateway.
-- New customers get theirs when they are created (see ensureDefaultMainGateway).
SELECT set_config('app.is_system', 'true', false);

INSERT INTO main_gateways (tenant_id, name, hosting, region, status, is_addon, requested_by, decided_by, decided_at, decision_note)
SELECT t.id, left(t.name, 100) || ' main gateway', 'DEDICATED',
       (SELECT g.code FROM main_gateway_regions g WHERE g.active ORDER BY g.sort_order LIMIT 1),
       'PROVISIONING', FALSE, 'system', 'system', NOW(), 'Created automatically for this customer'
  FROM tenants t
 WHERE t.id <> '00000000-0000-0000-0000-000000000000'
   AND EXISTS (SELECT 1 FROM main_gateway_regions g WHERE g.active)
   AND NOT EXISTS (SELECT 1 FROM main_gateways m WHERE m.tenant_id = t.id AND m.status IN ('REQUESTED','PROVISIONING','AWAITING_SETUP','ACTIVE'))
ON CONFLICT DO NOTHING;

UPDATE tenants SET max_main_gateways = GREATEST(COALESCE(max_main_gateways, (SELECT p.max_main_gateways FROM plans p WHERE p.tier = tenants.tier), 0), 1)
 WHERE id <> '00000000-0000-0000-0000-000000000000'
   AND EXISTS (SELECT 1 FROM main_gateways m WHERE m.tenant_id = tenants.id AND m.decided_by = 'system');

SELECT set_config('app.is_system', '', false);
