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
