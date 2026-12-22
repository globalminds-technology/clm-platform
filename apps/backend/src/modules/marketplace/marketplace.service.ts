import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import * as crypto from 'crypto';
import {
  AuditActorType,
  AuditAction,
  TenantStatus,
  type BillingChangeRequest,
  type CompleteMarketplaceOnboardingRequest,
  type MarketplaceDimension,
  type MarketplaceEntitlement,
  type MarketplaceOnboardingInfo,
  type MarketplaceOverview,
  type MarketplacePricingModel,
  type MarketplaceSubscription,
  type MeteringRecord,
  type TenantBillingView,
} from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { JobsService } from '../../shared/jobs/jobs.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { TenantsService } from '../tenants/tenants.service';
import { AwsMarketplaceClient, type MeterLine } from './aws-marketplace.client';

type Actor = { id?: string; email?: string };
export const QUEUE_MARKETPLACE_METERING = 'marketplace-metering';
const ONBOARDING_TTL_MS = 24 * 3600_000;
/** AWS accepts usage records up to 6 hours old. */
const METER_WINDOW_MS = 6 * 3600_000;
const TIER_RANK = ['COMMUNITY', 'AWS_MARKETPLACE_PAYGO', 'PROFESSIONAL', 'ENTERPRISE'];

const iso = (d: any) => (d ? new Date(d).toISOString() : null);
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

/**
 * AWS Marketplace SaaS: buyers subscribe (public listing or private offer) and land on our
 * fulfillment URL; onboarding creates the tenant; entitlements set the plan; usage is metered
 * hourly with BatchMeterUsage; SNS / EventBridge events keep the subscription in step.
 */
@Injectable()
export class MarketplaceService implements OnModuleInit {
  private readonly logger = new Logger(MarketplaceService.name);

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly jobs: JobsService,
    private readonly auditLogs: AuditLogsService,
    private readonly tenants: TenantsService,
    private readonly aws: AwsMarketplaceClient,
  ) {}

  onModuleInit() {
    this.jobs.register({
      name: QUEUE_MARKETPLACE_METERING,
      cron: '7 * * * *',
      retryLimit: 2,
      retryDelaySeconds: 600,
      expireInSeconds: 1800,
      handler: async () => {
        await this.recordHourlyUsage();
        await this.sendPendingUsage();
      },
    });
  }

  // ------------------------------------------------------------------ fulfillment + onboarding
  /** Fulfillment URL handler. Returns where to send the buyer's browser. */
  async register(token: string): Promise<string> {
    if (!token) throw new BadRequestException('Missing x-amzn-marketplace-token');
    const portal = (process.env.PORTAL_URL || 'http://localhost:3000').replace(/\/$/, '');
    const c = await this.aws.resolveCustomer(token);
    const sub = await this.tenantContext.withSystemContext(async db => {
      const existing = (
        await db.query(
          `SELECT * FROM marketplace_subscriptions
            WHERE ($1::text IS NOT NULL AND license_arn = $1) OR ($1::text IS NULL AND product_code = $2 AND customer_identifier = $3)
            LIMIT 1`,
          [c.licenseArn, c.productCode, c.customerIdentifier],
        )
      ).rows[0];
      if (existing) {
        await db.query(
          `UPDATE marketplace_subscriptions SET customer_aws_account_id = COALESCE($2, customer_aws_account_id), customer_identifier = COALESCE($3, customer_identifier),
                  status = CASE WHEN status IN ('CANCELLED', 'FAILED', 'EXPIRED') THEN (CASE WHEN tenant_id IS NULL THEN 'PENDING_ONBOARDING' ELSE 'ACTIVE' END) ELSE status END,
                  updated_at = NOW() WHERE id = $1`,
          [existing.id, c.customerAwsAccountId, c.customerIdentifier],
        );
        return { ...existing, status: existing.tenant_id ? 'ACTIVE' : existing.status };
      }
      return (
        await db.query(
          `INSERT INTO marketplace_subscriptions (customer_aws_account_id, customer_identifier, product_code, license_arn) VALUES ($1, $2, $3, $4) RETURNING *`,
          [c.customerAwsAccountId, c.customerIdentifier, c.productCode, c.licenseArn],
        )
      ).rows[0];
    });
    await this.syncEntitlements(sub.id).catch(e => this.logger.warn(`Entitlements for ${sub.id}: ${e.message}`));
    if (sub.tenant_id) {
      // Already onboarded (e.g. a renewal or a new private offer): just sign in.
      return `${portal}/?marketplace=linked`;
    }
    const raw = crypto.randomBytes(32).toString('base64url');
    await this.tenantContext.withSystemContext(db =>
      db.query(`UPDATE marketplace_subscriptions SET onboarding_token_hash = $2, onboarding_expires_at = $3 WHERE id = $1`, [
        sub.id,
        sha256(raw),
        new Date(Date.now() + ONBOARDING_TTL_MS),
      ]),
    );
    return `${portal}/marketplace/onboard?token=${raw}`;
  }

  private async byToken(token: string) {
    if (!token || token.length < 20) throw new NotFoundException('This sign-up link is not valid');
    const s = await this.tenantContext.withSystemContext(async db =>
      (await db.query(`SELECT * FROM marketplace_subscriptions WHERE onboarding_token_hash = $1`, [sha256(token)])).rows[0],
    );
    if (!s) throw new NotFoundException('This sign-up link is not valid or was already used');
    if (s.tenant_id) throw new ConflictException('This subscription is already linked to an organization. Sign in instead.');
    if (!s.onboarding_expires_at || new Date(s.onboarding_expires_at).getTime() < Date.now()) {
      throw new BadRequestException('This sign-up link expired. Open the product again from AWS Marketplace ("Set up your account").');
    }
    return s;
  }

  async onboardingInfo(token: string): Promise<MarketplaceOnboardingInfo> {
    const s = await this.byToken(token);
    const plan = await this.planFor(s.entitlements || []);
    return {
      productCode: s.product_code,
      customerAwsAccountId: s.customer_aws_account_id ? `****${String(s.customer_aws_account_id).slice(-4)}` : null,
      plan: plan?.tier ?? 'AWS_MARKETPLACE_PAYGO',
      pricingModel: s.pricing_model,
      contractExpiresAt: iso(s.contract_expires_at),
      expiresAt: iso(s.onboarding_expires_at)!,
    };
  }

  /** Creates the tenant and its first Tenant Admin, then links the AWS agreement to it. */
  async completeOnboarding(dto: CompleteMarketplaceOnboardingRequest) {
    const s = await this.byToken(dto.token);
    const { tenant, adminUser } = await this.tenants.register({
      organizationName: dto.organizationName,
      adminEmail: dto.adminEmail,
      password: dto.password,
      adminFirstName: dto.adminFirstName,
      adminLastName: dto.adminLastName,
      marketplaceProvider: 'AWS',
    });
    await this.tenantContext.withSystemContext(async db => {
      await db.query(
        `UPDATE marketplace_subscriptions SET tenant_id = $2, status = 'ACTIVE', onboarding_token_hash = NULL, onboarding_expires_at = NULL, updated_at = NOW() WHERE id = $1`,
        [s.id, tenant.id],
      );
      await db.query(
        `UPDATE tenants SET billing_channel = 'AWS_MARKETPLACE', aws_account_id = $2, aws_customer_identifier = COALESCE($3, $4), aws_product_code = $5 WHERE id = $1`,
        [tenant.id, s.customer_aws_account_id, s.customer_identifier, s.license_arn, s.product_code],
      );
    });
    await this.applyPlan(s.id);
    await this.auditLogs.log(tenant.id, {
      actorType: AuditActorType.SYSTEM, actorId: 'aws-marketplace', action: AuditAction.MARKETPLACE_SUBSCRIBED, resourceType: 'TENANT', resourceId: tenant.id,
      metadata: { productCode: s.product_code, licenseArn: s.license_arn, customerAwsAccountId: s.customer_aws_account_id },
    });
    return { tenant: await this.tenants.findById(tenant.id), adminUser };
  }

  // ------------------------------------------------------------------ entitlements -> plan
  async syncEntitlements(subscriptionId: string) {
    const s = await this.sub(subscriptionId);
    if (!this.aws.configured) return this.mapSub(s);
    try {
      const ents = await this.aws.getEntitlements({
        productCode: s.product_code, licenseArn: s.license_arn, customerAwsAccountId: s.customer_aws_account_id, customerIdentifier: s.customer_identifier,
      });
      const dims = await this.dimensions();
      const hasContract = ents.some(e => dims.find(d => d.dimension === e.dimension)?.kind === 'CONTRACT' || !dims.find(d => d.dimension === e.dimension));
      const metered = dims.some(d => d.kind === 'METERED' && d.enabled);
      const model: MarketplacePricingModel = hasContract ? (metered ? 'CONTRACT_WITH_USAGE' : 'CONTRACT') : 'USAGE';
      const expires = ents.map(e => e.expiresAt).filter(Boolean).sort().pop() || null;
      // A contract with nothing left is over: the subscription expires and the tenant is suspended below.
      const expired = s.pricing_model !== 'USAGE' && !hasContract && s.status === 'ACTIVE' && ents.length === 0;
      await this.tenantContext.withSystemContext(db =>
        db.query(
          `UPDATE marketplace_subscriptions SET entitlements = $2, pricing_model = $3, contract_expires_at = $4, last_entitlement_sync_at = NOW(), last_error = NULL,
                  status = CASE WHEN $5 THEN 'EXPIRED' ELSE status END, updated_at = NOW() WHERE id = $1`,
          [s.id, JSON.stringify(ents), model, expires, expired],
        ),
      );
      if (s.tenant_id) await this.applyPlan(s.id);
    } catch (e: any) {
      await this.tenantContext.withSystemContext(db => db.query(`UPDATE marketplace_subscriptions SET last_error = $2 WHERE id = $1`, [s.id, e.message]));
      throw e;
    }
    return this.mapSub(await this.sub(subscriptionId));
  }

  private async planFor(ents: MarketplaceEntitlement[]) {
    const dims = await this.dimensions();
    const held = ents
      .filter(e => e.value !== false && e.value !== 0 && e.value !== null)
      .map(e => dims.find(d => d.dimension === e.dimension && d.kind === 'CONTRACT' && d.enabled && d.tier))
      .filter((d): d is MarketplaceDimension => !!d);
    return held.sort((a, b) => TIER_RANK.indexOf(b.tier!) - TIER_RANK.indexOf(a.tier!))[0] || null;
  }

  /** Puts the tenant on the plan its agreement entitles it to; suspends it when the agreement ended. */
  private async applyPlan(subscriptionId: string) {
    const s = await this.sub(subscriptionId);
    if (!s.tenant_id) return;
    if (['CANCELLED', 'EXPIRED'].includes(s.status)) {
      await this.tenants.updateStatus(s.tenant_id, TenantStatus.SUSPENDED).catch(() => undefined);
      return;
    }
    const plan = await this.planFor(s.entitlements || []);
    const tier = plan?.tier || 'AWS_MARKETPLACE_PAYGO';
    const limits = await this.tenantContext.withSystemContext(async db =>
      (await db.query(`SELECT max_certificates, max_gateways FROM plans WHERE tier = $1 LIMIT 1`, [tier])).rows[0],
    );
    await this.tenantContext.withSystemContext(db =>
      db.query(`UPDATE tenants SET tier = $2, max_certificates = $3, max_gateways = $4, status = CASE WHEN status = 'SUSPENDED' THEN 'ACTIVE' ELSE status END WHERE id = $1`, [
        s.tenant_id,
        tier,
        plan?.maxCertificates ?? limits?.max_certificates ?? 250,
        plan?.maxGateways ?? limits?.max_gateways ?? 10,
      ]),
    );
  }

  // ------------------------------------------------------------------ notifications
  /** SNS (subscription + entitlement topics) and EventBridge (agreement/license events). */
  async handleEvent(source: 'SNS' | 'EVENTBRIDGE' | 'MANUAL', messageId: string, body: Record<string, any>) {
    const detail = source === 'EVENTBRIDGE' ? body.detail || {} : body;
    const type = String(
      source === 'EVENTBRIDGE' ? body['detail-type'] || detail.action || 'unknown' : detail.action || 'unknown',
    ).slice(0, 64);
    const accountId = detail['customer-aws-account-id'] || detail.customerAwsAccountId || detail.acceptor?.accountId || null;
    const customerId = detail['customer-identifier'] || null;
    const licenseArn = detail['license-arn'] || detail.licenseArn || detail.license?.licenseArn || null;
    const productCode = detail['product-code'] || detail.product?.code || null;
    const fresh = await this.tenantContext.withSystemContext(async db =>
      (
        await db.query(
          `INSERT INTO marketplace_events (source, message_id, event_type, customer_aws_account_id, customer_identifier, license_arn, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (message_id) DO NOTHING RETURNING id`,
          [source, messageId.slice(0, 255), type, accountId, customerId, licenseArn, JSON.stringify(body)],
        )
      ).rows[0],
    );
    if (!fresh) return { duplicate: true };
    try {
      const s = await this.tenantContext.withSystemContext(async db =>
        (
          await db.query(
            `SELECT * FROM marketplace_subscriptions
              WHERE ($1::text IS NOT NULL AND license_arn = $1)
                 OR ($2::text IS NOT NULL AND customer_identifier = $2)
                 OR ($3::text IS NOT NULL AND customer_aws_account_id = $3 AND ($4::text IS NULL OR product_code = $4))
              ORDER BY (license_arn = $1) DESC NULLS LAST, created_at DESC LIMIT 1`,
            [licenseArn, customerId, accountId, productCode],
          )
        ).rows[0],
      );
      const t = type.toLowerCase();
      if (s) {
        let status: string | null = null;
        if (t === 'subscribe-success') status = s.tenant_id ? 'ACTIVE' : 'PENDING_ONBOARDING';
        else if (t === 'subscribe-fail') status = 'FAILED';
        else if (t === 'unsubscribe-pending') status = 'UNSUBSCRIBE_PENDING';
        else if (t === 'unsubscribe-success' || t.includes('agreement ended') || t.includes('agreement cancelled')) status = 'CANCELLED';
        if (status) {
          await this.tenantContext.withSystemContext(db => db.query(`UPDATE marketplace_subscriptions SET status = $2, updated_at = NOW() WHERE id = $1`, [s.id, status]));
        }
        // Customer is leaving: send the last hour's usage before AWS stops accepting it.
        if (status === 'UNSUBSCRIBE_PENDING') {
          await this.recordHourlyUsage(s.id, true).catch(() => undefined);
          await this.sendPendingUsage().catch(() => undefined);
        }
        if (status === 'CANCELLED' || status === 'FAILED') await this.applyPlan(s.id);
        if (t === 'entitlement-updated' || t.includes('license') || t.includes('agreement') || t === 'subscribe-success') {
          await this.syncEntitlements(s.id).catch(e => this.logger.warn(`Entitlements ${s.id}: ${e.message}`));
        }
        if (s.tenant_id) {
          await this.auditLogs.log(s.tenant_id, {
            actorType: AuditActorType.SYSTEM, actorId: 'aws-marketplace', action: AuditAction.MARKETPLACE_SUBSCRIPTION_CHANGED, resourceType: 'TENANT',
            resourceId: s.tenant_id, metadata: { event: type, status: status ?? s.status },
          });
        }
      }
      await this.tenantContext.withSystemContext(db =>
        db.query(`UPDATE marketplace_events SET processed_at = NOW(), error = $2 WHERE id = $1`, [fresh.id, s ? null : 'No matching subscription yet']),
      );
      return { processed: true, matched: !!s };
    } catch (e: any) {
      await this.tenantContext.withSystemContext(db => db.query(`UPDATE marketplace_events SET error = $2 WHERE id = $1`, [fresh.id, e.message]));
      throw e;
    }
  }

  // ------------------------------------------------------------------ metering
  /** Writes one record per metered dimension for the last full hour (or the current one when leaving). */
  async recordHourlyUsage(onlySubscriptionId?: string, currentHour = false) {
    const now = new Date();
    const hour = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours() - (currentHour ? 0 : 1)));
    const end = new Date(hour.getTime() + 3600_000);
    const dims = (await this.dimensions()).filter(d => d.kind === 'METERED' && d.enabled && d.metric);
    if (!dims.length) return 0;
    const subs = await this.tenantContext.withSystemContext(async db =>
      (
        await db.query(
          `SELECT * FROM marketplace_subscriptions WHERE tenant_id IS NOT NULL AND status IN ('ACTIVE', 'UNSUBSCRIBE_PENDING')
             AND pricing_model IN ('USAGE', 'CONTRACT_WITH_USAGE') AND ($1::uuid IS NULL OR id = $1)`,
          [onlySubscriptionId || null],
        )
      ).rows,
    );
    let n = 0;
    for (const s of subs) {
      const usage = await this.tenantContext.withTenantContext(s.tenant_id, async db =>
        (
          await db.query(
            `SELECT (SELECT count(*) FROM certificates WHERE status NOT IN ('REVOKED', 'EXPIRED', 'PENDING_APPROVAL'))::int AS certificates,
                    (SELECT count(*) FROM gateways WHERE status = 'ONLINE')::int AS substations,
                    (SELECT count(*) FROM issuer_orders WHERE status = 'ISSUED' AND updated_at >= $1 AND updated_at < $2)::int AS paid_ca_orders`,
            [hour, end],
          )
        ).rows[0],
      );
      for (const d of dims) {
        const raw = d.metric === 'CERTIFICATES' ? usage.certificates : d.metric === 'SUBSTATIONS' ? usage.substations : usage.paid_ca_orders;
        // Units already paid for in the contract (contract-with-consumption) are not billed again.
        const entitled = Number((s.entitlements || []).find((e: any) => e.dimension === d.dimension)?.value) || 0;
        const quantity = Math.max(0, raw - d.includedUnits - entitled);
        await this.tenantContext.withSystemContext(db =>
          db.query(
            `INSERT INTO marketplace_metering_records (tenant_id, subscription_id, usage_hour, dimension, quantity) VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (subscription_id, usage_hour, dimension) DO NOTHING`,
            [s.tenant_id, s.id, hour, d.dimension, quantity],
          ),
        );
        n++;
      }
    }
    return n;
  }

  /** Sends PENDING / retryable records still inside AWS's 6-hour window; older ones expire. */
  async sendPendingUsage() {
    await this.tenantContext.withSystemContext(db =>
      db.query(
        `UPDATE marketplace_metering_records SET status = 'EXPIRED', error = COALESCE(error, 'Not accepted within 6 hours')
          WHERE status IN ('PENDING', 'FAILED') AND usage_hour < $1`,
        [new Date(Date.now() - METER_WINDOW_MS + 5 * 60_000)],
      ),
    );
    if (!this.aws.configured) return { sent: 0, skipped: 'AWS_MARKETPLACE_PRODUCT_CODE is not set' };
    const rows = await this.tenantContext.withSystemContext(async db =>
      (
        await db.query(
          `SELECT r.*, s.customer_aws_account_id, s.customer_identifier, s.license_arn, s.product_code
             FROM marketplace_metering_records r JOIN marketplace_subscriptions s ON s.id = r.subscription_id
            WHERE r.status = 'PENDING' OR (r.status = 'FAILED' AND r.attempts < 5)
            ORDER BY r.usage_hour LIMIT 500`,
        )
      ).rows,
    );
    if (!rows.length) return { sent: 0 };
    const lines: MeterLine[] = rows.map(r => ({
      key: r.id, customerAwsAccountId: r.customer_aws_account_id, customerIdentifier: r.customer_identifier, licenseArn: r.license_arn,
      productCode: r.product_code, dimension: r.dimension, quantity: r.quantity, hour: new Date(r.usage_hour),
    }));
    const results = await this.aws.batchMeter(lines);
    await this.tenantContext.withSystemContext(async db => {
      for (const x of results) {
        const status = x.status === 'UNPROCESSED' ? 'PENDING' : x.status;
        await db.query(
          `UPDATE marketplace_metering_records SET status = $2::varchar, metering_record_id = COALESCE($3, metering_record_id), error = $4,
                  attempts = attempts + 1, sent_at = CASE WHEN $2::varchar IN ('ACCEPTED', 'DUPLICATE') THEN NOW() ELSE sent_at END WHERE id = $1`,
          [x.key, status, x.meteringRecordId || null, x.error || null],
        );
      }
    });
    return { sent: results.filter(r => r.status === 'ACCEPTED' || r.status === 'DUPLICATE').length, failed: results.filter(r => r.status === 'FAILED').length };
  }

  /** Owner action: record and send now. */
  async runMeteringNow() {
    const recorded = await this.recordHourlyUsage();
    return { recorded, ...(await this.sendPendingUsage()) };
  }

  // ------------------------------------------------------------------ change requests
  async requestChange(tenantId: string, dto: { kind: string; requestedTier?: string; term?: string; message?: string }, actor: Actor) {
    const open = await this.tenantContext.withTenantContext(tenantId, async db =>
      (await db.query(`SELECT 1 FROM billing_change_requests WHERE status = 'OPEN' AND kind = $1`, [dto.kind])).rows[0],
    );
    if (open) throw new ConflictException('A request of this kind is already open');
    const row = await this.tenantContext.withTenantContext(tenantId, async db =>
      (
        await db.query(
          `INSERT INTO billing_change_requests (tenant_id, kind, requested_tier, term, message, requested_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [tenantId, dto.kind, dto.requestedTier || null, dto.term || null, dto.message?.slice(0, 2000) || null, actor.email || actor.id || null],
        )
      ).rows[0],
    );
    await this.auditLogs.log(tenantId, {
      actorType: AuditActorType.USER, actorId: actor.id || 'user', actorEmail: actor.email, action: AuditAction.BILLING_CHANGE_REQUESTED, resourceType: 'BILLING',
      resourceId: row.id, metadata: dto,
    });
    return this.tenantBilling(tenantId);
  }

  async withdrawChange(tenantId: string, id: string) {
    await this.tenantContext.withTenantContext(tenantId, db =>
      db.query(`UPDATE billing_change_requests SET status = 'WITHDRAWN', updated_at = NOW() WHERE id = $1 AND status = 'OPEN'`, [id]),
    );
    return this.tenantBilling(tenantId);
  }

  async updateChange(id: string, dto: { status: string; ownerNote?: string }, actor: Actor) {
    const row = await this.tenantContext.withSystemContext(async db =>
      (
        await db.query(
          `UPDATE billing_change_requests SET status = $2, owner_note = COALESCE($3, owner_note), handled_by = $4, updated_at = NOW() WHERE id = $1 RETURNING tenant_id`,
          [id, dto.status, dto.ownerNote?.slice(0, 2000) ?? null, actor.email || actor.id || null],
        )
      ).rows[0],
    );
    if (!row) throw new NotFoundException('Request not found');
    await this.auditLogs.log(row.tenant_id, {
      actorType: AuditActorType.USER, actorId: actor.id || 'owner', actorEmail: actor.email, action: AuditAction.BILLING_CHANGE_UPDATED, resourceType: 'BILLING',
      resourceId: id, metadata: dto,
    });
    return this.changeRequests();
  }

  // ------------------------------------------------------------------ views
  async tenantBilling(tenantId: string): Promise<TenantBillingView> {
    const [t, sub, metering, changes] = await Promise.all([
      this.tenantContext.withSystemContext(async db => (await db.query(`SELECT tier, max_certificates, max_gateways, billing_channel FROM tenants WHERE id = $1`, [tenantId])).rows[0]),
      this.tenantContext.withTenantContext(tenantId, async db => (await db.query(`SELECT * FROM marketplace_subscriptions ORDER BY created_at DESC LIMIT 1`)).rows[0]),
      this.tenantContext.withTenantContext(tenantId, async db => (await db.query(`SELECT * FROM marketplace_metering_records ORDER BY usage_hour DESC, dimension LIMIT 96`)).rows),
      this.tenantContext.withTenantContext(tenantId, async db => (await db.query(`SELECT * FROM billing_change_requests ORDER BY created_at DESC LIMIT 50`)).rows),
    ]);
    return {
      channel: t?.billing_channel === 'AWS_MARKETPLACE' ? 'AWS_MARKETPLACE' : 'DIRECT',
      tier: t?.tier || 'COMMUNITY',
      maxCertificates: Number(t?.max_certificates) || 0,
      maxGateways: Number(t?.max_gateways) || 0,
      subscription: sub ? this.mapSub(sub) : null,
      metering: metering.map(r => this.mapMeter(r)),
      changeRequests: changes.map(r => this.mapChange(r)),
    };
  }

  async overview(): Promise<MarketplaceOverview> {
    return this.tenantContext.withSystemContext(async db => {
      const subs = (await db.query(`SELECT s.*, t.name AS tenant_name FROM marketplace_subscriptions s LEFT JOIN tenants t ON t.id = s.tenant_id ORDER BY s.created_at DESC LIMIT 500`)).rows;
      const counts = (await db.query(`SELECT status, count(*)::int AS n FROM marketplace_metering_records WHERE created_at > NOW() - INTERVAL '24 hours' GROUP BY status`)).rows;
      const last = (await db.query(`SELECT max(sent_at) AS at FROM marketplace_metering_records WHERE status IN ('ACCEPTED', 'DUPLICATE')`)).rows[0]?.at;
      const failing = (
        await db.query(
          `SELECT r.*, t.name AS tenant_name FROM marketplace_metering_records r JOIN tenants t ON t.id = r.tenant_id
            WHERE r.status IN ('FAILED', 'EXPIRED') OR (r.status = 'PENDING' AND r.attempts > 0) ORDER BY r.usage_hour DESC LIMIT 50`,
        )
      ).rows;
      const events = (await db.query(`SELECT * FROM marketplace_events ORDER BY received_at DESC LIMIT 50`)).rows;
      return {
        configured: this.aws.configured,
        productCode: this.aws.productCode,
        subscriptions: subs.map(s => this.mapSub(s)),
        metering: { last24h: Object.fromEntries(counts.map(c => [c.status, c.n])), lastAcceptedAt: iso(last), failing: failing.map(r => this.mapMeter(r)) },
        dimensions: await this.dimensions(),
        changeRequests: await this.changeRequests(),
        events: events.map(e => ({
          id: e.id, source: e.source, eventType: e.event_type, customerAwsAccountId: e.customer_aws_account_id, processedAt: iso(e.processed_at), error: e.error,
          receivedAt: iso(e.received_at)!,
        })),
      };
    });
  }

  async changeRequests(): Promise<BillingChangeRequest[]> {
    return this.tenantContext.withSystemContext(async db =>
      (
        await db.query(
          `SELECT c.*, t.name AS tenant_name FROM billing_change_requests c JOIN tenants t ON t.id = c.tenant_id
            ORDER BY (c.status = 'OPEN') DESC, c.created_at DESC LIMIT 200`,
        )
      ).rows.map(r => this.mapChange(r)),
    );
  }

  async dimensions(): Promise<MarketplaceDimension[]> {
    return this.tenantContext.withSystemContext(async db =>
      (await db.query(`SELECT * FROM marketplace_dimensions ORDER BY kind, dimension`)).rows.map(d => ({
        dimension: d.dimension, name: d.name, kind: d.kind, tier: d.tier, maxCertificates: d.max_certificates, maxGateways: d.max_gateways, metric: d.metric,
        includedUnits: d.included_units, enabled: d.enabled,
      })),
    );
  }

  async upsertDimension(d: MarketplaceDimension) {
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(d.dimension)) throw new BadRequestException('Dimension must match the API name in the AWS listing');
    if (d.kind === 'CONTRACT' && !d.tier) throw new BadRequestException('A contract dimension needs the plan (tier) it grants');
    if (d.kind === 'METERED' && !d.metric) throw new BadRequestException('A metered dimension needs what to count');
    await this.tenantContext.withSystemContext(db =>
      db.query(
        `INSERT INTO marketplace_dimensions (dimension, name, kind, tier, max_certificates, max_gateways, metric, included_units, enabled)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (dimension) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind, tier = EXCLUDED.tier, max_certificates = EXCLUDED.max_certificates,
           max_gateways = EXCLUDED.max_gateways, metric = EXCLUDED.metric, included_units = EXCLUDED.included_units, enabled = EXCLUDED.enabled, updated_at = NOW()`,
        [d.dimension, d.name, d.kind, d.kind === 'CONTRACT' ? d.tier : null, d.maxCertificates ?? null, d.maxGateways ?? null, d.kind === 'METERED' ? d.metric : null,
         Math.max(0, d.includedUnits || 0), d.enabled !== false],
      ),
    );
    return this.dimensions();
  }

  // ------------------------------------------------------------------ mapping
  private async sub(id: string) {
    const s = await this.tenantContext.withSystemContext(async db => (await db.query(`SELECT * FROM marketplace_subscriptions WHERE id = $1`, [id])).rows[0]);
    if (!s) throw new NotFoundException('Subscription not found');
    return s;
  }

  private mapSub(s: any): MarketplaceSubscription {
    return {
      id: s.id, tenantId: s.tenant_id, tenantName: s.tenant_name ?? null, provider: 'AWS', customerAwsAccountId: s.customer_aws_account_id, productCode: s.product_code,
      licenseArn: s.license_arn, status: s.status, pricingModel: s.pricing_model, entitlements: s.entitlements || [], contractExpiresAt: iso(s.contract_expires_at),
      lastEntitlementSyncAt: iso(s.last_entitlement_sync_at), lastError: s.last_error, createdAt: iso(s.created_at)!,
    };
  }

  private mapMeter(r: any): MeteringRecord {
    return {
      id: r.id, tenantId: r.tenant_id, tenantName: r.tenant_name ?? null, usageHour: iso(r.usage_hour)!, dimension: r.dimension, quantity: r.quantity, status: r.status,
      meteringRecordId: r.metering_record_id, error: r.error, attempts: r.attempts, sentAt: iso(r.sent_at),
    };
  }

  private mapChange(r: any): BillingChangeRequest {
    return {
      id: r.id, tenantId: r.tenant_id, tenantName: r.tenant_name ?? null, kind: r.kind, requestedTier: r.requested_tier, term: r.term, message: r.message, status: r.status,
      ownerNote: r.owner_note, requestedBy: r.requested_by, handledBy: r.handled_by, createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!,
    };
  }
}
