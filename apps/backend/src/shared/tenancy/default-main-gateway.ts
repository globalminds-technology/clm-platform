import type { PoolClient } from 'pg';

/**
 * Gives a customer their own main gateway record, so each customer has a separate one from day one.
 * It starts in Provisioning (already approved): staff deploy the hub, then mark it active with its address.
 * Until then the customer's substations keep using the shared main gateway.
 *
 * It takes the first active region, counts as the one main gateway included in the plan, and does
 * nothing when the customer already has a live one. Runs in the caller's transaction.
 */
export async function ensureDefaultMainGateway(c: PoolClient, tenantId: string, tenantName: string): Promise<boolean> {
  const r = await c.query(
    `INSERT INTO main_gateways (tenant_id, name, hosting, region, status, is_addon, requested_by, decided_by, decided_at, decision_note)
     SELECT $1, left($2, 100) || ' main gateway', 'DEDICATED', g.code, 'PROVISIONING', FALSE, 'system', 'system', NOW(),
            'Created automatically for this customer'
       FROM main_gateway_regions g
      WHERE g.active
        AND NOT EXISTS (SELECT 1 FROM main_gateways m WHERE m.tenant_id = $1 AND m.status IN ('REQUESTED','PROVISIONING','AWAITING_SETUP','ACTIVE'))
      ORDER BY g.sort_order
      LIMIT 1
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [tenantId, tenantName],
  );
  if (!r.rows.length) return false;
  // The automatic one is part of the plan, so it must not count as an extra.
  await c.query(
    `UPDATE tenants SET max_main_gateways = GREATEST(COALESCE(max_main_gateways, (SELECT p.max_main_gateways FROM plans p WHERE p.tier = tenants.tier), 0), 1)
      WHERE id = $1`,
    [tenantId],
  );
  return true;
}
