import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as crypto from 'crypto';
import { AuditActorType, AuditAction } from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { CryptoService } from '../../shared/crypto/crypto.service';
import { JobsService } from '../../shared/jobs/jobs.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { CaDriverService } from '../certificates/ca-driver.service';
import { DnsService } from './dns/dns.service';
import { caaAllows } from './caa';
import { fingerprintOf, issuerCnOf, pemCerts } from './cloud/cloud-auth';
import { LEGACY_CAA, createIssuerDriver, digicertBalanceCents, type IssuerDriver, type KeyCustody, type OrderRequest, type OrderState } from './issuers/issuer-drivers';

export const QUEUE_ISSUER_ORDER_POLL = 'issuer-order-poll';

export interface IssuedCertificate {
  certificatePem: string;
  chainPem?: string;
  /** Only for cloud-exportable issuers; must be encrypted for the substation immediately. */
  privateKeyPem?: string;
  fingerprintSha256: string;
  serialNumber: string;
  notBefore: string;
  notAfter: string;
  issuedBy: string;
  purchasedFrom: string;
  resourceId?: string;
  provider: string;
  cloudAccountId?: string | null;
}

export interface IssuerInfo {
  provider: string | null; // null = INTERNAL
  custody: KeyCustody;
  caaDomains: string[] | null;
  estimateCostCents: (names: string[]) => number | null;
}

interface OrderInput {
  placementId: string | null;
  certificateId: string;
  issuer: string;
  names: string[];
  csrPem?: string;
  keyAlgorithm: string;
}

type IssuedHandler = (e: { tenantId: string; placementId: string | null; certificateId: string; cert: IssuedCertificate }) => Promise<void>;
type FailedHandler = (e: { tenantId: string; placementId: string | null; certificateId: string; error: string }) => Promise<void>;

/**
 * Orders from external issuers (public CAs, resellers, cloud CAs) with:
 *  - CAA check right before ordering (RFC 8659),
 *  - wallet balance check against the estimated cost,
 *  - DCV records published through DNS automation or shown for manual entry,
 *  - a poller that finishes pending orders and hands the certificate back.
 * ACME/DigiCert/Sectigo/Vault/AWS PCA/MSCA keep issuing through CaDriverService.
 */
@Injectable()
export class IssuerOrdersService implements OnModuleInit {
  private readonly logger = new Logger(IssuerOrdersService.name);
  private issuedHandlers: IssuedHandler[] = [];
  private failedHandlers: FailedHandler[] = [];

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly cryptoService: CryptoService,
    private readonly jobs: JobsService,
    private readonly auditLogs: AuditLogsService,
    private readonly caDriver: CaDriverService,
    private readonly dns: DnsService,
  ) {}

  onModuleInit() {
    this.jobs.register({
      name: QUEUE_ISSUER_ORDER_POLL,
      cron: '* * * * *',
      retryLimit: 0,
      handler: async () => {
        await this.pollDue();
      },
    });
  }

  onIssued(h: IssuedHandler) {
    this.issuedHandlers.push(h);
  }
  onFailed(h: FailedHandler) {
    this.failedHandlers.push(h);
  }

  // ------------------------------------------------------------------ issuer info
  async describe(tenantId: string, issuer: string): Promise<IssuerInfo> {
    if (issuer === 'INTERNAL') return { provider: null, custody: 'CSR', caaDomains: null, estimateCostCents: () => 0 };
    const { provider, creds } = await this.integration(tenantId, issuer);
    let driver: IssuerDriver | null = null;
    try {
      driver = createIssuerDriver(provider, creds);
    } catch (e: any) {
      throw new BadRequestException(`CA integration is not usable: ${e.message}`);
    }
    if (driver) return { provider, custody: driver.keyCustody(), caaDomains: driver.caaDomains(), estimateCostCents: n => driver!.estimateCostCents(n) };
    const free = ['LETS_ENCRYPT', 'ZEROSSL', 'BUYPASS'].includes(provider);
    return { provider, custody: 'CSR', caaDomains: LEGACY_CAA[provider] ?? null, estimateCostCents: () => (free ? 0 : null) };
  }

  /** Loads a CA integration; cloud issuers may reference a cloud account for credentials. */
  async integration(tenantId: string, id: string): Promise<{ provider: string; creds: any }> {
    const row = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT * FROM ca_integrations WHERE id = $1`, [id])).rows[0]);
    if (!row) throw new BadRequestException('CA integration not found');
    let creds: any = {};
    try {
      creds = JSON.parse(this.cryptoService.decryptAes256Gcm(row.encrypted_credentials, row.encryption_iv, row.encryption_tag));
    } catch {
      creds = {};
    }
    if (creds.cloudAccountId) {
      const acc = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT * FROM cloud_accounts WHERE id = $1`, [creds.cloudAccountId])).rows[0]);
      if (!acc) throw new BadRequestException('The cloud account of this CA integration no longer exists');
      const cloud = JSON.parse(this.cryptoService.decryptAes256Gcm(acc.encrypted_credentials, acc.encryption_iv, acc.encryption_tag));
      creds = { roleArn: acc.aws_role_arn || undefined, region: acc.region || undefined, projectId: acc.gcp_project_id || undefined, ...cloud, ...creds };
    }
    return { provider: row.provider, creds };
  }

  // ------------------------------------------------------------------ order
  /** Returns the certificate when issued now, or null when the order is pending (poller finishes it). */
  async order(tenantId: string, input: OrderInput): Promise<IssuedCertificate | null> {
    const { provider, creds } = await this.integration(tenantId, input.issuer);
    const driver = createIssuerDriver(provider, creds);
    const info = await this.describe(tenantId, input.issuer);
    await this.checkCaa(input.names, info.caaDomains);

    if (!driver) {
      if (provider === 'DIGICERT' && creds.apiKey) await this.checkBalance(() => digicertBalanceCents(creds.apiKey), info.estimateCostCents(input.names), 'DigiCert');
      const r = await this.caDriver.issueOrRenewCertificate({ tenantId, domain: input.names[0]!, sans: input.names, csrPem: input.csrPem!, caIntegrationId: input.issuer });
      const certs = pemCerts(r.certificatePem);
      return this.toIssued({ status: 'ISSUED', certificatePem: certs[0] || r.certificatePem, chainPem: certs.slice(1).join('\n') || undefined }, provider, provider);
    }

    // Resume an order already placed for this placement/certificate (retries must not buy twice).
    const existing = await this.tenantContext.withTenantContext(tenantId, async c =>
      (
        await c.query(
          `SELECT * FROM issuer_orders WHERE certificate_id = $1 AND placement_id IS NOT DISTINCT FROM $2 AND status IN ('PENDING_DCV', 'PENDING_ISSUANCE')
            ORDER BY created_at DESC LIMIT 1`,
          [input.certificateId, input.placementId],
        )
      ).rows[0],
    );
    if (existing) return null;

    const estimate = driver.estimateCostCents(input.names);
    if (driver.balanceCents) await this.checkBalance(() => driver.balanceCents!(), estimate, driver.purchasedFrom);

    const row = await this.tenantContext.withTenantContext(tenantId, async c =>
      (
        await c.query(
          `INSERT INTO issuer_orders (tenant_id, placement_id, certificate_id, ca_integration_id, provider, names, status, cost_cents, purchased_from)
           VALUES ($1, $2, $3, $4, $5, $6, 'PENDING_ISSUANCE', $7, $8) RETURNING *`,
          [tenantId, input.placementId, input.certificateId, input.issuer, provider, input.names, estimate, driver.purchasedFrom],
        )
      ).rows[0],
    );
    const req: OrderRequest = { names: input.names, csrPem: input.csrPem, keyAlgorithm: input.keyAlgorithm, orderRef: row.id };
    let state: OrderState;
    try {
      state = await driver.place(req);
    } catch (e: any) {
      await this.update(tenantId, row.id, { status: 'FAILED', error_message: e.message });
      await this.audit(tenantId, AuditAction.ISSUER_ORDER_FAILED, row.id, { provider, names: input.names, error: e.message });
      throw e;
    }
    await this.audit(tenantId, AuditAction.ISSUER_ORDER_PLACED, row.id, { provider, names: input.names, externalOrderId: state.externalOrderId, costCents: state.costCents ?? estimate });
    return this.apply(tenantId, row, driver, state, creds);
  }

  /** Persists an order state; publishes DCV records once; returns the certificate when issued. */
  private async apply(tenantId: string, row: any, driver: IssuerDriver, state: OrderState, creds: any): Promise<IssuedCertificate | null> {
    if (state.status === 'FAILED') {
      await this.update(tenantId, row.id, { status: 'FAILED', error_message: state.error || 'Issuer reported failure' });
      await this.dns.cleanup(tenantId, `order:${row.id}`);
      throw new Error(state.error || 'Issuer reported failure');
    }
    const fields: Record<string, unknown> = {
      status: state.status === 'ISSUED' ? 'ISSUED' : state.status,
      external_order_id: state.externalOrderId ?? row.external_order_id,
      next_check_at: new Date(Date.now() + Math.min(60_000 * 2 ** Math.min(row.attempts, 5), 30 * 60_000)),
      attempts: row.attempts + 1,
      error_message: null,
    };
    if (state.costCents !== undefined && state.costCents !== null) fields.cost_cents = state.costCents;
    if (state.dcv?.length) {
      fields.dcv = JSON.stringify(state.dcv);
      const already = await this.dns.listRecords(tenantId, `order:${row.id}`);
      for (const d of state.dcv) {
        if (!already.some(a => a.name === d.name && a.value === d.value)) {
          await this.dns.publish(tenantId, { name: d.name, type: d.type, value: d.value, purpose: 'CA_DCV', referenceId: `order:${row.id}` });
        }
      }
    }
    if (state.status !== 'ISSUED') {
      await this.update(tenantId, row.id, fields);
      return null;
    }
    const issued = this.toIssued(state, row.provider, driver.purchasedFrom, creds.cloudAccountId ?? null);
    fields.issued_by = issued.issuedBy;
    await this.update(tenantId, row.id, fields);
    await this.dns.cleanup(tenantId, `order:${row.id}`);
    return issued;
  }

  // ------------------------------------------------------------------ poller
  async pollDue(limit = 50) {
    const due = await this.tenantContext.withSystemContext(async c =>
      (
        await c.query(
          `SELECT * FROM issuer_orders WHERE status IN ('PENDING_DCV', 'PENDING_ISSUANCE') AND next_check_at <= NOW() AND external_order_id IS NOT NULL
            ORDER BY next_check_at LIMIT $1`,
          [limit],
        )
      ).rows,
    );
    for (const row of due) {
      try {
        const { creds } = await this.integration(row.tenant_id, row.ca_integration_id);
        const driver = createIssuerDriver(row.provider, creds);
        if (!driver) continue;
        // Nudge DNS verification so the UI shows progress on manual records.
        for (const r of await this.dns.listRecords(row.tenant_id, `order:${row.id}`)) {
          if (r.status !== 'VERIFIED') await this.dns.verify(row.tenant_id, r.id).catch(() => false);
        }
        const state = await driver.check(row.external_order_id, { names: row.names, keyAlgorithm: 'ECDSA_P256', orderRef: row.id });
        const cert = await this.apply(row.tenant_id, row, driver, state, creds);
        if (cert) for (const h of this.issuedHandlers) await h({ tenantId: row.tenant_id, placementId: row.placement_id, certificateId: row.certificate_id, cert });
      } catch (e: any) {
        this.logger.warn(`Issuer order ${row.id} (${row.provider}): ${e.message}`);
        const failed = await this.tenantContext.withSystemContext(async c => (await c.query(`SELECT status FROM issuer_orders WHERE id = $1`, [row.id])).rows[0]?.status === 'FAILED');
        if (failed) {
          for (const h of this.failedHandlers) await h({ tenantId: row.tenant_id, placementId: row.placement_id, certificateId: row.certificate_id, error: e.message });
        } else {
          await this.tenantContext.withSystemContext(c =>
            c.query(`UPDATE issuer_orders SET attempts = attempts + 1, next_check_at = NOW() + INTERVAL '5 minutes', error_message = $2, updated_at = NOW() WHERE id = $1`, [row.id, e.message]),
          );
        }
      }
    }
    return due.length;
  }

  async listOrders(tenantId: string, certificateId?: string) {
    return this.tenantContext.withTenantContext(tenantId, async c => {
      const r = await c.query(
        `SELECT o.*, p.label AS placement_label FROM issuer_orders o LEFT JOIN certificate_placements p ON p.id = o.placement_id
          WHERE ($1::uuid IS NULL OR o.certificate_id = $1) ORDER BY o.created_at DESC LIMIT 200`,
        [certificateId ?? null],
      );
      const out = [];
      for (const o of r.rows) {
        out.push({
          id: o.id, provider: o.provider, externalOrderId: o.external_order_id, names: o.names, status: o.status, costCents: o.cost_cents === null ? null : Number(o.cost_cents),
          purchasedFrom: o.purchased_from, issuedBy: o.issued_by, errorMessage: o.error_message, placementLabel: o.placement_label, certificateId: o.certificate_id,
          createdAt: o.created_at, dnsRecords: await this.dns.listRecords(tenantId, `order:${o.id}`),
        });
      }
      return out;
    });
  }

  /** Wallet / prepaid balance of a CA integration, when the issuer exposes one. */
  async balance(tenantId: string, issuer: string): Promise<{ provider: string; supported: boolean; balanceCents: number | null; error?: string }> {
    const { provider, creds } = await this.integration(tenantId, issuer);
    try {
      if (provider === 'DIGICERT') return { provider, supported: true, balanceCents: await digicertBalanceCents(creds.apiKey) };
      const d = createIssuerDriver(provider, creds);
      if (!d?.balanceCents) return { provider, supported: false, balanceCents: null };
      return { provider, supported: true, balanceCents: await d.balanceCents() };
    } catch (e: any) {
      return { provider, supported: true, balanceCents: null, error: e.message };
    }
  }

  // ------------------------------------------------------------------ helpers
  private async checkCaa(names: string[], caDomains: string[] | null) {
    if (!caDomains?.length) return;
    for (const n of names) {
      const r = await caaAllows(n.replace(/^\*\./, ''), caDomains, n.startsWith('*.'));
      if (!r.allowed && r.definitive) throw new BadRequestException(`CAA blocks this issuer for ${n}: ${r.detail}`);
    }
  }

  /** Prepaid balance against the price of an order, so people can be warned early. Null when the CA has no balance to read. */
  async balanceStatus(tenantId: string, issuer: string, names: string[]): Promise<{ provider: string; balanceCents: number; neededCents: number } | null> {
    if (issuer === 'INTERNAL') return null;
    const { provider, creds } = await this.integration(tenantId, issuer);
    const needed = (await this.describe(tenantId, issuer)).estimateCostCents(names);
    if (!needed) return null;
    let balance: number | null = null;
    if (provider === 'DIGICERT' && creds.apiKey) {
      balance = await digicertBalanceCents(creds.apiKey);
    } else {
      const driver = createIssuerDriver(provider, creds);
      if (driver?.balanceCents) balance = await driver.balanceCents();
    }
    return balance === null ? null : { provider, balanceCents: balance, neededCents: needed };
  }

  private async checkBalance(get: () => Promise<number | null>, needed: number | null, who: string) {
    if (!needed) return;
    let balance: number | null;
    try {
      balance = await get();
    } catch (e: any) {
      throw new Error(`Could not read the ${who} account balance: ${e.message}`);
    }
    if (balance !== null && balance < needed) {
      throw new BadRequestException(`Insufficient ${who} balance: ${(balance / 100).toFixed(2)} available, ${(needed / 100).toFixed(2)} needed`);
    }
  }

  private toIssued(state: OrderState, provider: string, purchasedFrom: string, cloudAccountId: string | null = null): IssuedCertificate {
    const pem = state.certificatePem!;
    const x = new crypto.X509Certificate(pem);
    return {
      certificatePem: pem.trim(),
      chainPem: state.chainPem?.trim() || undefined,
      privateKeyPem: state.privateKeyPem,
      fingerprintSha256: fingerprintOf(pem),
      serialNumber: x.serialNumber,
      notBefore: new Date(x.validFrom).toISOString(),
      notAfter: new Date(x.validTo).toISOString(),
      issuedBy: issuerCnOf(pem),
      purchasedFrom,
      resourceId: state.resourceId,
      provider,
      cloudAccountId,
    };
  }

  private async update(tenantId: string, id: string, fields: Record<string, unknown>) {
    const keys = Object.keys(fields);
    await this.tenantContext.withTenantContext(tenantId, c =>
      c.query(`UPDATE issuer_orders SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1`, [id, ...keys.map(k => fields[k])]),
    );
  }

  private audit(tenantId: string, action: AuditAction, id: string, metadata: Record<string, unknown>) {
    return this.auditLogs.log(tenantId, { actorType: AuditActorType.SYSTEM, actorId: 'issuer-orders', action, resourceType: 'ISSUER_ORDER', resourceId: id, metadata });
  }
}
