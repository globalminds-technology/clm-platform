import { Injectable, NotFoundException } from '@nestjs/common';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';

/** A hub whose last heartbeat is older than this is shown as down. */
const HUB_DOWN_AFTER_SEC = 120;
/** A job this long past its run time without starting is "stuck". */
const STUCK_AFTER_MIN = 15;
/**
 * Substation certificates last 30 days and renew themselves 7 days before expiry, so fewer than
 * 6 days left means a renewal was missed.
 */
const EXPIRY_WARN_DAYS = 6;

export interface HubJobsQuery {
  tenantId?: string;
  gatewayId?: string;
  mainGatewayId?: string;
  type?: string;
  status?: string;
  view?: 'upcoming' | 'stuck' | 'failed' | 'all';
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

/**
 * Read-only view of the main gateway (hub), every tenant's substations and the job
 * queue, for platform staff (SaaS Controller). Staff never see job payloads or keys,
 * and cannot change tenant jobs: customers own them in the Tenant Portal.
 */
@Injectable()
export class HubMonitorService {
  constructor(private readonly tenantContext: TenantContextService) {}

  async status() {
    return this.tenantContext.withSystemContext(async c => {
      const hubs = (await c.query(
        `SELECT instance_id AS "instanceId", hostname, listen_addr AS "listenAddr", version,
                started_at AS "startedAt", last_heartbeat_at AS "lastHeartbeatAt",
                ca_cert_expires_at AS "caCertExpiresAt", server_cert_expires_at AS "serverCertExpiresAt",
                signing_key_fingerprint AS "signingKeyFingerprint", stats,
                (last_heartbeat_at > NOW() - make_interval(secs => $1)) AS up
           FROM hub_instances
          WHERE last_heartbeat_at > NOW() - INTERVAL '7 days'
          ORDER BY last_heartbeat_at DESC`, [HUB_DOWN_AFTER_SEC])).rows;

      const subs = (await c.query(
        `SELECT health_state AS state, COUNT(*)::int AS n FROM gateways
          WHERE agent_kind = 'SUBSTATION' AND client_cert_fingerprint IS NOT NULL GROUP BY health_state`)).rows;
      const substations: Record<string, number> = { HEALTHY: 0, LATE: 0, MISSED: 0, OFFLINE: 0, UNKNOWN: 0 };
      for (const r of subs) substations[r.state] = r.n;

      const j = (await c.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'SCHEDULED')::int                                     AS scheduled,
           COUNT(*) FILTER (WHERE status = 'DELIVERED')::int                                     AS delivered,
           COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int                                   AS "inProgress",
           COUNT(*) FILTER (WHERE status = 'COMPLETED' AND completed_at > NOW() - INTERVAL '24 hours')::int AS "completed24h",
           COUNT(*) FILTER (WHERE status = 'FAILED' AND updated_at > NOW() - INTERVAL '24 hours')::int     AS "failed24h",
           COUNT(*) FILTER (WHERE status = 'EXPIRED' AND updated_at > NOW() - INTERVAL '24 hours')::int    AS "expired24h",
           COUNT(*) FILTER (WHERE status IN ('SCHEDULED','DELIVERED') AND overdue)::int             AS stuck,
           COUNT(*) FILTER (WHERE status IN ('SCHEDULED','DELIVERED') AND NOT overdue AND not_before <= NOW() + INTERVAL '24 hours')::int AS "due24h",
           COUNT(*) FILTER (WHERE status IN ('SCHEDULED','DELIVERED') AND NOT overdue AND not_before <= NOW() + INTERVAL '7 days')::int   AS "due7d",
           COUNT(*) FILTER (WHERE status IN ('SCHEDULED','DELIVERED') AND NOT overdue AND not_before <= NOW() + INTERVAL '30 days')::int  AS "due30d"
         FROM (SELECT status, not_before, completed_at, updated_at,
                      not_before < NOW() - make_interval(mins => $1) AS overdue FROM gateway_jobs) g`, [STUCK_AFTER_MIN])).rows[0];

      const certs = (await c.query(
        `SELECT COUNT(*)::int AS n FROM gateways
          WHERE agent_kind = 'SUBSTATION' AND client_cert_expires_at < NOW() + make_interval(days => $1)`, [EXPIRY_WARN_DAYS])).rows[0].n;
      const latest = (await c.query(
        `SELECT MAX(version) AS v FROM gateways WHERE agent_kind = 'SUBSTATION' AND client_cert_fingerprint IS NOT NULL`)).rows[0].v;
      const outdated = latest
        ? (await c.query(
            `SELECT COUNT(*)::int AS n FROM gateways
              WHERE agent_kind = 'SUBSTATION' AND client_cert_fingerprint IS NOT NULL AND version <> $1`, [latest])).rows[0].n
        : 0;

      // Customers on the shared main gateway: every workspace with a substation on it.
      const sharedCustomers = (await c.query(
        `SELECT t.id, t.name, COUNT(g.id)::int AS substations
           FROM gateways g JOIN tenants t ON t.id = g.tenant_id
          WHERE g.agent_kind = 'SUBSTATION' AND g.client_cert_fingerprint IS NOT NULL AND g.main_gateway_id IS NULL
          GROUP BY t.id, t.name ORDER BY t.name`)).rows;

      const anyUp = hubs.some(h => h.up);
      return {
        sharedCustomers,
        state: hubs.length === 0 ? 'NOT_REPORTING' : anyUp ? 'UP' : 'DOWN',
        downAfterSec: HUB_DOWN_AFTER_SEC,
        hubs,
        substations: { ...substations, total: Object.values(substations).reduce((a, b) => a + b, 0) },
        jobs: j,
        warnings: {
          substationCertsExpiring: certs,
          substationsOutdated: outdated,
          latestSubstationVersion: latest,
          stuckAfterMin: STUCK_AFTER_MIN,
        },
        checkedAt: new Date().toISOString(),
      };
    });
  }

  async substations(q: { tenantId?: string; state?: string; mainGatewayId?: string }) {
    return this.tenantContext.withSystemContext(async c => {
      const where = [`g.agent_kind = 'SUBSTATION'`, `g.client_cert_fingerprint IS NOT NULL`];
      const params: any[] = [];
      if (q.tenantId) { params.push(q.tenantId); where.push(`g.tenant_id = $${params.length}`); }
      if (q.state) { params.push(q.state); where.push(`g.health_state = $${params.length}`); }
      if (q.mainGatewayId === 'shared') where.push('g.main_gateway_id IS NULL');
      else if (q.mainGatewayId) { params.push(q.mainGatewayId); where.push(`g.main_gateway_id = $${params.length}`); }
      return (await c.query(
        `SELECT g.id, g.name, g.tenant_id AS "tenantId", t.name AS "tenantName", g.environment, g.location_type AS "locationType",
                g.region, g.site_label AS "siteLabel", g.os, g.version, g.health_state AS "healthState",
                g.last_poll_at AS "lastPollAt", g.poll_interval_sec AS "pollIntervalSec",
                g.client_cert_expires_at AS "clientCertExpiresAt",
                g.main_gateway_id AS "mainGatewayId", COALESCE(mg.name, 'Shared main gateway') AS "mainGatewayName",
                (SELECT COUNT(*)::int FROM gateway_jobs j WHERE j.gateway_id = g.id AND j.status IN ('SCHEDULED','DELIVERED')) AS "pendingJobs",
                (SELECT COUNT(*)::int FROM gateway_jobs j WHERE j.gateway_id = g.id AND j.status = 'FAILED'
                    AND j.updated_at > NOW() - INTERVAL '24 hours') AS "failed24h"
           FROM gateways g JOIN tenants t ON t.id = g.tenant_id LEFT JOIN main_gateways mg ON mg.id = g.main_gateway_id
          WHERE ${where.join(' AND ')}
          ORDER BY CASE g.health_state WHEN 'OFFLINE' THEN 0 WHEN 'MISSED' THEN 1 WHEN 'LATE' THEN 2 ELSE 3 END, t.name, g.name`,
        params)).rows;
    });
  }

  async jobs(q: HubJobsQuery) {
    const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
    const offset = Math.max(Number(q.offset) || 0, 0);
    return this.tenantContext.withSystemContext(async c => {
      const where: string[] = [];
      const params: any[] = [];
      const add = (sql: string, v: any) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
      if (q.tenantId) add('j.tenant_id = ?', q.tenantId);
      if (q.gatewayId) add('j.gateway_id = ?', q.gatewayId);
      if (q.mainGatewayId === 'shared') where.push('j.gateway_id IN (SELECT id FROM gateways WHERE main_gateway_id IS NULL)');
      else if (q.mainGatewayId) add('j.gateway_id IN (SELECT id FROM gateways WHERE main_gateway_id = ?)', q.mainGatewayId);
      if (q.type) add('j.type = ?', q.type);
      if (q.status) add('j.status = ?', q.status);
      if (q.from) add('j.not_before >= ?', new Date(q.from));
      if (q.to) add('j.not_before <= ?', new Date(q.to));
      let order = 'j.created_at DESC';
      switch (q.view) {
        case 'upcoming':
          where.push(`j.status IN ('SCHEDULED','DELIVERED')`, `j.not_before >= NOW() - make_interval(mins => ${STUCK_AFTER_MIN})`);
          order = 'j.not_before ASC';
          break;
        case 'stuck':
          where.push(`j.status IN ('SCHEDULED','DELIVERED')`, `j.not_before < NOW() - make_interval(mins => ${STUCK_AFTER_MIN})`);
          order = 'j.not_before ASC';
          break;
        case 'failed':
          where.push(`j.status IN ('FAILED','EXPIRED')`);
          order = 'j.updated_at DESC';
          break;
      }
      const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = (await c.query(`SELECT COUNT(*)::int AS n FROM gateway_jobs j ${w}`, params)).rows[0].n;
      params.push(limit, offset);
      const items = (await c.query(
        `SELECT j.id, j.kind, j.type, j.status, j.not_before AS "notBefore", j.expires_at AS "expiresAt",
                j.attempts, j.delivered_at AS "deliveredAt", j.started_at AS "startedAt", j.completed_at AS "completedAt",
                j.created_at AS "createdAt", j.error_message AS "errorMessage",
                j.tenant_id AS "tenantId", t.name AS "tenantName", j.gateway_id AS "gatewayId", g.name AS "gatewayName",
                g.health_state AS "gatewayHealth", cert.domain AS "certificateDomain"
           FROM gateway_jobs j
           JOIN tenants t ON t.id = j.tenant_id
           JOIN gateways g ON g.id = j.gateway_id
           LEFT JOIN certificates cert ON cert.id = j.certificate_id
           ${w}
          ORDER BY ${order}
          LIMIT $${params.length - 1} OFFSET $${params.length}`, params)).rows;
      return { total, limit, offset, items };
    });
  }

  /** One job with its timeline. The payload is deliberately not returned. */
  async job(id: string) {
    return this.tenantContext.withSystemContext(async c => {
      const job = (await c.query(
        `SELECT j.id, j.kind, j.type, j.status, j.not_before AS "notBefore", j.expires_at AS "expiresAt", j.attempts,
                j.created_at AS "createdAt", j.created_by AS "createdBy", j.delivered_at AS "deliveredAt",
                j.started_at AS "startedAt", j.completed_at AS "completedAt", j.error_message AS "errorMessage",
                j.tenant_id AS "tenantId", t.name AS "tenantName", j.gateway_id AS "gatewayId", g.name AS "gatewayName",
                g.health_state AS "gatewayHealth", cert.domain AS "certificateDomain"
           FROM gateway_jobs j
           JOIN tenants t ON t.id = j.tenant_id
           JOIN gateways g ON g.id = j.gateway_id
           LEFT JOIN certificates cert ON cert.id = j.certificate_id
          WHERE j.id = $1`, [id])).rows[0];
      if (!job) throw new NotFoundException('Job not found');
      job.events = (await c.query(
        `SELECT at, level, message FROM gateway_job_events WHERE job_id = $1 ORDER BY id LIMIT 200`, [id])).rows;
      return job;
    });
  }

  async tenants() {
    return this.tenantContext.withSystemContext(async c =>
      (await c.query(
        `SELECT DISTINCT t.id, t.name FROM tenants t JOIN gateways g ON g.tenant_id = t.id
          WHERE g.agent_kind = 'SUBSTATION' ORDER BY t.name`)).rows);
  }
}
