-- 0020_remove_auto_main_gateways
-- Customers use the shared main gateway until they (or staff) ask for a dedicated or on-premises one.
-- Removes the empty placeholder records 0018 created for every customer: only those still waiting
-- (Provisioning), made by the system, with no hub and no substation on them.
SELECT set_config('app.is_system', 'true', false);

CREATE TEMP TABLE _auto_mg ON COMMIT DROP AS
SELECT m.id, m.tenant_id FROM main_gateways m
 WHERE m.decided_by = 'system' AND m.status = 'PROVISIONING' AND m.public_url IS NULL
   AND NOT EXISTS (SELECT 1 FROM gateways g WHERE g.main_gateway_id = m.id)
   AND NOT EXISTS (SELECT 1 FROM hub_instances h WHERE h.main_gateway_id = m.id);

DELETE FROM main_gateways WHERE id IN (SELECT id FROM _auto_mg);

-- 0018 also raised the plan allowance to 1 for those customers; put back what the plan says.
UPDATE tenants SET max_main_gateways = NULL
 WHERE id IN (SELECT tenant_id FROM _auto_mg)
   AND max_main_gateways = 1
   AND COALESCE((SELECT p.max_main_gateways FROM plans p WHERE p.tier = tenants.tier), 0) = 0;

SELECT set_config('app.is_system', '', false);
