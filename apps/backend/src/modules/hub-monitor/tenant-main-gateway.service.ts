import { Injectable } from '@nestjs/common';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';

const HUB_DOWN_AFTER_SEC = 120;
const STUCK_AFTER_MIN = 15;

/** A failed job is history once a later job for the same placement and type has completed (e.g. a successful retry). */
const SUPERSEDED = (t: string) =>
  `(${t}.placement_id IS NOT NULL AND EXISTS (SELECT 1 FROM gateway_jobs s WHERE s.placement_id = ${t}.placement_id AND s.type = ${t}.type AND s.status = 'COMPLETED' AND s.created_at > ${t}.created_at))`;

/**
 * The customer's "Main Gateway" overview: one screen that gathers their certificates by
 * location, expiries, purchase sources, plan, substations and scheduled jobs. Everything
 * runs in the tenant's RLS context; the hub itself is only reported as up or down.
 */
@Injectable()
export class TenantMainGatewayService {
  constructor(private readonly tenantContext: TenantContextService) {}

  overview(tenantId: string) {
    return this.tenantContext.withTenantContext(tenantId, async c => {
      const q = async (sql: string, p: any[] = []) => (await c.query(sql, p)).rows;

      const hubRow = (await q(
        `SELECT MAX(last_heartbeat_at) AS last FROM hub_instances WHERE last_heartbeat_at > NOW() - INTERVAL '7 days'`))[0];
      const last = hubRow?.last ? new Date(hubRow.last) : null;
      const hub = {
        state: !last ? 'NOT_REPORTING' : Date.now() - last.getTime() < HUB_DOWN_AFTER_SEC * 1000 ? 'UP' : 'DOWN',
        lastHeartbeatAt: last,
      };

      // Where each live certificate is: its cloud account, its placements (substation
      // location or cloud account) and its legacy gateway.
      const locSql = `
        WITH live AS (SELECT * FROM certificates WHERE status NOT IN ('REVOKED')),
        loc AS (
          SELECT l.id AS cert_id, ca.provider AS loc FROM live l JOIN cloud_accounts ca ON ca.id = l.cloud_account_id
          UNION SELECT p.certificate_id, g.location_type FROM certificate_placements p JOIN gateways g ON g.id = p.gateway_id
          UNION SELECT p.certificate_id, ca.provider FROM certificate_placements p JOIN cloud_accounts ca ON ca.id = p.cloud_account_id
          UNION SELECT l.id, g.location_type FROM live l JOIN gateways g ON g.id = l.gateway_id
        )`;
      const byLocation = await q(`${locSql}
        SELECT COALESCE(loc.loc, 'NOT_DEPLOYED') AS location, COUNT(DISTINCT live.id)::int AS count,
               COUNT(DISTINCT live.id) FILTER (WHERE live.not_after < NOW())::int AS expired,
               COUNT(DISTINCT live.id) FILTER (WHERE live.not_after >= NOW() AND live.not_after < NOW() + INTERVAL '30 days')::int AS "expiring30d"
          FROM live LEFT JOIN loc ON loc.cert_id = live.id
         GROUP BY 1 ORDER BY 2 DESC`);

      const totals = (await q(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE not_after < NOW())::int AS expired,
                COUNT(*) FILTER (WHERE not_after >= NOW() AND not_after < NOW() + INTERVAL '7 days')::int AS "expiring7d",
                COUNT(*) FILTER (WHERE not_after >= NOW() AND not_after < NOW() + INTERVAL '30 days')::int AS "expiring30d",
                COUNT(*) FILTER (WHERE auto_renew)::int AS "autoRenew"
           FROM certificates WHERE status NOT IN ('REVOKED')`))[0];

      const bySource = await q(
        `SELECT COALESCE(NULLIF(purchased_from, ''), NULLIF(issuer, ''), 'Unknown') AS source, COUNT(*)::int AS count
           FROM certificates WHERE status NOT IN ('REVOKED') GROUP BY 1 ORDER BY 2 DESC LIMIT 8`);

      const expiring = await q(`${locSql}
        SELECT live.id, live.domain, live.not_after AS "notAfter", live.auto_renew AS "autoRenew",
               COALESCE(NULLIF(live.purchased_from, ''), live.issuer) AS "purchasedFrom", live.issued_by AS "issuedBy",
               COALESCE(array_agg(DISTINCT loc.loc) FILTER (WHERE loc.loc IS NOT NULL), '{}') AS locations,
               (SELECT string_agg(g.name, ', ' ORDER BY g.name) FROM certificate_placements p JOIN gateways g ON g.id = p.gateway_id
                 WHERE p.certificate_id = live.id) AS substations
          FROM live LEFT JOIN loc ON loc.cert_id = live.id
         WHERE live.not_after < NOW() + INTERVAL '30 days'
         GROUP BY live.id, live.domain, live.not_after, live.auto_renew, live.purchased_from, live.issuer, live.issued_by
         ORDER BY live.not_after ASC LIMIT 10`);

      const substations = await q(
        `SELECT g.id, g.name, g.environment, g.location_type AS "locationType", g.region, g.site_label AS "siteLabel",
                g.version, g.health_state AS "healthState", g.last_poll_at AS "lastPollAt",
                g.main_gateway_id AS "mainGatewayId", COALESCE(mg.name, 'Shared main gateway') AS "mainGatewayName",
                (g.client_cert_fingerprint IS NOT NULL) AS enrolled,
                (SELECT COUNT(DISTINCT p.certificate_id)::int FROM certificate_placements p WHERE p.gateway_id = g.id) AS certificates,
                (SELECT COUNT(*)::int FROM gateway_jobs j WHERE j.gateway_id = g.id AND j.status IN ('SCHEDULED','DELIVERED')) AS "pendingJobs"
           FROM gateways g LEFT JOIN main_gateways mg ON mg.id = g.main_gateway_id
          WHERE g.agent_kind = 'SUBSTATION'
          ORDER BY CASE g.health_state WHEN 'OFFLINE' THEN 0 WHEN 'MISSED' THEN 1 WHEN 'LATE' THEN 2 ELSE 3 END, g.name`);

      const jobs = (await q(
        `SELECT COUNT(*) FILTER (WHERE status IN ('SCHEDULED','DELIVERED') AND not_before >= NOW() - make_interval(mins => $1))::int AS upcoming,
                COUNT(*) FILTER (WHERE status IN ('SCHEDULED','DELIVERED') AND not_before <  NOW() - make_interval(mins => $1))::int AS stuck,
                COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS "inProgress",
                COUNT(*) FILTER (WHERE status = 'COMPLETED' AND completed_at > NOW() - INTERVAL '7 days')::int AS "completed7d",
                COUNT(*) FILTER (WHERE status IN ('FAILED','EXPIRED') AND updated_at > NOW() - INTERVAL '7 days' AND NOT ${SUPERSEDED('gateway_jobs')})::int AS "failed7d"
           FROM gateway_jobs`, [STUCK_AFTER_MIN]))[0];

      const schedule = await q(
        `SELECT j.id, j.type, j.status, j.not_before AS "notBefore", j.error_message AS "errorMessage",
                g.name AS "gatewayName", g.health_state AS "gatewayHealth", cert.domain AS "certificateDomain",
                (j.status IN ('SCHEDULED','DELIVERED') AND j.not_before < NOW() - make_interval(mins => $1)) AS stuck
           FROM gateway_jobs j JOIN gateways g ON g.id = j.gateway_id
           LEFT JOIN certificates cert ON cert.id = j.certificate_id
          WHERE (j.status IN ('SCHEDULED','DELIVERED','IN_PROGRESS'))
             OR (j.status IN ('FAILED','EXPIRED') AND j.updated_at > NOW() - INTERVAL '7 days' AND NOT ${SUPERSEDED('j')})
          ORDER BY CASE WHEN j.status IN ('FAILED','EXPIRED') THEN 1 ELSE 0 END, j.not_before ASC
          LIMIT 25`, [STUCK_AFTER_MIN]);

      const plan = (await q(
        `SELECT t.tier, p.name, p.max_certificates AS "maxCertificates", p.max_gateways AS "maxGateways",
                COALESCE(t.max_main_gateways, p.max_main_gateways, 0) AS "maxMainGateways",
                (SELECT COUNT(*)::int FROM certificates WHERE status NOT IN ('REVOKED')) AS "usedCertificates",
                (SELECT COUNT(*)::int FROM gateways WHERE agent_kind = 'SUBSTATION') AS "usedSubstations"
           FROM tenants t
           LEFT JOIN LATERAL (SELECT * FROM plans WHERE tier = t.tier ORDER BY effective_date DESC NULLS LAST LIMIT 1) p ON TRUE
          WHERE t.id = $1`, [tenantId]))[0] || null;

      return {
        hub,
        certificates: { ...totals, byLocation, bySource, expiring },
        substations,
        jobs: { ...jobs, schedule },
        plan,
        checkedAt: new Date().toISOString(),
      };
    });
  }
}
