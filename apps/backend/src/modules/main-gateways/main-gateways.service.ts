import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import type { PoolClient } from 'pg';
import { AuditAction, AuditActorType } from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { mainGatewayQuota, mainGatewaySubstationCap } from '../../shared/tenancy/quota';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { GatewaysService } from '../gateways/gateways.service';
import { GatewaysRepository } from '../gateways/gateways.repository';

/**
 * Main gateways (hubs) a tenant owns, beside the shared one.
 *
 *   DEDICATED  we host it in a region from our list. Tenant requests -> staff approve
 *              (PROVISIONING) -> staff activate with its URL (ACTIVE).
 *   ON_PREM    the customer runs it. Within the plan it is AWAITING_SETUP at once and the
 *              tenant gets a one-time setup command; the hub registers itself -> ACTIVE.
 *
 * Beyond the plan's included count a gateway is an add-on: it waits in REQUESTED until
 * staff approve it, and approval raises the tenant's limit by one.
 * Region is required and fixed (database trigger). Each substation has one main gateway.
 */

const SETUP_TOKEN_TTL_MS = 24 * 3600 * 1000;
const HUB_DOWN_AFTER_SEC = 120;

export type Hosting = 'DEDICATED' | 'ON_PREM';
interface Actor {
  id?: string;
  email?: string;
}

const sha256 = (v: string) => crypto.createHash('sha256').update(v, 'utf8').digest('hex');

function hubState(last: Date | null): 'UP' | 'DOWN' | 'NOT_REPORTING' {
  if (!last) return 'NOT_REPORTING';
  return Date.now() - new Date(last).getTime() < HUB_DOWN_AFTER_SEC * 1000 ? 'UP' : 'DOWN';
}

function httpsUrl(v: string | undefined, what: string): string {
  const s = (v || '').trim().replace(/\/+$/, '');
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new BadRequestException(`${what} must be a full https:// address`);
  }
  if (u.protocol !== 'https:' || s.length > 500) throw new BadRequestException(`${what} must be a full https:// address`);
  return s;
}

@Injectable()
export class MainGatewaysService {
  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly auditLogs: AuditLogsService,
    private readonly gateways: GatewaysService,
    private readonly gatewaysRepository: GatewaysRepository,
  ) {}

  private map(r: any) {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      name: r.name,
      hosting: r.hosting as Hosting,
      region: r.region,
      regionName: r.region_name ?? null,
      status: r.status,
      isAddon: r.is_addon,
      publicUrl: r.public_url ?? null,
      hubVersion: r.hub_version ?? null,
      requestedBy: r.requested_by ?? null,
      decidedBy: r.decided_by ?? null,
      decidedAt: r.decided_at ?? null,
      decisionNote: r.decision_note ?? null,
      activatedAt: r.activated_at ?? null,
      decommissionedAt: r.decommissioned_at ?? null,
      setupTokenExpiresAt: r.setup_token_expires_at ?? null,
      substations: r.substations ?? 0,
      hub: { state: hubState(r.hub_last ?? null), lastHeartbeatAt: r.hub_last ?? null },
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  private readonly selectSql = `
    SELECT mg.*, reg.name AS region_name,
           (SELECT COUNT(*)::int FROM gateways g WHERE g.main_gateway_id = mg.id) AS substations,
           (SELECT MAX(h.last_heartbeat_at) FROM hub_instances h WHERE h.main_gateway_id = mg.id) AS hub_last
      FROM main_gateways mg
      LEFT JOIN main_gateway_regions reg ON reg.code = mg.region AND mg.hosting = 'DEDICATED'`;

  private async audit(tenantId: string, action: AuditAction, id: string, actor: Actor | null, metadata: Record<string, any>) {
    await this.auditLogs.log(tenantId, {
      actorType: actor ? AuditActorType.USER : AuditActorType.SYSTEM,
      actorId: actor?.id || 'system',
      actorEmail: actor?.email,
      action,
      resourceType: 'MAIN_GATEWAY',
      resourceId: id,
      metadata,
    });
  }

  async regions() {
    return this.tenantContext.withSystemContext(async c =>
      (await c.query(`SELECT code, name FROM main_gateway_regions WHERE active ORDER BY sort_order, code`)).rows,
    );
  }

  /** Tenant view: plan allowance, the shared hub, owned gateways and the region list. */
  async list(tenantId: string) {
    const regions = await this.regions();
    return this.tenantContext.withTenantContext(tenantId, async c => {
      const quota = await mainGatewayQuota(c, tenantId);
      const rows = (
        await c.query(
          `${this.selectSql}
            WHERE mg.status NOT IN ('REJECTED', 'DECOMMISSIONED')
               OR mg.updated_at > NOW() - INTERVAL '30 days'
            ORDER BY CASE mg.status WHEN 'ACTIVE' THEN 0 WHEN 'AWAITING_SETUP' THEN 1 WHEN 'PROVISIONING' THEN 2
                                    WHEN 'REQUESTED' THEN 3 ELSE 4 END, mg.created_at`,
        )
      ).rows;
      const shared = (
        await c.query(
          `SELECT (SELECT MAX(last_heartbeat_at) FROM hub_instances WHERE main_gateway_id IS NULL) AS hub_last,
                  (SELECT COUNT(*)::int FROM gateways WHERE main_gateway_id IS NULL AND agent_kind = 'SUBSTATION') AS substations`,
        )
      ).rows[0];
      return {
        plan: { tier: quota.tier, included: quota.max, used: quota.used, canAddWithinPlan: quota.used < quota.max },
        substationCap: mainGatewaySubstationCap(),
        shared: { name: 'Shared main gateway', substations: shared.substations, hub: { state: hubState(shared.hub_last), lastHeartbeatAt: shared.hub_last } },
        mainGateways: rows.map(r => this.map(r)),
        regions,
      };
    });
  }

  async create(tenantId: string, dto: { name: string; hosting: Hosting; region: string }, actor: Actor) {
    const name = (dto.name || '').trim();
    if (name.length < 2 || name.length > 120) throw new BadRequestException('Name must be 2 to 120 characters');
    let region = (dto.region || '').trim();
    if (dto.hosting === 'DEDICATED') {
      const known = (await this.regions()).map((r: any) => r.code);
      if (!known.includes(region)) throw new BadRequestException(`Pick a region from the list (${known.join(', ')})`);
    } else if (dto.hosting === 'ON_PREM') {
      if (region.length < 2 || region.length > 120) throw new BadRequestException('Location is required (2 to 120 characters), for example "Chennai DC"');
    } else {
      throw new BadRequestException('hosting must be DEDICATED or ON_PREM');
    }
    region = region.replace(/\s+/g, ' ');

    const result = await this.tenantContext.withTenantContext(tenantId, async c => {
      const q = await mainGatewayQuota(c, tenantId);
      if (q.status === 'SUSPENDED') throw new ForbiddenException('This workspace is suspended.');
      const isAddon = q.used >= q.max;
      // Dedicated gateways are always set up by us; an on-prem one inside the plan starts at once.
      const status = dto.hosting === 'ON_PREM' && !isAddon ? 'AWAITING_SETUP' : 'REQUESTED';
      let row: any;
      try {
        row = (
          await c.query(
            `INSERT INTO main_gateways (tenant_id, name, hosting, region, status, is_addon, requested_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
            [tenantId, name, dto.hosting, region, status, isAddon, actor.email || actor.id || null],
          )
        ).rows[0];
      } catch (e: any) {
        if (e?.code === '23505') {
          throw new ConflictException(
            String(e.constraint || '').includes('region')
              ? `You already have a main gateway in "${region}". Each region (or location) can have one.`
              : `A main gateway named "${name}" already exists.`,
          );
        }
        throw e;
      }
      const setup = status === 'AWAITING_SETUP' ? await this.newSetupToken(c, row.id) : null;
      return { row, setup, quota: q, isAddon };
    });

    await this.audit(tenantId, AuditAction.MAIN_GATEWAY_REQUESTED, result.row.id, actor, {
      name, hosting: dto.hosting, region, status: result.row.status, isAddon: result.isAddon,
      plan: { tier: result.quota.tier, included: result.quota.max, usedBefore: result.quota.used },
    });
    return { mainGateway: this.map(result.row), setup: result.setup };
  }

  /** New one-time setup token for an on-prem gateway (replaces any earlier one). */
  async issueSetup(tenantId: string, id: string, actor: Actor) {
    const setup = await this.tenantContext.withTenantContext(tenantId, async c => {
      const r = (await c.query(`SELECT * FROM main_gateways WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!r) throw new NotFoundException('Main gateway not found');
      if (r.hosting !== 'ON_PREM') throw new BadRequestException('Only on-premises main gateways are set up by you; we set up dedicated ones.');
      if (!['AWAITING_SETUP', 'ACTIVE'].includes(r.status)) {
        throw new BadRequestException(r.status === 'REQUESTED' ? 'This main gateway is waiting for approval.' : `This main gateway is ${r.status.toLowerCase()}.`);
      }
      return this.newSetupToken(c, id);
    });
    await this.audit(tenantId, AuditAction.MAIN_GATEWAY_SETUP_TOKEN_ISSUED, id, actor, { expiresAt: setup.expiresAt });
    return setup;
  }

  private async newSetupToken(c: PoolClient, id: string) {
    const raw = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SETUP_TOKEN_TTL_MS);
    await c.query(
      `UPDATE main_gateways SET setup_token_hash = $2, setup_token_expires_at = $3, updated_at = NOW() WHERE id = $1`,
      [id, sha256(raw), expiresAt],
    );
    const token = `clm_hub_${Buffer.from(`${id}:${raw}`).toString('base64url')}`;
    return { token, expiresAt: expiresAt.toISOString(), installCommand: this.hubInstallCommand(id, token) };
  }

  private hubInstallCommand(id: string, token: string): string {
    const api = (process.env.API_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
    const image = process.env.HUB_IMAGE || 'certflow/hub:latest';
    return [
      'docker run -d --name certflow-hub --restart unless-stopped -p 8443:8443 \\',
      `  -e CERTFLOW_API_URL=${api} \\`,
      `  -e HUB_MAIN_GATEWAY_ID=${id} \\`,
      `  -e HUB_SETUP_TOKEN=${token} \\`,
      '  -e HUB_PUBLIC_URL=https://<this-host>:8443 \\',
      `  ${image}`,
    ].join('\n');
  }

  /**
   * Called by an on-prem hub on first start (no user session): trades the one-time setup
   * token for ACTIVE and records the address substations will use.
   */
  async register(dto: { setupToken: string; publicUrl: string; version?: string }) {
    const m = /^clm_hub_([A-Za-z0-9_-]+)$/.exec((dto.setupToken || '').trim());
    const decoded = m?.[1] ? Buffer.from(m[1], "base64url").toString("utf8") : "";
    const [id, raw] = decoded.split(':');
    if (!id || !raw || !/^[0-9a-f-]{36}$/i.test(id)) throw new UnauthorizedException('Invalid setup token');
    const publicUrl = httpsUrl(dto.publicUrl, 'publicUrl');
    const version = (dto.version || 'unknown').slice(0, 32);

    const row = await this.tenantContext.withSystemContext(async c => {
      const r = (
        await c.query(
          `UPDATE main_gateways
              SET status = 'ACTIVE', public_url = $3, hub_version = $4,
                  activated_at = COALESCE(activated_at, NOW()),
                  setup_token_hash = NULL, setup_token_expires_at = NULL, updated_at = NOW()
            WHERE id = $1 AND setup_token_hash = $2 AND setup_token_expires_at > NOW()
              AND hosting = 'ON_PREM' AND status IN ('AWAITING_SETUP', 'ACTIVE')
          RETURNING *`,
          [id, sha256(raw), publicUrl, version],
        )
      ).rows[0];
      if (!r) throw new UnauthorizedException('Setup token is invalid, expired or already used');
      return r;
    });
    await this.audit(row.tenant_id, AuditAction.MAIN_GATEWAY_ACTIVATED, row.id, null, { publicUrl, version, via: 'setup-token' });
    return { mainGatewayId: row.id, name: row.name, region: row.region, status: row.status };
  }

  /** Cancel a request or retire a gateway. Its substations must be moved first. */
  async decommission(tenantId: string, id: string, actor: Actor) {
    const row = await this.tenantContext.withTenantContext(tenantId, async c => {
      const r = (await c.query(`${this.selectSql} WHERE mg.id = $1`, [id])).rows[0];
      if (!r) throw new NotFoundException('Main gateway not found');
      if (['REJECTED', 'DECOMMISSIONED'].includes(r.status)) throw new BadRequestException(`Already ${r.status.toLowerCase()}`);
      if (r.substations > 0) {
        throw new ConflictException(`Move its ${r.substations} substation(s) to another main gateway first.`);
      }
      return (
        await c.query(
          `UPDATE main_gateways SET status = 'DECOMMISSIONED', decommissioned_at = NOW(),
                  setup_token_hash = NULL, setup_token_expires_at = NULL, updated_at = NOW()
            WHERE id = $1 RETURNING *`,
          [id],
        )
      ).rows[0];
    });
    await this.audit(tenantId, AuditAction.MAIN_GATEWAY_DECOMMISSIONED, id, actor, { name: row.name, region: row.region });
    return this.map(row);
  }

  /**
   * Move a substation to another main gateway (null = shared). Its old client certificate
   * stops working; the returned command re-registers it with the new main gateway.
   */
  async moveSubstation(tenantId: string, substationId: string, target: string | null, actor: Actor) {
    const current = await this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT id, name, main_gateway_id FROM gateways WHERE id = $1`, [substationId])).rows[0],
    );
    if (!current) throw new NotFoundException('Substation not found');
    if ((current.main_gateway_id ?? null) === (target ?? null)) {
      throw new BadRequestException('The substation already uses that main gateway');
    }
    const hub = target ? await this.gatewaysRepository.resolveMainGateway(tenantId, target, substationId) : null;

    await this.tenantContext.withTenantContext(tenantId, async c => {
      await c.query(
        `UPDATE gateways SET main_gateway_id = $2, client_cert_fingerprint = NULL, client_cert_serial = NULL,
                client_cert_expires_at = NULL, credential_hash = NULL, status = 'OFFLINE', health_state = 'UNKNOWN',
                updated_at = NOW()
          WHERE id = $1`,
        [substationId, target],
      );
      // Tokens issued for the old main gateway must not enroll it there again.
      await c.query(`UPDATE gateway_enrollment_tokens SET used_at = NOW() WHERE gateway_id = $1 AND used_at IS NULL`, [substationId]);
    });
    const enrollment = await this.gateways.issueEnrollmentToken(tenantId, substationId, hub);
    await this.audit(tenantId, AuditAction.SUBSTATION_MOVED, substationId, actor, {
      substation: current.name, from: current.main_gateway_id ?? 'shared', to: target ?? 'shared',
    });
    return { substationId, mainGatewayId: target, enrollment };
  }

  // ---------------------------------------------------------------- staff (SaaS Controller)

  async adminList(status?: string) {
    return this.tenantContext.withSystemContext(async c => {
      const rows = (
        await c.query(
          `SELECT x.*, t.name AS tenant_name, t.tier,
                  COALESCE(t.max_main_gateways, p.max_main_gateways, 0) AS included
             FROM (${this.selectSql}) x
             JOIN tenants t ON t.id = x.tenant_id
             LEFT JOIN plans p ON p.tier = t.tier
            WHERE ($1::text IS NULL OR x.status = $1) AND t.status <> 'DECOMMISSIONED'
            ORDER BY CASE x.status WHEN 'REQUESTED' THEN 0 WHEN 'PROVISIONING' THEN 1 WHEN 'AWAITING_SETUP' THEN 2
                                   WHEN 'ACTIVE' THEN 3 ELSE 4 END, x.created_at DESC
            LIMIT 500`,
          [status || null],
        )
      ).rows;
      const counts = (
        await c.query(
          `SELECT m.status, COUNT(*)::int AS n FROM main_gateways m JOIN tenants t ON t.id = m.tenant_id
            WHERE t.status <> 'DECOMMISSIONED' GROUP BY m.status`,
        )
      ).rows.reduce((a: any, r: any) => ({ ...a, [r.status]: r.n }), {});
      return {
        counts,
        mainGateways: rows.map(r => ({ ...this.map(r), tenantName: r.tenant_name, tier: r.tier, included: Number(r.included) })),
      };
    });
  }

  private async adminUpdate(id: string, fn: (c: PoolClient, r: any) => Promise<any>) {
    return this.tenantContext.withSystemContext(async c => {
      const r = (await c.query(`SELECT * FROM main_gateways WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!r) throw new NotFoundException('Main gateway not found');
      return fn(c, r);
    });
  }

  /** Approve a request: dedicated -> PROVISIONING, on-prem -> AWAITING_SETUP. Add-ons raise the limit. */
  async approve(id: string, note: string | undefined, staff: Actor) {
    const row = await this.adminUpdate(id, async (c, r) => {
      if (r.status !== 'REQUESTED') throw new BadRequestException(`Only requested main gateways can be approved (this one is ${r.status})`);
      if (r.is_addon) {
        await c.query(
          `UPDATE tenants
              SET max_main_gateways = COALESCE(max_main_gateways, (SELECT p.max_main_gateways FROM plans p WHERE p.tier = tenants.tier), 0) + 1
            WHERE id = $1`,
          [r.tenant_id],
        );
      }
      return (
        await c.query(
          `UPDATE main_gateways SET status = $2, decided_by = $3, decided_at = NOW(), decision_note = $4, updated_at = NOW()
            WHERE id = $1 RETURNING *`,
          [id, r.hosting === 'DEDICATED' ? 'PROVISIONING' : 'AWAITING_SETUP', staff.email || staff.id || 'staff', note || null],
        )
      ).rows[0];
    });
    await this.audit(row.tenant_id, AuditAction.MAIN_GATEWAY_APPROVED, id, staff, { status: row.status, isAddon: row.is_addon, note });
    return this.map(row);
  }

  async reject(id: string, note: string, staff: Actor) {
    if (!note?.trim()) throw new BadRequestException('Give the customer a reason');
    const row = await this.adminUpdate(id, async (c, r) => {
      if (r.status !== 'REQUESTED') throw new BadRequestException(`Only requested main gateways can be rejected (this one is ${r.status})`);
      return (
        await c.query(
          `UPDATE main_gateways SET status = 'REJECTED', decided_by = $2, decided_at = NOW(), decision_note = $3, updated_at = NOW()
            WHERE id = $1 RETURNING *`,
          [id, staff.email || staff.id || 'staff', note.trim()],
        )
      ).rows[0];
    });
    await this.audit(row.tenant_id, AuditAction.MAIN_GATEWAY_REJECTED, id, staff, { note });
    return this.map(row);
  }

  /** A dedicated hub is running: record where substations reach it and mark it ACTIVE. */
  async activate(id: string, publicUrl: string, staff: Actor) {
    const url = httpsUrl(publicUrl, 'Public URL');
    const row = await this.adminUpdate(id, async (c, r) => {
      if (r.hosting !== 'DEDICATED') throw new BadRequestException('On-premises main gateways activate themselves with their setup token');
      if (!['PROVISIONING', 'ACTIVE'].includes(r.status)) throw new BadRequestException(`Approve the request first (status is ${r.status})`);
      return (
        await c.query(
          `UPDATE main_gateways SET status = 'ACTIVE', public_url = $2, activated_at = COALESCE(activated_at, NOW()), updated_at = NOW()
            WHERE id = $1 RETURNING *`,
          [id, url],
        )
      ).rows[0];
    });
    await this.audit(row.tenant_id, AuditAction.MAIN_GATEWAY_ACTIVATED, id, staff, { publicUrl: url, via: 'staff' });
    return this.map(row);
  }
}
