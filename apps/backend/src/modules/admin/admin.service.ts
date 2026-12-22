import { Injectable, Inject, NotFoundException, BadRequestException } from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../../shared/database/database.module';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { notifySessionsRevoked } from '../../shared/auth/session-revocations';
import { GatewaysRepository } from '../gateways/gateways.repository';
import { GatewaysService } from '../gateways/gateways.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { AuditAction, AuditActorType } from '@clm/shared-types';

const OPERATIONAL_AUDIT_ACTIONS = [
  'GATEWAY_ENROLLED',
  'GATEWAY_OFFLINE',
  'GATEWAY_UPGRADED',
  'GATEWAY_VERSION_PUBLISHED',
  'COMMAND_DISPATCHED',
  'CERT_DEPLOY_FAILED',
  'VENDOR_TOP_UP',
  'VENDOR_ORDER_CREATED',
];

@Injectable()
export class AdminService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly tenantContextService: TenantContextService,
    private readonly gatewaysRepository: GatewaysRepository,
    private readonly gatewaysService: GatewaysService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async getFleetOverview() {
    const dbStart = Date.now();
    await this.pool.query('SELECT 1');
    const dbLatencyMs = Date.now() - dbStart;

    return this.tenantContextService.withSystemContext(async (client) => {
      const [gwRes, cloudRes, certRes, tenantRes] = await Promise.all([
        client.query(`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'ONLINE')::int AS online,
            COUNT(*) FILTER (WHERE status = 'OFFLINE')::int AS offline,
            COUNT(*) FILTER (WHERE status = 'TERMINATED_IN_AWS')::int AS terminated_in_aws,
            COUNT(*) FILTER (WHERE status NOT IN ('ONLINE', 'OFFLINE', 'TERMINATED_IN_AWS'))::int AS degraded
          FROM gateways;
        `),
        client.query(`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE UPPER(provider) = 'AWS')::int AS aws,
            COUNT(*) FILTER (WHERE UPPER(provider) = 'GCP')::int AS gcp,
            COUNT(*) FILTER (WHERE UPPER(provider) = 'AZURE')::int AS azure
          FROM cloud_accounts;
        `),
        client.query(`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS active
          FROM certificates;
        `),
        client.query(`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS active
          FROM tenants
          WHERE id != '00000000-0000-0000-0000-000000000000';
        `),
      ]);

      return {
        gateways: gwRes.rows[0],
        cloudAccounts: cloudRes.rows[0],
        certificates: certRes.rows[0],
        tenants: tenantRes.rows[0],
        infrastructure: {
          database: {
            status: 'UP',
            latencyMs: dbLatencyMs,
            poolTotal: this.pool.totalCount,
            poolIdle: this.pool.idleCount,
            poolWaiting: this.pool.waitingCount,
            rlsEnforced: true,
          },
          timestamp: new Date().toISOString(),
        },
      };
    });
  }

  async listFleetGateways() {
    return this.tenantContextService.withSystemContext(async (client) => {
      const res = await client.query(`
        SELECT
          g.id,
          g.tenant_id,
          t.name AS tenant_name,
          g.name,
          g.hostname,
          g.ip_address,
          g.version,
          g.status,
          g.target_types_supported,
          g.labels,
          g.last_heartbeat_at,
          g.created_at,
          COUNT(c.id)::int AS managed_certs_count
        FROM gateways g
        LEFT JOIN tenants t ON t.id = g.tenant_id
        LEFT JOIN certificates c ON c.gateway_id = g.id AND c.tenant_id = g.tenant_id
        GROUP BY g.id, t.name
        ORDER BY g.last_heartbeat_at DESC NULLS LAST, g.created_at DESC;
      `);

      return res.rows.map((row) => {
        const labels = typeof row.labels === 'string' ? JSON.parse(row.labels) : row.labels || {};
        const provider =
          labels.provider ||
          (labels.awsInstanceId || labels.awsRegion ? 'AWS' : 'ON_PREM_VM');

        return {
          id: row.id,
          tenantId: row.tenant_id,
          tenantName: row.tenant_name || 'Unknown Tenant',
          name: row.name,
          hostname: row.hostname,
          ip: row.ip_address || '0.0.0.0',
          version: row.version || 'unknown',
          status: row.status,
          provider,
          targetTypesSupported: row.target_types_supported || [],
          labels,
          certsCount: row.managed_certs_count ?? 0,
          lastHeartbeat:
            row.last_heartbeat_at instanceof Date
              ? row.last_heartbeat_at.toISOString()
              : row.last_heartbeat_at || row.created_at?.toISOString() || '',
        };
      });
    });
  }

  async listFleetCloudAccounts() {
    // Removed per privacy & gateway-only architecture
    return [];
  }

  async syncGatewayAwsStatus(gatewayId: string) {
    const gateway = await this.gatewaysRepository.findByIdGlobal(gatewayId);
    if (!gateway) {
      throw new NotFoundException(`Gateway ${gatewayId} not found`);
    }
    return this.gatewaysService.syncAwsTerminationStatus(gateway.tenantId, gatewayId);
  }

  async upgradeGateway(
    gatewayId: string,
    targetVersion: string,
    actor: { id?: string; email?: string },
  ) {
    if (!targetVersion || !targetVersion.trim()) {
      throw new BadRequestException('targetVersion is required');
    }
    const gateway = await this.gatewaysRepository.findByIdGlobal(gatewayId);
    if (!gateway) {
      throw new NotFoundException(`Gateway ${gatewayId} not found`);
    }

    const res = await this.gatewaysService.triggerUpgrade(
      gateway.tenantId,
      gatewayId,
      targetVersion.trim(),
    );

    await this.auditLogsService.log(gateway.tenantId, {
      actorType: AuditActorType.USER,
      actorId: actor?.id || 'super-admin',
      actorEmail: actor?.email,
      action: AuditAction.GATEWAY_UPGRADED,
      resourceType: 'GATEWAY',
      resourceId: gatewayId,
      metadata: {
        targetVersion: targetVersion.trim(),
        commandId: res.commandId,
        initiatedBy: 'SUPER_ADMIN_FLEET',
      },
    });

    return res;
  }

  /**
   * Certificate provider health from real use: the tenant integrations that exist and
   * how their orders went in the last 24 hours. Nothing is listed until a tenant connects one.
   */
  async getCaProvidersHealth() {
    return this.tenantContextService.withSystemContext(async (client) => {
      const res = await client.query(`
        WITH integ AS (
          SELECT UPPER(provider) AS provider,
                 COUNT(*)::int AS accounts,
                 COUNT(DISTINCT tenant_id)::int AS tenants,
                 COUNT(*) FILTER (WHERE status IS NOT NULL AND UPPER(status) NOT IN ('ACTIVE', 'CONNECTED'))::int AS accounts_with_errors
            FROM ca_integrations GROUP BY 1
        ), ord AS (
          SELECT UPPER(provider) AS provider,
                 COUNT(*) FILTER (WHERE status = 'ISSUED' AND updated_at > NOW() - INTERVAL '24 hours')::int AS issued_24h,
                 COUNT(*) FILTER (WHERE status = 'FAILED' AND updated_at > NOW() - INTERVAL '24 hours')::int AS failed_24h,
                 COUNT(*) FILTER (WHERE status IN ('PENDING_DCV', 'PENDING_ISSUANCE'))::int AS pending,
                 MAX(updated_at) FILTER (WHERE status = 'ISSUED') AS last_issued_at,
                 (ARRAY_AGG(error_message ORDER BY updated_at DESC) FILTER (WHERE status = 'FAILED'))[1] AS last_error
            FROM issuer_orders GROUP BY 1
        )
        SELECT COALESCE(i.provider, o.provider) AS provider,
               COALESCE(i.accounts, 0) AS accounts, COALESCE(i.tenants, 0) AS tenants,
               COALESCE(i.accounts_with_errors, 0) AS accounts_with_errors,
               COALESCE(o.issued_24h, 0) AS issued_24h, COALESCE(o.failed_24h, 0) AS failed_24h,
               COALESCE(o.pending, 0) AS pending, o.last_issued_at, o.last_error
          FROM integ i FULL OUTER JOIN ord o ON o.provider = i.provider
         ORDER BY 1;
      `);
      return res.rows.map((r) => {
        const issued = Number(r.issued_24h), failed = Number(r.failed_24h);
        const status =
          failed > 0 && issued === 0 ? 'FAILING' : failed > 0 || Number(r.accounts_with_errors) > 0 ? 'DEGRADED' : issued > 0 ? 'OPERATIONAL' : 'NO_RECENT_ORDERS';
        return {
          id: String(r.provider).toLowerCase(),
          provider: r.provider,
          status,
          connectedTenantAccounts: Number(r.accounts),
          tenants: Number(r.tenants),
          accountsWithErrors: Number(r.accounts_with_errors),
          issued24h: issued,
          failed24h: failed,
          pendingOrders: Number(r.pending),
          lastIssuedAt: r.last_issued_at ? new Date(r.last_issued_at).toISOString() : null,
          lastError: r.last_error || null,
        };
      });
    });
  }

  async listOperationalAuditLogs(limit = 100, actionFilter?: string) {
    return this.tenantContextService.withSystemContext(async (client) => {
      const actions = actionFilter ? [actionFilter] : OPERATIONAL_AUDIT_ACTIONS;
      const res = await client.query(
        `SELECT
           a.id,
           a.tenant_id,
           t.name AS tenant_name,
           a.actor_type,
           a.actor_id,
           a.actor_email,
           a.action,
           a.resource_type,
           a.resource_id,
           a.metadata,
           a.created_at
         FROM audit_logs a
         LEFT JOIN tenants t ON t.id = a.tenant_id
         WHERE a.action = ANY($1::text[])
         ORDER BY a.created_at DESC
         LIMIT $2;`,
        [actions, limit],
      );

      return res.rows.map((row) => ({
        id: row.id,
        tenantId: row.tenant_id,
        tenantName: row.tenant_name || 'Platform',
        actor: row.actor_email || row.actor_id || row.actor_type || 'system',
        action: row.action,
        target: `${row.resource_type}:${row.resource_id}`,
        metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata || {},
        status: row.action.includes('FAILED') ? 'FAILED' : 'SUCCESS',
        timestamp:
          row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
      }));
    });
  }

  // =========================================================================
  // SaaS Controller Endpoints (Organizations, Billing, Regulatory Audit)
  // =========================================================================

  async listSaasTenants() {
    return this.tenantContextService.withSystemContext(async (client) => {
      const res = await client.query(`
        SELECT
          t.id,
          t.name,
          t.slug,
          t.tier,
          t.status,
          t.max_certificates,
          t.max_gateways,
          t.aws_customer_identifier,
          t.created_at,
          COALESCE(p.price_monthly, 0)::int AS plan_price_monthly,
          COALESCE(c.active_certs, 0)::int AS active_certs,
          COALESCE(g.total_gateways, 0)::int AS active_gateways,
          COALESCE(g.online_gateways, 0)::int AS online_gateways,
          COALESCE(o.paid_orders, 0)::int AS paid_ca_orders,
          COALESCE(m.dedicated, 0)::int AS dedicated_main_gateways,
          COALESCE(m.on_prem, 0)::int AS on_prem_main_gateways
        FROM tenants t
        LEFT JOIN plans p ON p.tier = t.tier
        LEFT JOIN (
          SELECT tenant_id, COUNT(*) FILTER (WHERE status = 'ACTIVE') AS active_certs
          FROM certificates GROUP BY tenant_id
        ) c ON c.tenant_id = t.id
        LEFT JOIN (
          SELECT tenant_id,
            COUNT(*) AS total_gateways,
            COUNT(*) FILTER (WHERE status = 'ONLINE') AS online_gateways
          FROM gateways GROUP BY tenant_id
        ) g ON g.tenant_id = t.id
        LEFT JOIN (
          SELECT tenant_id, COUNT(*) AS paid_orders
          FROM ca_integrations GROUP BY tenant_id
        ) o ON o.tenant_id = t.id
        LEFT JOIN (
          SELECT tenant_id,
            COUNT(*) FILTER (WHERE hosting = 'DEDICATED') AS dedicated,
            COUNT(*) FILTER (WHERE hosting = 'ON_PREM') AS on_prem
          FROM main_gateways WHERE status NOT IN ('REQUESTED', 'REJECTED', 'DECOMMISSIONED') GROUP BY tenant_id
        ) m ON m.tenant_id = t.id
        WHERE t.id != '00000000-0000-0000-0000-000000000000'
        ORDER BY t.created_at DESC;
      `);

      return res.rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        tier: r.tier,
        status: r.status,
        maxCertificates: Number(r.max_certificates ?? 50),
        maxGateways: Number(r.max_gateways ?? 2),
        activeCerts: Number(r.active_certs ?? 0),
        activeGateways: Number(r.active_gateways ?? 0),
        onlineGateways: Number(r.online_gateways ?? 0),
        paidCaOrders: Number(r.paid_ca_orders ?? 0),
        dedicatedMainGateways: Number(r.dedicated_main_gateways ?? 0),
        onPremMainGateways: Number(r.on_prem_main_gateways ?? 0),
        priceMonthly: Number(r.plan_price_monthly ?? 0),
        mrr: `$${Number(r.plan_price_monthly ?? 0).toLocaleString('en-US')}/mo`,
        billingChannel: r.aws_customer_identifier ? 'AWS_MARKETPLACE' : 'DIRECT',
        joinedAt:
          r.created_at instanceof Date
            ? r.created_at.toISOString().split('T')[0]
            : String(r.created_at || '').split('T')[0],
      }));
    });
  }

  async updateTenantTier(
    tenantId: string,
    payload: { tier: string; maxCertificates?: number; maxGateways?: number },
  ) {
    if (!payload.tier) {
      throw new BadRequestException('tier is required');
    }

    return this.tenantContextService.withSystemContext(async (client) => {
      let maxCerts = payload.maxCertificates;
      let maxGws = payload.maxGateways;

      if (maxCerts === undefined || maxGws === undefined) {
        const planRes = await client.query(
          'SELECT max_certificates, max_gateways FROM plans WHERE tier = $1;',
          [payload.tier],
        );
        if (planRes.rows.length > 0) {
          maxCerts = maxCerts ?? Number(planRes.rows[0].max_certificates);
          maxGws = maxGws ?? Number(planRes.rows[0].max_gateways);
        }
      }

      const res = await client.query(
        `UPDATE tenants
         SET tier = $1,
             max_certificates = COALESCE($2, max_certificates),
             max_gateways = COALESCE($3, max_gateways),
             updated_at = NOW()
         WHERE id = $4
         RETURNING *;`,
        [payload.tier, maxCerts ?? null, maxGws ?? null, tenantId],
      );

      if (res.rows.length === 0) {
        throw new NotFoundException(`Tenant ${tenantId} not found`);
      }

      const r = res.rows[0];
      return {
        id: r.id,
        name: r.name,
        slug: r.slug,
        tier: r.tier,
        status: r.status,
        maxCertificates: Number(r.max_certificates),
        maxGateways: Number(r.max_gateways),
      };
    });
  }

  async updateTenantStatus(tenantId: string, status: string) {
    if (!status || !['ACTIVE', 'SUSPENDED', 'DEACTIVATED'].includes(status)) {
      throw new BadRequestException('Invalid tenant status. Allowed values: ACTIVE, SUSPENDED, DEACTIVATED');
    }

    const updated = await this.tenantContextService.withSystemContext(async (client) => {
      const res = await client.query(
        `UPDATE tenants
         SET status = $1,
             updated_at = NOW()
         WHERE id = $2
         RETURNING *;`,
        [status, tenantId],
      );
      if (res.rows.length === 0) {
        throw new NotFoundException(`Tenant ${tenantId} not found`);
      }
      const r = res.rows[0];
      if (['SUSPENDED', 'DEACTIVATED', 'DECOMMISSIONED', 'REJECTED'].includes(String(status))) {
        await client.query(
          `UPDATE auth_sessions SET revoked_at = NOW(), revoke_reason = 'TENANT_' || $2 WHERE tenant_id = $1 AND revoked_at IS NULL`,
          [tenantId, String(status)],
        );
      }
      return {
        id: r.id,
        name: r.name,
        slug: r.slug,
        tier: r.tier,
        status: r.status,
        maxCertificates: Number(r.max_certificates),
        maxGateways: Number(r.max_gateways),
      };
    });
    if (['SUSPENDED', 'DEACTIVATED'].includes(status)) notifySessionsRevoked({ tenantId });
    return updated;
  }

  async getBillingOverview() {
    return this.tenantContextService.withSystemContext(async (client) => {
      const [tenants, invoicesRes] = await Promise.all([
        this.listSaasTenants(),
        client.query(`
          SELECT
            bi.*,
            t.name AS tenant_name,
            t.tier AS tenant_tier
          FROM billing_invoices bi
          LEFT JOIN tenants t ON t.id = bi.tenant_id
          ORDER BY bi.created_at DESC
          LIMIT 50;
        `),
      ]);

      const activeTenants = tenants.filter((t) => t.status === 'ACTIVE');
      const totalActiveCerts = activeTenants.reduce((sum, t) => sum + t.activeCerts, 0);
      const totalOnlineGateways = activeTenants.reduce((sum, t) => sum + t.onlineGateways, 0);
      const totalPaidCaOrders = activeTenants.reduce((sum, t) => sum + t.paidCaOrders, 0);
      const platformMrr = activeTenants.reduce((sum, t) => sum + t.priceMonthly, 0);

      let totalOverageCents = 0;
      const tenantUsage = activeTenants.map((t) => {
        const certOverage = Math.max(0, t.activeCerts - t.maxCertificates);
        const overageCents = certOverage * 500; // $5 per overage cert
        totalOverageCents += overageCents;
        return {
          ...t,
          certOverage,
          overageCents,
        };
      });

      return {
        summary: {
          activeSubscriptions: activeTenants.length,
          totalActiveCerts,
          totalOnlineGateways,
          totalPaidCaOrders,
          platformMrr,
          totalOverageCents,
        },
        tenantUsage,
        invoices: invoicesRes.rows.map((inv) => ({
          id: inv.id,
          tenantId: inv.tenant_id,
          tenantName: inv.tenant_name || 'Unknown Tenant',
          tenantTier: inv.tenant_tier || 'COMMUNITY',
          periodStart:
            inv.period_start instanceof Date ? inv.period_start.toISOString() : inv.period_start,
          periodEnd: inv.period_end instanceof Date ? inv.period_end.toISOString() : inv.period_end,
          activeCerts: Number(inv.active_certs),
          onlineGateways: Number(inv.online_gateways),
          paidCaOrders: Number(inv.paid_ca_orders),
          amountCents: Number(inv.amount_cents),
          status: inv.status,
          awsMeteringRecordId: inv.aws_metering_record_id,
          createdAt: inv.created_at instanceof Date ? inv.created_at.toISOString() : inv.created_at,
        })),
      };
    });
  }

  async generateBillingInvoices() {
    const overview = await this.getBillingOverview();
    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).toISOString();

    return this.tenantContextService.withSystemContext(async (client) => {
      const created: any[] = [];
      // AWS Marketplace tenants are billed by AWS from hourly metering; only direct tenants get invoices.
      for (const t of overview.tenantUsage.filter((x: any) => x.billingChannel !== 'AWS_MARKETPLACE')) {
        const amountCents = t.priceMonthly * 100 + t.overageCents;
        const res = await client.query(
          `INSERT INTO billing_invoices (
            tenant_id, period_start, period_end, active_certs, online_gateways, paid_ca_orders, amount_cents, status, aws_metering_record_id
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          RETURNING *;`,
          [
            t.id,
            periodStart,
            periodEnd,
            t.activeCerts,
            t.onlineGateways,
            t.paidCaOrders,
            amountCents,
            'PENDING',
            null,
          ],
        );
        created.push(res.rows[0]);
      }
      return { generatedCount: created.length };
    });
  }

  async listRegulatoryAuditLogs(limit = 150) {
    const regulatoryActions = [
      'CERT_ISSUED',
      'CERT_REVOKED',
      'CERT_RENEWED',
      'USER_ROLE_CHANGED',
      'TENANT_CREATED',
      'USER_INVITED',
      'GATEWAY_VERSION_PUBLISHED',
    ];
    return this.tenantContextService.withSystemContext(async (client) => {
      const res = await client.query(
        `SELECT
           a.id,
           a.tenant_id,
           t.name AS tenant_name,
           a.actor_type,
           a.actor_id,
           a.actor_email,
           a.action,
           a.resource_type,
           a.resource_id,
           a.metadata,
           a.created_at
         FROM audit_logs a
         LEFT JOIN tenants t ON t.id = a.tenant_id
         WHERE a.action = ANY($1::text[])
         ORDER BY a.created_at DESC
         LIMIT $2;`,
        [regulatoryActions, limit],
      );

      return res.rows.map((row) => ({
        id: row.id,
        tenantId: row.tenant_id,
        tenantName: row.tenant_name || 'Platform',
        actor: row.actor_email || row.actor_id || row.actor_type || 'system',
        action: row.action,
        resourceType: row.resource_type,
        resourceId: row.resource_id,
        metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata || {},
        timestamp:
          row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
      }));
    });
  }
}
