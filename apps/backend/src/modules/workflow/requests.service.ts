import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import * as crypto from 'crypto';
import {
  AuditActorType,
  AuditAction,
  Role,
  type CertificateRequestDetail,
  type CertificateRequestSummary,
  type ImportCertificateRequest,
  type PlacementInput,
  INSTALL_PROFILES,
  PLACEMENT_TARGET_FIELDS,
  type PolicyCheck,
  type SubmitCertificateRequest,
  PRODUCT_SCOPED_ROLES,
} from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { JobsService } from '../../shared/jobs/jobs.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { baseName, isInternalName, isValidDnsName, isWildcard, normalizeName } from './names';
import { periodStart } from './products.service';
import { wrapKeyForSubstation } from './key-wrap';
import { defaultInstallPaths } from '../gateways/gateway-jobs.service';
import { caaAllows } from '../issuance/caa';
import { IssuerOrdersService, type IssuerInfo } from '../issuance/issuer-orders.service';
import { assertCertificateQuota } from '../../shared/tenancy/quota';
import { checkRenewalCsr } from '../certificates/renewal-csr';
import { NotificationsService, type Recipient } from '../notifications/notifications.service';

/** True only when the order is known to be free. Unknown cost counts as paid. */
export function isFreeOrder(costCents: number | null | undefined): boolean {
  return costCents === 0;
}

/** Reminder milestones (days left) for a renewal that still waits for approval. */
const REMINDER_DAYS = [21, 14, 7, 3, 1];
export function reminderLevel(daysLeft: number): number | null {
  const hit = REMINDER_DAYS.filter(m => daysLeft <= m);
  return hit.length ? Math.min(...hit) : null;
}
function daysUntil(d: string | Date): number {
  return Math.ceil((new Date(d).getTime() - Date.now()) / 86_400_000);
}

export const QUEUE_CERT_PROCURE = 'certificate-procure';
type Actor = { id: string; email?: string; role?: Role | string };

const KEY_ALGORITHMS = ['ECDSA_P256', 'ECDSA_P384', 'RSA_2048', 'RSA_4096'];
const PROFILES: readonly string[] = INSTALL_PROFILES;
const ABS_PATH = /^(\/|[A-Za-z]:\\)/;
interface PolicyContext {
  tenantId: string;
  names: string[];
  certType: string;
  keyAlgorithm: string;
  issuer: string;
  issuerProvider: string | null;
  issuerInfo?: IssuerInfo;
  placements: PlacementInput[];
  applyMode: string;
  applyAt?: string;
  requireKek: boolean;
  /** Allows no placements: the owner's CSR is signed, or an import is only tracked. */
  noTarget?: boolean;
  excludeCertificateId?: string;
}

/**
 * Request -> policy -> approval -> procure -> apply.
 * - Every name is resolved to a product through domain entries; unknown names are
 *   auto-created UNASSIGNED and the request waits for a Tenant Admin to assign it.
 * - Product owners/approvers approve (N of them); the requester can never approve.
 * - Free renewals are auto-approved when the product allows it (default); paid renewals always wait for a person.
 */
@Injectable()
export class CertificateRequestsService implements OnModuleInit {
  private readonly logger = new Logger(CertificateRequestsService.name);
  private procureHandler?: (tenantId: string, requestId: string) => Promise<void>;

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly jobs: JobsService,
    private readonly auditLogs: AuditLogsService,
    private readonly issuerOrders: IssuerOrdersService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.jobs.register<{ tenantId: string; requestId: string }>({
      name: QUEUE_CERT_PROCURE,
      retryLimit: 3,
      retryDelaySeconds: 60,
      retryBackoff: true,
      handler: async job => {
        if (!this.procureHandler) throw new Error('procurement pipeline not ready');
        await this.procureHandler(job.data.tenantId, job.data.requestId);
      },
    });
  }

  setProcureHandler(fn: (tenantId: string, requestId: string) => Promise<void>) {
    this.procureHandler = fn;
  }

  // ------------------------------------------------------------------ submit
  async submit(tenantId: string, dto: SubmitCertificateRequest, actor: Actor): Promise<CertificateRequestDetail> {
    const cn = normalizeName(dto.commonName);
    const names = unique([cn, ...(dto.sans || []).map(normalizeName)]);
    const csr = dto.csrPem?.trim() ? await checkRenewalCsr(dto.csrPem, names) : null;
    const keyAlgorithm = csr?.keyAlgorithm ?? dto.keyAlgorithm ?? 'ECDSA_P256';
    const issuerProvider = await this.issuerProvider(tenantId, dto.issuer);
    const issuerInfo = await this.issuerOrders.describe(tenantId, dto.issuer);
    dto.placements = dto.placements || [];
    if (!dto.placements.length) dto.applyMode = 'MANUAL'; // CertFlow installs nothing
    const cloudOnly = issuerInfo.custody === 'CLOUD_ONLY';
    const checks = await this.enforcePolicy({
      tenantId, names, certType: dto.certType, keyAlgorithm, issuer: dto.issuer, issuerProvider, issuerInfo,
      placements: dto.placements, applyMode: dto.applyMode, applyAt: dto.applyAt, requireKek: issuerInfo.custody === 'CLOUD_EXPORTABLE', noTarget: !!csr,
    }, true);

    const id = await this.tenantContext.withTenantContext(tenantId, async client => {
      await assertCertificateQuota(client, tenantId);
      const routing = await this.resolveProduct(client, tenantId, names, dto.productId, actor);
      const cert = await client.query(
        `INSERT INTO certificates (tenant_id, domain, sans, status, key_algorithm, tracking_mode, issuer, product_id, auto_renew, renewal_csr)
         VALUES ($1, $2, $3, 'PENDING_APPROVAL', $4, $5, 'Pending issuance', $6, true, $7) RETURNING id`,
        [tenantId, cn, names, keyAlgorithm, dto.issuer === 'INTERNAL' ? 'PRIVATE_PKI' : cloudOnly ? 'MANAGED_CLOUD' : 'MANAGED_GATEWAY', routing.productId, csr?.pem ?? null],
      );
      const certificateId = cert.rows[0].id;
      await this.insertPlacements(client, tenantId, certificateId, dto.placements);
      return this.insertRequest(client, tenantId, {
        certificateId, requestType: 'NEW', certType: dto.certType, cn, names, keyAlgorithm, issuer: dto.issuer,
        routing, estimatedCostCents: issuerInfo.estimateCostCents(names),
        applyMode: dto.applyMode, applyAt: dto.applyAt, justification: dto.justification, actor, checks,
      });
    });
    await this.audit(tenantId, actor, AuditAction.CERT_REQUESTED, id, { commonName: cn, names, issuer: dto.issuer, placements: dto.placements.map(p => p.label) });
    await this.announceApproval(tenantId, id);
    return this.detail(tenantId, id, actor);
  }

  // ------------------------------------------------------------------ manual import
  async importCertificate(tenantId: string, dto: ImportCertificateRequest, actor: Actor): Promise<CertificateRequestDetail> {
    let leaf: crypto.X509Certificate;
    let key: crypto.KeyObject | null = null;
    if (dto.placements.length && !dto.privateKeyPem) throw new BadRequestException('A private key is needed to install the certificate on a substation');
    if (!dto.placements.length && dto.privateKeyPem) throw new BadRequestException('Without a substation CertFlow only tracks the certificate. Do not send the private key');
    if (!dto.placements.length) dto.applyMode = 'MANUAL'; // CertFlow installs nothing
    try {
      leaf = new crypto.X509Certificate(dto.certificatePem);
    } catch {
      throw new BadRequestException('certificatePem is not a valid PEM certificate');
    }
    try {
      if (dto.privateKeyPem) key = crypto.createPrivateKey(dto.privateKeyPem);
    } catch {
      throw new BadRequestException('privateKeyPem is not a valid (unencrypted) PEM private key');
    }
    if (key && !leaf.checkPrivateKey(key)) throw new BadRequestException('The private key does not belong to this certificate');
    if (new Date(leaf.validTo) <= new Date()) throw new BadRequestException('The certificate has expired');
    const chain = splitPem(dto.chainPem || '');
    for (const c of chain) {
      try {
        new crypto.X509Certificate(c);
      } catch {
        throw new BadRequestException('chainPem contains an invalid certificate');
      }
    }
    const names = certNames(leaf);
    if (!names.length) throw new BadRequestException('The certificate has no DNS names');
    const cn = names[0]!;
    const keyAlgorithm = keyAlgorithmOf(leaf.publicKey);
    const certType = isWildcard(cn) ? 'WILDCARD' : names.length > 1 ? 'SAN' : names.every(isInternalName) ? 'INTERNAL' : 'SINGLE';
    const checks = await this.enforcePolicy({
      tenantId, names, certType, keyAlgorithm, issuer: 'IMPORTED', issuerProvider: null,
      placements: dto.placements, applyMode: dto.applyMode, applyAt: dto.applyAt, requireKek: true, noTarget: true,
    }, false);
    const chainWarn = chain.length && !leaf.verify(new crypto.X509Certificate(chain[0]!).publicKey)
      ? 'The first chain certificate did not sign this certificate' : null;
    const keyPem = key?.export({ type: 'pkcs8', format: 'pem' }).toString();
    const fingerprint = leaf.fingerprint256.replace(/:/g, '').toLowerCase();

    const id = await this.tenantContext.withTenantContext(tenantId, async client => {
      await assertCertificateQuota(client, tenantId);
      const routing = await this.resolveProduct(client, tenantId, names, dto.productId, actor);
      const cert = await client.query(
        `INSERT INTO certificates (tenant_id, domain, sans, status, key_algorithm, tracking_mode, issuer, serial_number,
                                   fingerprint_sha256, not_before, not_after, certificate_pem, chain_pem, product_id, auto_renew)
         VALUES ($1, $2, $3, 'PENDING_APPROVAL', $4, 'MANAGED_GATEWAY', $5, $6, $7, $8, $9, $10, $11, $12, false) RETURNING id`,
        [tenantId, cn, names, keyAlgorithm, issuerCn(leaf), leaf.serialNumber, fingerprint, new Date(leaf.validFrom), new Date(leaf.validTo),
         dto.certificatePem.trim(), chain.join('\n') || null, routing.productId],
      );
      const certificateId = cert.rows[0].id;
      const placements = await this.insertPlacements(client, tenantId, certificateId, dto.placements);
      for (const p of placements) {
        const kek = (await client.query(`SELECT kek_public_key FROM gateways WHERE id = $1`, [p.gateway_id])).rows[0]?.kek_public_key;
        const keyId = `imp-${p.id}`;
        const wrapped = wrapKeyForSubstation(keyPem!, kek, p.gateway_id, keyId);
        await client.query(
          `UPDATE certificate_placements SET key_id = $2, wrapped_key = $3, certificate_pem = $4, chain_pem = $5,
                  fingerprint_sha256 = $6, not_after = $7 WHERE id = $1`,
          [p.id, keyId, JSON.stringify(wrapped), dto.certificatePem.trim(), chain.join('\n') || null, fingerprint, new Date(leaf.validTo)],
        );
      }
      return this.insertRequest(client, tenantId, {
        certificateId, requestType: 'IMPORT', certType, cn, names, keyAlgorithm, issuer: 'IMPORTED', routing,
        estimatedCostCents: 0, applyMode: dto.applyMode, applyAt: dto.applyAt, justification: dto.justification, actor,
        checks: chainWarn ? [...checks, { name: 'Chain', passed: false, severity: 'WARN', detail: chainWarn }] : checks,
      });
    });
    await this.audit(tenantId, actor, AuditAction.CERT_IMPORTED, id, { commonName: cn, fingerprint, placements: dto.placements.map(p => p.label) });
    return this.detail(tenantId, id, actor);
  }

  // ------------------------------------------------------------------ renewal
  /** Opens (or returns) a renewal request from the certificate's placements. */
  async createRenewalRequest(tenantId: string, certificateId: string, trigger: string): Promise<{ id: string; status: string; created: boolean }> {
    const result = await this.tenantContext.withTenantContext(tenantId, async client => {
      const open = await client.query(
        `SELECT id, status FROM certificate_requests WHERE certificate_id = $1 AND status IN
           ('PENDING_ASSIGNMENT', 'PENDING_APPROVAL', 'APPROVED', 'ISSUING') ORDER BY created_at DESC LIMIT 1`,
        [certificateId],
      );
      if (open.rows[0]) return { ...open.rows[0], created: false };
      const cert = (await client.query(`SELECT * FROM certificates WHERE id = $1`, [certificateId])).rows[0];
      if (!cert) throw new NotFoundException('Certificate not found');
      const last = (
        await client.query(
          `SELECT * FROM certificate_requests WHERE certificate_id = $1 AND request_type <> 'IMPORT' AND status = 'ISSUED'
            ORDER BY created_at DESC LIMIT 1`,
          [certificateId],
        )
      ).rows[0];
      if (!last) throw new BadRequestException('Only certificates issued through a request can be renewed this way');
      const placements = (await client.query(`SELECT 1 FROM certificate_placements WHERE certificate_id = $1`, [certificateId])).rows;
      if (!placements.length && !cert.renewal_csr && (await this.issuerOrders.describe(tenantId, last.issuer)).custody !== 'CLOUD_ONLY') throw new BadRequestException('Certificate has no placements');
      const names = unique([cert.domain, ...(cert.sans || [])]);
      const routing = await this.resolveProduct(client, tenantId, names, cert.product_id ?? undefined, null);
      const sched = renewalSchedule(last, cert.not_after);
      const schedNote =
        last.apply_mode !== 'SCHEDULED' ? null
        : sched.applyMode === 'SCHEDULED' ? `Installs in the maintenance window: ${sched.applyAt}`
        : 'No maintenance window before expiry; installs at once';
      const id = await this.insertRequest(client, tenantId, {
        certificateId, requestType: 'RENEWAL', certType: last.cert_type, cn: cert.domain, names, keyAlgorithm: last.key_algorithm,
        issuer: last.issuer, routing, estimatedCostCents: last.estimated_cost_cents === null ? null : Number(last.estimated_cost_cents),
        ...sched, justification: `Renewal (${trigger})`,
        actor: { id: '', email: 'system' }, checks: [
          { name: 'Renewal', passed: true, severity: 'WARN', detail: `Same names, issuer and placements (${trigger})` },
          ...(schedNote ? [{ name: 'Schedule', passed: true, severity: 'WARN' as const, detail: schedNote }] : []),
        ],
      });
      const status = (await client.query(`SELECT status FROM certificate_requests WHERE id = $1`, [id])).rows[0].status;
      return { id, status, created: true };
    });
    if (result.created && result.status === 'APPROVED') await this.queueProcure(tenantId, result.id);
    if (result.created && result.status === 'PENDING_APPROVAL') await this.announceApproval(tenantId, result.id);
    if (result.created) {
      await this.auditLogs.log(tenantId, {
        actorType: AuditActorType.SYSTEM, actorId: 'clm-scheduler-engine', action: AuditAction.CERT_REQUESTED,
        resourceType: 'CERTIFICATE_REQUEST', resourceId: result.id, metadata: { certificateId, requestType: 'RENEWAL', trigger, status: result.status },
      });
    }
    return result;
  }

  // ------------------------------------------------------------------ decisions
  async approve(tenantId: string, id: string, actor: Actor, comment?: string) {
    const outcome = await this.tenantContext.withTenantContext(tenantId, async client => {
      const req = await this.lockRequest(client, id);
      if (req.status !== 'PENDING_APPROVAL') throw new ConflictException(`Request is ${req.status}`);
      await this.assertCanDecide(client, req, actor);
      await client.query(
        `INSERT INTO certificate_request_approvals (tenant_id, request_id, approver_id, approver_email, decision, comment)
         VALUES ($1, $2, $3, $4, 'APPROVE', $5)`,
        [tenantId, id, actor.id, actor.email || actor.id, comment || null],
      );
      const n = Number((await client.query(`SELECT COUNT(*) FROM certificate_request_approvals WHERE request_id = $1 AND decision = 'APPROVE'`, [id])).rows[0].count);
      if (n >= req.approvals_required) {
        await client.query(`UPDATE certificate_requests SET status = 'APPROVED', decided_at = NOW(), updated_at = NOW() WHERE id = $1`, [id]);
        return { approved: true, n, self: req.requested_by === actor.id };
      }
      return { approved: false, n, self: req.requested_by === actor.id };
    });
    await this.audit(tenantId, actor, AuditAction.CERT_REQUEST_APPROVED, id, {
      comment, approvals: outcome.n, complete: outcome.approved, ...(outcome.self ? { selfApproved: true } : {}),
    });
    if (outcome.approved) {
      await this.queueProcure(tenantId, id);
      await this.announceDecision(tenantId, id, 'APPROVED', comment);
    }
    return this.detail(tenantId, id, actor);
  }

  async reject(tenantId: string, id: string, actor: Actor, comment?: string) {
    if (!comment?.trim()) throw new BadRequestException('A reason is required to reject');
    await this.tenantContext.withTenantContext(tenantId, async client => {
      const req = await this.lockRequest(client, id);
      if (req.status !== 'PENDING_APPROVAL') throw new ConflictException(`Request is ${req.status}`);
      await this.assertCanDecide(client, req, actor);
      await client.query(
        `INSERT INTO certificate_request_approvals (tenant_id, request_id, approver_id, approver_email, decision, comment)
         VALUES ($1, $2, $3, $4, 'REJECT', $5)`,
        [tenantId, id, actor.id, actor.email || actor.id, comment],
      );
      await client.query(`UPDATE certificate_requests SET status = 'REJECTED', decided_at = NOW(), updated_at = NOW() WHERE id = $1`, [id]);
      await this.dropPlaceholderCertificate(client, req);
    });
    await this.audit(tenantId, actor, AuditAction.CERT_REQUEST_REJECTED, id, { comment });
    await this.announceDecision(tenantId, id, 'REJECTED', comment);
    return this.detail(tenantId, id, actor);
  }

  async cancel(tenantId: string, id: string, actor: Actor) {
    await this.tenantContext.withTenantContext(tenantId, async client => {
      const req = await this.lockRequest(client, id);
      if (!['PENDING_ASSIGNMENT', 'PENDING_APPROVAL', 'APPROVED'].includes(req.status)) {
        throw new ConflictException(`Request is ${req.status} and can no longer be cancelled`);
      }
      if (req.requested_by !== actor.id && actor.role !== Role.TENANT_ADMIN && actor.role !== Role.SUPER_ADMIN) {
        throw new ForbiddenException('Only the requester or a Tenant Admin can cancel');
      }
      await client.query(`UPDATE certificate_requests SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1`, [id]);
      await this.dropPlaceholderCertificate(client, req);
    });
    await this.audit(tenantId, actor, AuditAction.CERT_REQUEST_CANCELLED, id, {});
    return this.detail(tenantId, id, actor);
  }

  /** Tenant Admin assigns the request's unassigned names to a product; approval starts. */
  async assignProduct(tenantId: string, id: string, productId: string, actor: Actor) {
    if (actor.role !== Role.TENANT_ADMIN && actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Only a Tenant Admin can assign products');
    const autoApproved = await this.tenantContext.withTenantContext(tenantId, async client => {
      const req = await this.lockRequest(client, id);
      if (req.status !== 'PENDING_ASSIGNMENT') throw new ConflictException(`Request is ${req.status}`);
      const product = (await client.query(`SELECT * FROM products WHERE id = $1`, [productId])).rows[0];
      if (!product) throw new NotFoundException('Product not found');
      const names = unique([req.common_name, ...req.sans]).map(baseName);
      await client.query(
        `UPDATE domain_entries SET product_id = $1, status = 'ASSIGNED' WHERE status = 'UNASSIGNED' AND name = ANY($2::text[])`,
        [productId, names],
      );
      if (req.certificate_id) await client.query(`UPDATE certificates SET product_id = $2 WHERE id = $1`, [req.certificate_id, productId]);
      const auto = req.request_type === 'RENEWAL' && product.auto_approve_renewals && isFreeOrder(req.estimated_cost_cents === null ? null : Number(req.estimated_cost_cents));
      await client.query(
        `UPDATE certificate_requests SET product_id = $2, approvals_required = $3, status = $4::text,
                decided_at = CASE WHEN $4::text = 'APPROVED' THEN NOW() ELSE NULL END, updated_at = NOW() WHERE id = $1`,
        [id, productId, product.approvals_required, auto ? 'APPROVED' : 'PENDING_APPROVAL'],
      );
      if (auto) await this.recordAutoApproval(client, tenantId, id);
      return auto;
    });
    await this.audit(tenantId, actor, AuditAction.CERT_REQUEST_ASSIGNED, id, { productId });
    if (autoApproved) await this.queueProcure(tenantId, id);
    else await this.announceApproval(tenantId, id);
    return this.detail(tenantId, id, actor);
  }

  // ------------------------------------------------------------------ read
  async list(tenantId: string, actor: Actor, f: { status?: string; inbox?: boolean; awaitingApply?: boolean; limit?: number }): Promise<CertificateRequestSummary[]> {
    return this.tenantContext.withTenantContext(tenantId, async client => {
      const rows = (
        await client.query(
          `SELECT r.*, p.name AS product_name,
                  (SELECT COUNT(*) FROM certificate_request_approvals a WHERE a.request_id = r.id AND a.decision IN ('APPROVE', 'AUTO')) AS approvals
             FROM certificate_requests r LEFT JOIN products p ON p.id = r.product_id
            WHERE ($1::text IS NULL OR r.status = $1)
              AND (NOT $3::boolean OR r.requested_by = $4 OR r.product_id IN (SELECT product_id FROM product_members WHERE user_id = $4))
              AND (NOT $5::boolean OR EXISTS (SELECT 1 FROM certificate_placements cp WHERE cp.certificate_id = r.certificate_id AND cp.status = 'AWAITING_APPLY'))
            ORDER BY r.created_at DESC LIMIT $2`,
          [f.status || null, Math.min(Math.max(f.limit || 200, 1), 500), this.productScoped(actor), actor?.id || null, !!f.awaitingApply],
        )
      ).rows;
      const out: CertificateRequestSummary[] = [];
      for (const r of rows) {
        const canDecide = await this.canDecide(client, r, actor);
        const needsAssignment = r.status === 'PENDING_ASSIGNMENT' && (actor.role === Role.TENANT_ADMIN || actor.role === Role.SUPER_ADMIN);
        if (f.inbox && !canDecide && !needsAssignment) continue;
        out.push(this.mapSummary(r, canDecide));
      }
      return out;
    });
  }

  async detail(tenantId: string, id: string, actor: Actor): Promise<CertificateRequestDetail> {
    return this.tenantContext.withTenantContext(tenantId, async client => {
      const r = (
        await client.query(
          `SELECT r.*, p.name AS product_name, p.budget_cents, p.budget_period,
                  (SELECT COUNT(*) FROM certificate_request_approvals a WHERE a.request_id = r.id AND a.decision IN ('APPROVE', 'AUTO')) AS approvals
             FROM certificate_requests r LEFT JOIN products p ON p.id = r.product_id WHERE r.id = $1`,
          [id],
        )
      ).rows[0];
      if (!r) throw new NotFoundException('Request not found');
      if (this.productScoped(actor) && r.requested_by !== actor.id) {
        const member = r.product_id && (await client.query(`SELECT 1 FROM product_members WHERE product_id = $1 AND user_id = $2`, [r.product_id, actor.id])).rows[0];
        if (!member) throw new NotFoundException('Request not found');
      }
      const approvals = (await client.query(`SELECT * FROM certificate_request_approvals WHERE request_id = $1 ORDER BY created_at`, [id])).rows;
      const approvers = r.product_id ? await this.approversOf(client, r.product_id) : [];
      const placements = r.certificate_id
        ? (
            await client.query(
              `SELECT pl.*, g.name AS gateway_name FROM certificate_placements pl LEFT JOIN gateways g ON g.id = pl.gateway_id
                WHERE pl.certificate_id = $1 ORDER BY pl.label`,
              [r.certificate_id],
            )
          ).rows
        : [];
      let budget: CertificateRequestDetail['budget'] = null;
      if (r.product_id) {
        const spent = Number(
          (
            await client.query(
              `SELECT COALESCE(SUM(estimated_cost_cents), 0) AS s FROM certificate_requests
                WHERE product_id = $1 AND status IN ('APPROVED', 'ISSUING', 'ISSUED') AND created_at >= $2`,
              [r.product_id, periodStart(r.budget_period)],
            )
          ).rows[0].s,
        );
        const b = r.budget_cents === null ? null : Number(r.budget_cents);
        budget = { budgetCents: b, period: r.budget_period, spentCents: spent, remainingCents: b === null ? null : b - spent };
      }
      return {
        ...this.mapSummary(r, await this.canDecide(client, r, actor)),
        justification: r.justification,
        policy: r.policy_result?.checks ? r.policy_result : { passed: true, checks: [] },
        approvals: approvals.map(a => ({ approverEmail: a.approver_email, decision: a.decision, comment: a.comment, createdAt: iso(a.created_at)! })),
        approvers,
        placements: placements.map(p => ({
          id: p.id, label: p.label, gatewayId: p.gateway_id, gatewayName: p.gateway_name, profile: p.profile, overrides: p.overrides,
          installPaths: this.installPathsOf(p, r.common_name),
          status: p.status, keyId: p.key_id, fingerprintSha256: p.fingerprint_sha256, deployedFingerprint: p.deployed_fingerprint,
          notAfter: iso(p.not_after), lastJobId: p.last_job_id, errorMessage: p.error_message, deployedAt: iso(p.deployed_at),
          verifiedAt: iso(p.verified_at), verifyNote: p.verify_note ?? null, webServerNote: p.web_server_note ?? null,
        })),
        budget,
      };
    });
  }

  /** Same rule the install job uses: profile defaults, then per-placement overrides. */
  private installPathsOf(p: any, domain: string): Record<string, string> {
    const o = p.overrides || {};
    const keys = ['certPath', 'keyPath', 'chainPath', 'bundlePath', 'keystorePath', 'secretName', 'hostHeader'];
    return { ...defaultInstallPaths(p.profile, domain || 'certificate'), ...Object.fromEntries(keys.filter(k => o[k]).map(k => [k, String(o[k])])) };
  }

  // ------------------------------------------------------------------ internals
  private async enforcePolicy(c: PolicyContext, newIssue: boolean): Promise<PolicyCheck[]> {
    const checks: PolicyCheck[] = [];
    const add = (name: string, passed: boolean, detail: string, severity: 'BLOCK' | 'WARN' = 'BLOCK') => checks.push({ name, passed, severity, detail });

    const bad = c.names.filter(n => !isValidDnsName(n, true) || (isWildcard(n) && n.indexOf('*', 1) !== -1));
    add('Valid names', bad.length === 0, bad.length ? `Invalid: ${bad.join(', ')}` : `${c.names.length} name(s)`);
    const wild = c.names.filter(isWildcard);
    const typeOk =
      c.certType === 'WILDCARD' ? isWildcard(c.names[0] ?? '')
      : c.certType === 'SINGLE' ? c.names.length === 1 && wild.length === 0
      : c.certType === 'SAN' ? c.names.length >= 2
      : c.certType === 'INTERNAL' ? c.names.every(isInternalName)
      : false;
    add('Certificate type', typeOk && (c.certType === 'WILDCARD' || c.certType === 'SAN' || wild.length === 0),
      typeOk ? c.certType : `${c.certType} does not match the names (wildcard first for WILDCARD, 2+ names for SAN, internal names for INTERNAL)`);
    add('Key algorithm', KEY_ALGORITHMS.includes(c.keyAlgorithm), c.keyAlgorithm);
    if (newIssue) {
      add('Issuer', c.issuer === 'INTERNAL' || c.issuerProvider !== null, c.issuer === 'INTERNAL' ? 'Internal CA' : c.issuerProvider ?? 'Unknown CA integration');
      if (c.issuer === 'INTERNAL') {
        const pub = c.names.filter(n => !isInternalName(n));
        add('Trust', pub.length === 0, pub.length ? `Internal CA certificates are not publicly trusted (${pub.join(', ')})` : 'Internal names', 'WARN');
      }
    }
    // placements
    const labels = c.placements?.map(p => (p.label || '').trim().toUpperCase()) ?? [];
    let placementMsg = '';
    const cloudOnly = c.issuerInfo?.custody === 'CLOUD_ONLY';
    if (cloudOnly && c.placements?.length) placementMsg = 'This issuer keeps the private key in the cloud; it cannot be placed on a substation (remove the placements)';
    else if (cloudOnly && c.noTarget) placementMsg = 'This issuer makes the key in the cloud, so it cannot sign your CSR';
    else if (cloudOnly) placementMsg = '';
    else if (c.noTarget && newIssue && c.placements?.length) placementMsg = 'Use a CSR or placements, not both: a substation makes its own key';
    else if (c.noTarget && c.issuerInfo?.custody === 'CLOUD_EXPORTABLE') placementMsg = 'This issuer makes the key itself, so it cannot sign your CSR. Choose a substation or another CA';
    else if (!c.placements?.length) placementMsg = c.noTarget ? '' : 'Choose a substation, or give a CSR to get the certificate without a target';
    else if (new Set(labels).size !== labels.length || labels.some(l => !/^[A-Z0-9_-]{1,32}$/.test(l))) placementMsg = 'Placement labels must be unique (A-Z, 0-9, _ -)';
    else {
      for (const p of c.placements) {
        if (p.profile && !PROFILES.includes(p.profile.toUpperCase())) placementMsg = `Unknown profile ${p.profile}`;
        for (const k of ['certPath', 'keyPath', 'chainPath', 'bundlePath'] as const) {
          if (p[k] !== undefined && p[k] !== '' && !ABS_PATH.test(String(p[k]))) placementMsg = `${p.label}: ${k} must be an absolute path`;
        }
      }
      if (!placementMsg) {
        const gws = await this.tenantContext.withTenantContext(c.tenantId, client =>
          client.query(`SELECT id, name, agent_kind, kek_public_key FROM gateways WHERE id = ANY($1::uuid[])`, [c.placements.map(p => p.gatewayId)]),
        ).catch(() => ({ rows: [] as any[] }));
        for (const p of c.placements) {
          const g = gws.rows.find((x: any) => x.id === p.gatewayId);
          if (!g) placementMsg = `${p.label}: substation not found`;
          else if (g.agent_kind !== 'SUBSTATION') placementMsg = `${p.label}: ${g.name} runs the legacy agent; re-enroll it as a substation`;
          else if (c.requireKek && !g.kek_public_key) placementMsg = `${p.label}: ${g.name} has not reported its key-encryption key yet (update the substation)`;
        }
      }
    }
    add('Placements', !placementMsg, placementMsg || (cloudOnly ? 'Key stays in the cloud (no placements)' : labels.length ? labels.join(' + ') : 'No target: CertFlow installs nothing'));
    // apply schedule
    if (c.applyMode === 'SCHEDULED') {
      const at = c.applyAt ? new Date(c.applyAt) : null;
      const ok = !!at && !Number.isNaN(at.getTime()) && at.getTime() > Date.now() && at.getTime() < Date.now() + 90 * 86_400_000;
      add('Schedule', ok, ok ? at!.toISOString() : 'Scheduled apply needs a future time within 90 days');
    } else {
      add('Apply mode', ['AUTO', 'MANUAL'].includes(c.applyMode), c.applyMode);
    }
    // duplicate open request
    const dup = await this.tenantContext.withTenantContext(c.tenantId, client =>
      client.query(
        `SELECT id FROM certificate_requests WHERE common_name = $1 AND status IN ('PENDING_ASSIGNMENT', 'PENDING_APPROVAL', 'APPROVED', 'ISSUING') LIMIT 1`,
        [c.names[0]],
      ),
    );
    add('No open request for the same name', !dup.rows[0], dup.rows[0] ? `Request ${dup.rows[0].id} is still open` : 'OK');
    // CAA (public CAs only)
    const caaDomains = c.issuerInfo?.caaDomains;
    if (newIssue && caaDomains?.length) {
      for (const n of c.names.filter(x => !isInternalName(x))) {
        const r = await caaAllows(baseName(n), caaDomains, isWildcard(n));
        add(`CAA ${n}`, r.allowed, r.detail, r.allowed || r.definitive ? 'BLOCK' : 'WARN');
      }
    }
    const blocked = checks.filter(x => !x.passed && x.severity === 'BLOCK');
    if (blocked.length) {
      throw new BadRequestException({ message: `Policy check failed: ${blocked.map(b => `${b.name}: ${b.detail}`).join('; ')}`, policy: { passed: false, checks } });
    }
    return checks;
  }

  private async resolveProduct(client: any, tenantId: string, names: string[], requestedProductId: string | undefined, actor: Actor | null) {
    const entries = (await client.query(`SELECT * FROM domain_entries`)).rows as any[];
    const productIds = new Set<string | null>();
    const unknown: string[] = [];
    for (const n of names.map(baseName)) {
      const match = entries
        .filter(e => n === e.name || n.endsWith('.' + e.name))
        .sort((a, b) => b.name.length - a.name.length)[0];
      if (!match) unknown.push(n);
      else productIds.add(match.status === 'ASSIGNED' ? match.product_id : null);
    }
    for (const n of unknown) {
      await client.query(
        `INSERT INTO domain_entries (tenant_id, name, status, auto_created) VALUES ($1, $2, 'UNASSIGNED', true) ON CONFLICT (tenant_id, name) DO NOTHING`,
        [tenantId, n],
      );
      productIds.add(null);
    }
    const assigned = [...productIds].filter(Boolean) as string[];
    if (assigned.length > 1) throw new BadRequestException('The names belong to different products; request them separately');
    let productId: string | null = assigned[0] ?? null;
    const hasUnassigned = productIds.has(null);
    if (requestedProductId && productId && requestedProductId !== productId) {
      throw new BadRequestException('These names belong to another product');
    }
    // A Tenant Admin may assign new names directly while requesting.
    if (hasUnassigned && requestedProductId && actor && (actor.role === Role.TENANT_ADMIN || actor.role === Role.SUPER_ADMIN)) {
      const p = (await client.query(`SELECT id FROM products WHERE id = $1`, [requestedProductId])).rows[0];
      if (!p) throw new NotFoundException('Product not found');
      await client.query(
        `UPDATE domain_entries SET product_id = $1, status = 'ASSIGNED' WHERE status = 'UNASSIGNED' AND name = ANY($2::text[])`,
        [requestedProductId, names.map(baseName)],
      );
      return { productId: requestedProductId, needsAssignment: false };
    }
    if (hasUnassigned) productId = null;
    return { productId, needsAssignment: hasUnassigned };
  }

  private async insertPlacements(client: any, tenantId: string, certificateId: string, placements: PlacementInput[]) {
    const out: any[] = [];
    for (const p of placements) {
      const overrides: Record<string, unknown> = {};
      for (const k of PLACEMENT_TARGET_FIELDS) {
        if (p[k] !== undefined && p[k] !== '') overrides[k] = p[k];
      }
      const res = await client.query(
        `INSERT INTO certificate_placements (tenant_id, certificate_id, label, gateway_id, profile, overrides)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [tenantId, certificateId, p.label.trim().toUpperCase(), p.gatewayId, (p.profile || 'NGINX').toUpperCase(), JSON.stringify(overrides)],
      );
      out.push(res.rows[0]);
    }
    return out;
  }

  private async insertRequest(
    client: any,
    tenantId: string,
    r: {
      certificateId: string; requestType: string; certType: string; cn: string; names: string[]; keyAlgorithm: string; issuer: string;
      routing: { productId: string | null; needsAssignment: boolean }; estimatedCostCents: number | null; applyMode: string;
      applyAt?: string; justification?: string; actor: Actor; checks: PolicyCheck[];
    },
  ): Promise<string> {
    const product = r.routing.productId ? (await client.query(`SELECT * FROM products WHERE id = $1`, [r.routing.productId])).rows[0] : null;
    // Free renewals follow the product setting; a renewal that costs money always waits for a person.
    const auto = !r.routing.needsAssignment && r.requestType === 'RENEWAL' && (product?.auto_approve_renewals ?? true) && isFreeOrder(r.estimatedCostCents);
    const status = r.routing.needsAssignment ? 'PENDING_ASSIGNMENT' : auto ? 'APPROVED' : 'PENDING_APPROVAL';
    const checks = r.checks;
    const res = await client.query(
      `INSERT INTO certificate_requests (tenant_id, certificate_id, request_type, cert_type, common_name, sans, key_algorithm, issuer,
                                         product_id, status, approvals_required, policy_result, estimated_cost_cents, apply_mode, apply_at,
                                         justification, requested_by, requested_by_email, decided_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text, $11, $12, $13, $14, $15, $16, $17, $18, CASE WHEN $10::text = 'APPROVED' THEN NOW() END)
       RETURNING id`,
      [tenantId, r.certificateId, r.requestType, r.certType, r.cn, r.names.filter(n => n !== r.cn), r.keyAlgorithm, r.issuer,
       r.routing.productId, status, product?.approvals_required ?? 1, JSON.stringify({ passed: true, checks }), r.estimatedCostCents,
       r.applyMode, r.applyMode === 'SCHEDULED' ? r.applyAt : null, r.justification ?? null, r.actor.id || null, r.actor.email ?? null],
    );
    const id = res.rows[0].id;
    // The caller queues procurement after the transaction commits.
    if (auto) await this.recordAutoApproval(client, tenantId, id);
    return id;
  }

  private recordAutoApproval(client: any, tenantId: string, id: string) {
    return client.query(
      `INSERT INTO certificate_request_approvals (tenant_id, request_id, approver_id, approver_email, decision, comment)
       VALUES ($1, $2, NULL, 'system', 'AUTO', 'Renewal auto-approved by product policy')`,
      [tenantId, id],
    );
  }

  // ------------------------------------------------------------------ notices to approvers
  /**
   * Tells the people who can decide (in the app and by email) that a request is waiting.
   * Paid requests also get an early balance warning for the admins. Never fails the caller.
   */
  async announceApproval(tenantId: string, requestId: string, reminder?: { daysLeft: number }): Promise<void> {
    try {
      const data = await this.tenantContext.withTenantContext(tenantId, async client => {
        const r = (
          await client.query(
            `SELECT r.*, p.name AS product_name, p.budget_cents, c.not_after
               FROM certificate_requests r LEFT JOIN products p ON p.id = r.product_id LEFT JOIN certificates c ON c.id = r.certificate_id
              WHERE r.id = $1`,
            [requestId],
          )
        ).rows[0];
        if (!r || r.status !== 'PENDING_APPROVAL') return null;
        const approvers = r.product_id ? await this.approversOf(client, r.product_id) : [];
        return { r, approvers };
      });
      if (!data) return;
      const { r, approvers } = data;
      const admins = await this.notifications.tenantAdmins(tenantId);
      let people: Recipient[] = approvers.filter((a: any) => a.userId !== r.requested_by).map((a: any) => ({ userId: a.userId, email: a.email }));
      if (!people.length) people = admins.filter(a => a.userId !== r.requested_by);
      if (!people.length) people = admins;
      if (reminder && reminder.daysLeft <= 7) people = [...people, ...admins];

      const cents = r.estimated_cost_cents === null ? null : Number(r.estimated_cost_cents);
      const cost = cents === null ? 'unknown (paid CA)' : cents === 0 ? 'free' : `$${(cents / 100).toFixed(2)}`;
      const expires = r.not_after ? new Date(r.not_after).toUTCString().replace(/ \d\d:\d\d:\d\d GMT$/, '') : null;
      const isRenewal = r.request_type === 'RENEWAL';
      const portal = (process.env.PORTAL_URL || 'http://localhost:3000').replace(/\/$/, '');
      const what = isRenewal ? 'Renewal' : 'Certificate request';
      const title = reminder
        ? `Reminder: ${what.toLowerCase()} for ${r.common_name} still needs approval (${reminder.daysLeft} day${reminder.daysLeft === 1 ? '' : 's'} left)`
        : `Approval needed: ${what.toLowerCase()} for ${r.common_name}`;
      const lines = [
        `${what} for ${r.common_name} is waiting for your approval.`,
        '',
        `Product: ${r.product_name || 'not assigned'}`,
        `Issuer: ${r.issuer === 'INTERNAL' ? 'internal CA' : 'external CA'}`,
        `Estimated cost: ${cost}`,
        ...(r.budget_cents !== null && r.budget_cents !== undefined ? [`Product budget: $${(Number(r.budget_cents) / 100).toFixed(2)}`] : []),
        ...(expires ? [`Current certificate expires: ${expires}`] : []),
        '',
        'Nothing is ordered or paid until you approve.',
        `Open the Approval inbox: ${portal}`,
      ];
      await this.notifications.notify(tenantId, people, {
        kind: reminder ? 'APPROVAL_REMINDER' : 'APPROVAL_NEEDED',
        title,
        body: `Estimated cost: ${cost}.${expires ? ' Expires ' + expires + '.' : ''} Nothing is ordered until you approve.`,
        linkTab: 'requests',
        requestId,
        dedupeKey: reminder ? `reminder:${requestId}:${reminderLevel(reminder.daysLeft)}` : `approval:${requestId}`,
        emailText: lines.join('\n'),
      });

      // Paid and prepaid: warn the admins now if the balance would not cover the order.
      if (cents === null || cents > 0) {
        const names = unique([r.common_name, ...(r.sans || [])]);
        const bal = await this.issuerOrders.balanceStatus(tenantId, r.issuer, names).catch(() => null);
        if (bal && bal.balanceCents < bal.neededCents) {
          const day = new Date().toISOString().slice(0, 10);
          const need = `$${(bal.neededCents / 100).toFixed(2)}`;
          const have = `$${(bal.balanceCents / 100).toFixed(2)}`;
          await this.notifications.notify(tenantId, admins, {
            kind: 'LOW_BALANCE',
            title: `Low ${bal.provider} balance for the ${what.toLowerCase()} of ${r.common_name}`,
            body: `Balance ${have}, needed ${need}. Top up before the request is approved.`,
            linkTab: 'requests',
            requestId,
            dedupeKey: `low-balance:${requestId}:${day}`,
            emailText: `The ${bal.provider} account balance (${have}) is lower than the estimated cost (${need}) of the ${what.toLowerCase()} for ${r.common_name}.\nTop up the balance before the request is approved, or the order will fail.\n${portal}`,
          });
        }
      }
      if (!reminder && isRenewal && r.not_after) {
        const lvl = reminderLevel(daysUntil(r.not_after));
        if (lvl !== null) {
          await this.tenantContext.withTenantContext(tenantId, c => c.query(`UPDATE certificate_requests SET last_reminder_days = $2 WHERE id = $1`, [requestId, lvl]));
        }
      }
    } catch (e: any) {
      this.logger.warn(`Could not announce request ${requestId}: ${e.message}`);
    }
  }

  /** Tells the person who asked that their request was approved or rejected (bell and email). Never fails the caller. */
  async announceDecision(tenantId: string, requestId: string, decision: 'APPROVED' | 'REJECTED', comment?: string): Promise<void> {
    try {
      const r = (await this.tenantContext.withTenantContext(tenantId, c => c.query(`SELECT * FROM certificate_requests WHERE id = $1`, [requestId]))).rows[0];
      if (!r?.requested_by) return;
      const portal = (process.env.PORTAL_URL || 'http://localhost:3000').replace(/\/$/, '');
      const approved = decision === 'APPROVED';
      const next = approved
        ? r.apply_mode === 'MANUAL'
          ? 'CertFlow is ordering it now. When it is issued, a Cert Manager will be asked to deploy it.'
          : 'CertFlow is ordering it now and will deploy it when it is issued.'
        : `Reason: ${comment || 'none given'}`;
      const title = approved ? `Approved: ${r.common_name}` : `Rejected: ${r.common_name}`;
      await this.notifications.notify(tenantId, [{ userId: r.requested_by, email: r.requested_by_email || '' }], {
        kind: 'REQUEST_DECIDED', title, body: next, linkTab: 'requests', requestId,
        dedupeKey: `decided:${requestId}:${decision}`,
        emailText: `Your request for ${r.common_name} was ${approved ? 'approved' : 'rejected'}.\n${next}\n${portal}`,
      });
    } catch (e: any) {
      this.logger.warn(`Could not announce decision for ${requestId}: ${e.message}`);
    }
  }

  /** Daily: reminds approvers (and later the admins) of renewals that still wait for approval. */
  async sendApprovalReminders(): Promise<number> {
    const rows = await this.tenantContext.withSystemContext(async c =>
      (
        await c.query(
          `SELECT r.id, r.tenant_id, r.last_reminder_days, c.not_after FROM certificate_requests r
             JOIN certificates c ON c.id = r.certificate_id
            WHERE r.status = 'PENDING_APPROVAL' AND r.request_type = 'RENEWAL' AND c.not_after IS NOT NULL`,
        )
      ).rows,
    );
    let sent = 0;
    for (const r of rows) {
      const daysLeft = daysUntil(r.not_after);
      const lvl = reminderLevel(daysLeft);
      if (lvl === null || (r.last_reminder_days !== null && r.last_reminder_days <= lvl)) continue;
      await this.tenantContext.withTenantContext(r.tenant_id, c => c.query(`UPDATE certificate_requests SET last_reminder_days = $2 WHERE id = $1`, [r.id, lvl]));
      await this.announceApproval(r.tenant_id, r.id, { daysLeft: Math.max(daysLeft, 0) });
      sent++;
    }
    return sent;
  }

  // ------------------------------------------------------------------ bulk decisions
  /** Approves several requests one by one. Every request still goes through the normal rules. */
  async bulkApprove(tenantId: string, ids: string[], actor: Actor, comment?: string) {
    const approved: string[] = [];
    const failed: { id: string; reason: string }[] = [];
    for (const id of [...new Set(ids)].slice(0, 100)) {
      try {
        await this.approve(tenantId, id, actor, comment);
        approved.push(id);
      } catch (e: any) {
        failed.push({ id, reason: e?.message || 'Could not approve' });
      }
    }
    return { approved, failed };
  }

  async queueProcure(tenantId: string, requestId: string) {
    await this.jobs.send(QUEUE_CERT_PROCURE, { tenantId, requestId }, { singletonKey: requestId });
  }

  private async lockRequest(client: any, id: string) {
    const r = (await client.query(`SELECT * FROM certificate_requests WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!r) throw new NotFoundException('Request not found');
    return r;
  }

  /** Cert Creators and Approvers only see requests of products they belong to (and their own). */
  private productScoped(actor: Actor) {
    return (PRODUCT_SCOPED_ROLES as string[]).includes(String(actor?.role));
  }

  private async approversOf(client: any, productId: string) {
    const rows = (
      await client.query(
        `SELECT pm.user_id, pm.role, u.email, u.first_name, u.last_name FROM product_members pm
           JOIN users u ON u.id = pm.user_id WHERE pm.product_id = $1 AND pm.role IN ('OWNER', 'APPROVER') AND u.status = 'ACTIVE' ORDER BY pm.role DESC, u.email`,
        [productId],
      )
    ).rows;
    return rows.map((m: any) => ({ userId: m.user_id, email: m.email, name: `${m.first_name} ${m.last_name}`.trim(), role: m.role }));
  }

  /** Tenant setting (off by default): lets an approver decide a request they raised themselves. */
  private async selfApprovalAllowed(client: any): Promise<boolean> {
    try {
      const row = (await client.query(`SELECT crypto_policies FROM tenant_settings LIMIT 1`)).rows[0];
      const p = typeof row?.crypto_policies === 'string' ? JSON.parse(row.crypto_policies) : row?.crypto_policies;
      return p?.allowSelfApproval === true;
    } catch {
      return false;
    }
  }

  private async canDecide(client: any, r: any, actor: Actor): Promise<boolean> {
    if (r.status !== 'PENDING_APPROVAL' || !actor?.id) return false;
    if (r.requested_by === actor.id && !(await this.selfApprovalAllowed(client))) return false;
    const done = await client.query(`SELECT 1 FROM certificate_request_approvals WHERE request_id = $1 AND approver_id = $2`, [r.id, actor.id]);
    if (done.rows[0]) return false;
    const approvers = r.product_id ? await this.approversOf(client, r.product_id) : [];
    if (approvers.length) return approvers.some((a: any) => a.userId === actor.id);
    // No approvers configured: Tenant Admins decide.
    return actor.role === Role.TENANT_ADMIN || actor.role === Role.SUPER_ADMIN;
  }

  private async assertCanDecide(client: any, r: any, actor: Actor) {
    if (r.requested_by === actor.id && !(await this.selfApprovalAllowed(client))) {
      throw new ForbiddenException('You cannot approve or reject your own request. A Tenant Admin can allow this under Products & domains.');
    }
    if (!(await this.canDecide(client, r, actor))) throw new ForbiddenException('You are not an approver for this request, or you already decided');
  }

  private async dropPlaceholderCertificate(client: any, req: any) {
    if (req.certificate_id && (req.request_type === 'NEW' || req.request_type === 'IMPORT')) {
      await client.query(`DELETE FROM certificates WHERE id = $1 AND status = 'PENDING_APPROVAL'`, [req.certificate_id]);
    }
  }

  private async issuerProvider(tenantId: string, issuer: string): Promise<string | null> {
    if (issuer === 'INTERNAL') return null;
    if (!/^[0-9a-f-]{36}$/i.test(issuer)) throw new BadRequestException(`issuer must be 'INTERNAL' or a CA integration id`);
    const row = await this.tenantContext.withTenantContext(tenantId, client =>
      client.query(`SELECT provider FROM ca_integrations WHERE id = $1`, [issuer]),
    );
    if (!row.rows[0]) throw new BadRequestException('CA integration not found');
    return row.rows[0].provider;
  }

  private mapSummary(r: any, canDecide: boolean): CertificateRequestSummary {
    return {
      id: r.id, requestType: r.request_type, certType: r.cert_type, commonName: r.common_name, sans: r.sans || [],
      keyAlgorithm: r.key_algorithm, issuer: r.issuer, productId: r.product_id, productName: r.product_name ?? null, status: r.status,
      approvalsRequired: r.approvals_required, approvalsReceived: Number(r.approvals || 0),
      estimatedCostCents: r.estimated_cost_cents === null ? null : Number(r.estimated_cost_cents), applyMode: r.apply_mode,
      applyAt: iso(r.apply_at), requestedByEmail: r.requested_by_email, certificateId: r.certificate_id, errorMessage: r.error_message,
      createdAt: iso(r.created_at)!, canDecide,
    };
  }

  private audit(tenantId: string, actor: Actor, action: AuditAction, id: string, metadata: Record<string, unknown>) {
    return this.auditLogs.log(tenantId, {
      actorType: AuditActorType.USER, actorId: actor?.id || 'system', actorEmail: actor?.email, action,
      resourceType: 'CERTIFICATE_REQUEST', resourceId: id, metadata,
    });
  }
}

const unique = <T>(a: T[]) => [...new Set(a)];
const iso = (v: any) => (v ? new Date(v).toISOString() : null);

export function splitPem(pem: string): string[] {
  return (pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || []).map(s => s.trim());
}

function certNames(c: crypto.X509Certificate): string[] {
  const cn = /CN=([^\n,]+)/.exec(c.subject)?.[1]?.trim();
  const sans = (c.subjectAltName || '').split(',').map(s => s.trim()).filter(s => s.startsWith('DNS:')).map(s => s.slice(4));
  return unique([cn, ...sans].filter(Boolean).map(n => normalizeName(n!)));
}

function issuerCn(c: crypto.X509Certificate): string {
  return /CN=([^\n,]+)/.exec(c.issuer)?.[1]?.trim() || c.issuer.split('\n')[0] || 'Unknown';
}

function keyAlgorithmOf(k: crypto.KeyObject): string {
  const d = k.asymmetricKeyDetails || {};
  if (k.asymmetricKeyType === 'rsa') return d.modulusLength && d.modulusLength >= 4096 ? 'RSA_4096' : 'RSA_2048';
  if (k.asymmetricKeyType === 'ec') return d.namedCurve === 'secp384r1' ? 'ECDSA_P384' : 'ECDSA_P256';
  throw new BadRequestException('Only RSA and ECDSA keys are supported');
}

/**
 * Apply schedule for a renewal. A request that was installed in a maintenance
 * window keeps that window: the same weekday and time (UTC) as the original
 * apply time, at the next occurrence. If the weekly slot would come later than
 * one day before expiry, the next daily slot at that time is used; if even that
 * is too late, the renewal installs at once so the certificate does not lapse.
 */
export function renewalSchedule(
  last: { apply_mode: string; apply_at?: Date | string | null },
  notAfter: Date | string | null,
  now = new Date(),
): { applyMode: 'AUTO' | 'MANUAL' | 'SCHEDULED'; applyAt?: string } {
  if (last.apply_mode !== 'SCHEDULED') return { applyMode: last.apply_mode as 'AUTO' | 'MANUAL' };
  const original = last.apply_at ? new Date(last.apply_at) : null;
  if (!original || Number.isNaN(original.getTime())) return { applyMode: 'AUTO' };
  const deadline = notAfter ? new Date(notAfter).getTime() - 86_400_000 : Infinity;
  const atTime = (d: Date) => {
    const x = new Date(d);
    x.setUTCHours(original.getUTCHours(), original.getUTCMinutes(), 0, 0);
    return x;
  };
  // Leave at least 15 minutes so the job is queued before the window opens.
  const earliest = now.getTime() + 15 * 60_000;
  const weekly = atTime(now);
  weekly.setUTCDate(weekly.getUTCDate() + ((original.getUTCDay() - weekly.getUTCDay() + 7) % 7));
  if (weekly.getTime() < earliest) weekly.setUTCDate(weekly.getUTCDate() + 7);
  if (weekly.getTime() <= deadline) return { applyMode: 'SCHEDULED', applyAt: weekly.toISOString() };
  const daily = atTime(now);
  if (daily.getTime() < earliest) daily.setUTCDate(daily.getUTCDate() + 1);
  if (daily.getTime() <= deadline) return { applyMode: 'SCHEDULED', applyAt: daily.toISOString() };
  return { applyMode: 'AUTO' };
}
