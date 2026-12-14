import { ForbiddenException } from '@nestjs/common';
import type { PoolClient } from 'pg';

/**
 * Plan limits, checked inside the same transaction as the insert.
 *
 * A per-tenant advisory lock serialises the count and the insert, so two
 * requests at the same moment cannot both take the last slot. Revoked
 * certificates do not count against the limit.
 */
export interface QuotaUse {
  used: number;
  max: number;
  tier: string;
}

async function lock(client: PoolClient, kind: string, tenantId: string) {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`quota:${kind}:${tenantId}`]);
}

export async function certificateQuota(client: PoolClient, tenantId: string): Promise<QuotaUse> {
  await lock(client, 'certificates', tenantId);
  const r = (
    await client.query(
      `SELECT t.tier,
              COALESCE(t.max_certificates, p.max_certificates, 50) AS max,
              (SELECT COUNT(*) FROM certificates c WHERE c.tenant_id = t.id AND c.status <> 'REVOKED') AS used
         FROM tenants t LEFT JOIN plans p ON p.tier = t.tier
        WHERE t.id = $1`,
      [tenantId],
    )
  ).rows[0];
  return { used: Number(r?.used ?? 0), max: Number(r?.max ?? 50), tier: r?.tier || 'COMMUNITY' };
}

export class CertificateQuotaExceeded extends ForbiddenException {
  constructor(q: QuotaUse, adding = 1) {
    super(
      `Certificate limit reached: ${q.used} of ${q.max} on the ${q.tier} plan` +
        (adding > 1 ? ` (this adds ${adding})` : '') +
        '. Revoke unused certificates or upgrade the plan.',
    );
  }
}

/** Throws when adding `adding` certificates would go over the plan limit. */
export async function assertCertificateQuota(client: PoolClient, tenantId: string, adding = 1): Promise<QuotaUse> {
  const q = await certificateQuota(client, tenantId);
  if (q.used + adding > q.max) throw new CertificateQuotaExceeded(q, adding);
  return q;
}

/** For discovery/inventory: true when one more certificate fits. Never throws. */
export async function hasCertificateRoom(client: PoolClient, tenantId: string): Promise<boolean> {
  const q = await certificateQuota(client, tenantId);
  return q.used < q.max;
}

export async function assertGatewayQuota(client: PoolClient, tenantId: string): Promise<QuotaUse> {
  await lock(client, 'gateways', tenantId);
  const r = (
    await client.query(
      `SELECT t.tier,
              COALESCE(t.max_gateways, p.max_gateways, 2) AS max,
              (SELECT COUNT(*) FROM gateways g WHERE g.tenant_id = t.id) AS used
         FROM tenants t LEFT JOIN plans p ON p.tier = t.tier
        WHERE t.id = $1`,
      [tenantId],
    )
  ).rows[0];
  const q = { used: Number(r?.used ?? 0), max: Number(r?.max ?? 2), tier: r?.tier || 'COMMUNITY' };
  if (q.used >= q.max) {
    throw new ForbiddenException(`Gateway limit reached: ${q.used} of ${q.max} on the ${q.tier} plan. Remove an unused gateway or upgrade the plan.`);
  }
  return q;
}

/** Safety cap: substations one main gateway may serve (MAIN_GATEWAY_SUBSTATION_CAP, default 500). */
export function mainGatewaySubstationCap(): number {
  const n = Number(process.env.MAIN_GATEWAY_SUBSTATION_CAP);
  return Number.isInteger(n) && n > 0 ? n : 500;
}

/** Main gateway statuses that hold a slot. */
export const LIVE_MAIN_GATEWAY_STATUSES = ['REQUESTED', 'PROVISIONING', 'AWAITING_SETUP', 'ACTIVE'];

/**
 * Owned main gateways included in the plan (tenant override first, then the plan).
 * `used` counts live gateways, except add-on requests still waiting for approval.
 * Locked like the other quotas so two requests cannot both take the last slot.
 */
export async function mainGatewayQuota(client: PoolClient, tenantId: string): Promise<QuotaUse & { status: string }> {
  await lock(client, 'main_gateways', tenantId);
  const r = (
    await client.query(
      `SELECT t.tier, t.status,
              COALESCE(t.max_main_gateways, p.max_main_gateways, 0) AS max,
              (SELECT COUNT(*) FROM main_gateways m
                WHERE m.tenant_id = t.id AND m.status = ANY($2::text[])
                  AND NOT (m.status = 'REQUESTED' AND m.is_addon)) AS used
         FROM tenants t LEFT JOIN plans p ON p.tier = t.tier
        WHERE t.id = $1`,
      [tenantId, LIVE_MAIN_GATEWAY_STATUSES],
    )
  ).rows[0];
  return { used: Number(r?.used ?? 0), max: Number(r?.max ?? 0), tier: r?.tier || 'COMMUNITY', status: r?.status || 'ACTIVE' };
}
