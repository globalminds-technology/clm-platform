import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import * as crypto from 'crypto';
import { AuditActorType, AuditAction, GatewayJobType, Permission, ROLE_PERMISSIONS } from '@clm/shared-types';
import { NotificationsService } from '../notifications/notifications.service';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { JobsService } from '../../shared/jobs/jobs.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { CaDriverService, CaPendingVerificationError } from '../certificates/ca-driver.service';
import { GatewayJobsService, defaultInstallPaths, type FinishedPlacementJob } from '../gateways/gateway-jobs.service';
import { CertificateRequestsService } from './requests.service';
import { IssuerOrdersService, type IssuedCertificate } from '../issuance/issuer-orders.service';
import { certificateFitsCsr } from '../certificates/renewal-csr';
import { wrapKeyForSubstation } from './key-wrap';

export const QUEUE_PLACEMENT_ISSUE = 'placement-issue';
/** One slow CA must not hold up the others: orders run side by side. */
const ISSUE_WORKERS = 5;
type IssueJob = { tenantId: string; placementId?: string; requestId?: string };
type Actor = { id?: string; email?: string };

/** Where each web server usually listens for HTTPS; a placement's verifyPort overrides it. */
const LOCAL_HTTPS_PORT: Record<string, number> = { NGINX: 443, APACHE: 443, HAPROXY: 443, TOMCAT: 8443 };

/**
 * Procurement and apply, per placement:
 *   NEW/RENEWAL: GENERATE_CSR on the placement's substation -> issue (internal CA or CA
 *                integration) -> apply
 *   IMPORT:      IMPORT_KEY (key encrypted for that substation) -> apply
 *   apply:       AUTO = install now, SCHEDULED = install job held until apply_at,
 *                MANUAL = wait for the Apply button
 * INSTALL_CERT results mark the placement DEPLOYED with the fingerprint the host reports.
 */
@Injectable()
export class PlacementsService implements OnModuleInit {
  private readonly logger = new Logger(PlacementsService.name);

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly jobs: JobsService,
    private readonly auditLogs: AuditLogsService,
    private readonly gatewayJobs: GatewayJobsService,
    private readonly caDriver: CaDriverService,
    private readonly requests: CertificateRequestsService,
    private readonly issuerOrders: IssuerOrdersService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.requests.setProcureHandler((t, r) => this.procure(t, r));
    this.gatewayJobs.onPlacementJobFinished(job => this.onJobFinished(job));
    this.issuerOrders.onIssued(async e => {
      if (e.placementId) {
        const p = await this.loadPlacement(e.tenantId, e.placementId);
        if (p?.status === 'ISSUING') await this.completeIssue(e.tenantId, e.placementId, e.cert);
      } else if (await this.hasIssuingRequest(e.tenantId, e.certificateId)) {
        await this.completeCertificateOnly(e.tenantId, e.certificateId, e.cert);
      }
    });
    this.issuerOrders.onFailed(async e => {
      if (!(await this.hasIssuingRequest(e.tenantId, e.certificateId))) return; // e.g. an ACME order
      const reqId = (await this.tenantContext.withTenantContext(e.tenantId, c =>
        c.query(`SELECT id FROM certificate_requests WHERE certificate_id = $1 AND status = 'ISSUING' ORDER BY created_at DESC LIMIT 1`, [e.certificateId]),
      )).rows[0]?.id ?? null;
      if (e.placementId) await this.failPlacement(e.tenantId, e.placementId, `Issuer order failed: ${e.error}`, reqId);
      else if (reqId) {
        await this.tenantContext.withTenantContext(e.tenantId, c =>
          c.query(`UPDATE certificate_requests SET status = 'FAILED', error_message = $2, updated_at = NOW() WHERE id = $1`, [reqId, e.error.slice(0, 1000)]),
        );
      }
    });
    this.jobs.register<IssueJob>({
      name: QUEUE_PLACEMENT_ISSUE,
      workers: ISSUE_WORKERS,
      retryLimit: 5,
      retryDelaySeconds: 120,
      retryBackoff: true,
      expireInSeconds: 1800,
      handler: async ({ data, retryCount, retryLimit }) =>
        data.placementId ? this.issue(data.tenantId, data.placementId, retryCount >= (retryLimit ?? 5)) : this.issueRequest(data.tenantId, data.requestId!),
    });
  }

  // ------------------------------------------------------------------ procure
  async procure(tenantId: string, requestId: string) {
    const ctx = await this.tenantContext.withTenantContext(tenantId, async client => {
      const req = (await client.query(`SELECT * FROM certificate_requests WHERE id = $1 FOR UPDATE`, [requestId])).rows[0];
      if (!req || !['APPROVED', 'ISSUING'].includes(req.status)) return null;
      await client.query(`UPDATE certificate_requests SET status = 'ISSUING', updated_at = NOW() WHERE id = $1`, [requestId]);
      const placements = (
        await client.query(`SELECT * FROM certificate_placements WHERE certificate_id = $1 ORDER BY label`, [req.certificate_id])
      ).rows;
      return { req, placements };
    });
    if (!ctx) return;
    const { req, placements } = ctx;
    const names = [req.common_name, ...(req.sans || [])];
    if (!placements.length && req.request_type === 'IMPORT') {
      // No target: the certificate is already stored, CertFlow only tracks it.
      await this.tenantContext.withTenantContext(tenantId, async c => {
        await c.query(`UPDATE certificates SET status = 'ACTIVE', updated_at = NOW() WHERE id = $1`, [req.certificate_id]);
        await c.query(`UPDATE certificate_requests SET status = 'ISSUED', updated_at = NOW() WHERE id = $1`, [requestId]);
      });
      return;
    }
    if (!placements.length) {
      // The key is in the cloud, or with the owner who gave a CSR: one order for the certificate itself.
      // Outside CAs can take minutes, so they get their own job; the internal CA answers at once.
      if (req.issuer === 'INTERNAL') await this.issueCertificateOnly(tenantId, req, names);
      else await this.jobs.send<IssueJob>(QUEUE_PLACEMENT_ISSUE, { tenantId, requestId }, { singletonKey: `request:${requestId}` });
      return;
    }
    const custody = req.request_type === 'IMPORT' ? 'CSR' : (await this.issuerOrders.describe(tenantId, req.issuer)).custody;
    for (const p of placements) {
      if (custody === 'CLOUD_EXPORTABLE' && p.gateway_id) {
        // The key is created by the cloud issuer and encrypted for this substation on export.
        await this.setPlacement(tenantId, p.id, { status: 'ISSUING', error_message: null });
        await this.jobs.send(QUEUE_PLACEMENT_ISSUE, { tenantId, placementId: p.id }, { singletonKey: `${p.id}:cloud:${requestId}` });
        continue;
      }
      try {
        await this.procurePlacement(tenantId, requestId, req, p, names);
      } catch (err) {
        // Same idempotency key: this placement was already started by an earlier attempt.
        if (!(err instanceof ConflictException)) throw err;
      }
    }
  }

  private async procurePlacement(tenantId: string, requestId: string, req: any, p: any, names: string[]) {
    {
      if (!p.gateway_id) {
        await this.failPlacement(tenantId, p.id, 'Substation was removed', requestId);
        return;
      }
      if (req.request_type === 'IMPORT') {
        if (!p.wrapped_key) return; // already imported
        const job = await this.gatewayJobs.createJob(tenantId, {
          gatewayId: p.gateway_id,
          type: GatewayJobType.IMPORT_KEY,
          payload: p.wrapped_key,
          idempotencyKey: `import-${requestId}-${p.id}`,
          certificateId: req.certificate_id,
          placementId: p.id,
          requestId,
          actor: { email: 'workflow' },
        });
        await this.setPlacement(tenantId, p.id, { status: 'KEY_PENDING', last_job_id: job.id, error_message: null });
      } else {
        const keyId = `cf-${p.id.slice(0, 8)}-${crypto.randomBytes(6).toString('hex')}`;
        const job = await this.gatewayJobs.createJob(tenantId, {
          gatewayId: p.gateway_id,
          type: GatewayJobType.GENERATE_CSR,
          payload: { keyId, algorithm: req.key_algorithm, commonName: req.common_name, sans: names },
          idempotencyKey: `csr-${requestId}-${p.id}`,
          certificateId: req.certificate_id,
          placementId: p.id,
          requestId,
          actor: { email: 'workflow' },
        });
        // If the job already existed (retry), keep the key id it carries.
        await this.setPlacement(tenantId, p.id, { status: 'KEY_PENDING', pending_key_id: keyId, last_job_id: job.id, error_message: null });
      }
    }
  }

  // ------------------------------------------------------------------ job results
  async onJobFinished(job: FinishedPlacementJob) {
    const { tenant_id: tenantId, placement_id: placementId } = job;
    if (job.status !== 'COMPLETED') {
      const what = job.type === GatewayJobType.INSTALL_CERT ? 'Install' : job.type === GatewayJobType.IMPORT_KEY ? 'Key import' : 'Key generation';
      const failRequest = job.type !== GatewayJobType.INSTALL_CERT;
      await this.failPlacement(tenantId, placementId, `${what} ${job.status.toLowerCase()}: ${job.error_message || 'no detail'}`, failRequest ? job.request_id : null);
      return;
    }
    const r = job.result || {};
    if (job.type === GatewayJobType.GENERATE_CSR) {
      const p = await this.loadPlacement(tenantId, placementId);
      if (!p || r.keyId !== p.pending_key_id || !String(r.csrPem || '').includes('CERTIFICATE REQUEST')) {
        await this.failPlacement(tenantId, placementId, 'Substation returned an unexpected CSR result', job.request_id);
        return;
      }
      await this.setPlacement(tenantId, placementId, { csr_pem: r.csrPem, status: 'ISSUING' });
      await this.jobs.send(QUEUE_PLACEMENT_ISSUE, { tenantId, placementId }, { singletonKey: `${placementId}:${r.keyId}` });
    } else if (job.type === GatewayJobType.IMPORT_KEY) {
      await this.setPlacement(tenantId, placementId, { status: 'ISSUED', wrapped_key: null });
      await this.afterIssued(tenantId, placementId);
    } else if (job.type === GatewayJobType.INSTALL_CERT) {
      const p = await this.loadPlacement(tenantId, placementId);
      const reported = String(r.fingerprintSha256 || '').toLowerCase().replace(/:/g, '');
      if (p && p.fingerprint_sha256 && reported && reported !== p.fingerprint_sha256) {
        await this.failPlacement(tenantId, placementId, `Host reports fingerprint ${reported}, expected ${p.fingerprint_sha256}`, null);
        return;
      }
      await this.setPlacement(tenantId, placementId, {
        status: 'DEPLOYED', deployed_fingerprint: reported || p?.fingerprint_sha256, deployed_at: new Date(), error_message: null,
        verified_at: r.verified === true ? new Date() : null,
        verify_note: r.verified === true ? null : String(r.verifyNote || '').slice(0, 500) || null,
        web_server_note: String(r.webServerNote || '').slice(0, 500) || null,
      });
      await this.tenantContext.withTenantContext(tenantId, c =>
        c.query(`UPDATE certificates SET last_deployed_at = NOW(), status = CASE WHEN status = 'PENDING_DEPLOYMENT' THEN 'ACTIVE' ELSE status END WHERE id = $1`, [p?.certificate_id]),
      );
      await this.auditLogs.log(tenantId, {
        actorType: AuditActorType.SYSTEM, actorId: 'workflow', action: AuditAction.CERT_DEPLOYED, resourceType: 'CERTIFICATE',
        resourceId: p?.certificate_id, metadata: { placement: p?.label, gatewayId: job.gateway_id, fingerprint: reported, jobId: job.id },
      });
    }
  }

  // ------------------------------------------------------------------ issue
  async issue(tenantId: string, placementId: string, finalAttempt = false) {
    const p = await this.loadPlacement(tenantId, placementId);
    if (!p || p.status !== 'ISSUING') return;
    const req = await this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT * FROM certificate_requests WHERE certificate_id = $1 AND status = 'ISSUING' ORDER BY created_at DESC LIMIT 1`, [p.certificate_id])).rows[0],
    );
    if (!req) return;
    const custody = (await this.issuerOrders.describe(tenantId, req.issuer)).custody;
    if (custody === 'CSR' && !p.csr_pem) return;
    const names = [req.common_name, ...(req.sans || [])];
    let out: IssuedCertificate | null;
    const release = await this.takeTurn(tenantId, req.common_name);
    try {
      if (req.issuer === 'INTERNAL') {
        const s = await this.caDriver.issueInternal(tenantId, p.csr_pem, names);
        out = { ...s, issuedBy: 'CertFlow Internal CA', purchasedFrom: 'INTERNAL', provider: 'INTERNAL' };
      } else {
        out = await this.issuerOrders.order(tenantId, {
          placementId, certificateId: p.certificate_id, issuer: req.issuer, names, csrPem: custody === 'CSR' ? p.csr_pem : undefined, keyAlgorithm: req.key_algorithm,
        });
        if (!out) {
          await this.setPlacement(tenantId, placementId, { error_message: 'Waiting for domain validation / the CA (see DNS records)' });
          return;
        }
      }
    } catch (err: any) {
      if (err instanceof CaPendingVerificationError) {
        await this.setPlacement(tenantId, placementId, { error_message: `Waiting for CA: ${err.message}` });
        throw err; // retried with backoff
      }
      if (finalAttempt || err?.status === 400) await this.failPlacement(tenantId, placementId, `Issuance failed: ${err.message}`, req.id);
      else await this.setPlacement(tenantId, placementId, { error_message: `Issuance attempt failed: ${err.message}` });
      if (err?.status === 400) return; // policy/balance/CAA: retrying will not help
      throw err;
    } finally {
      release();
    }
    await this.completeIssue(tenantId, placementId, out, req);
  }

  /** Stores an issued certificate on a placement (from issue() or the issuer-order poller). */
  async completeIssue(tenantId: string, placementId: string, out: IssuedCertificate, reqRow?: any) {
    const p = await this.loadPlacement(tenantId, placementId);
    if (!p) return;
    const req = reqRow ?? (await this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT * FROM certificate_requests WHERE certificate_id = $1 AND status = 'ISSUING' ORDER BY created_at DESC LIMIT 1`, [p.certificate_id])).rows[0],
    ));
    if (!req) return;
    const fingerprint = out.fingerprintSha256;
    let keyId: string = p.pending_key_id;
    let wrapped: string | null = null;
    if (out.privateKeyPem) {
      // Cloud-exported key: encrypt it for this substation at once; the plaintext is dropped here.
      const kek = (await this.tenantContext.withTenantContext(tenantId, c => c.query(`SELECT kek_public_key FROM gateways WHERE id = $1`, [p.gateway_id]))).rows[0]?.kek_public_key;
      if (!kek) {
        await this.failPlacement(tenantId, placementId, 'Substation has not reported its key-encryption key; cannot deliver the cloud-issued key', req.id);
        return;
      }
      keyId = `cl-${p.id.slice(0, 8)}-${crypto.randomBytes(6).toString('hex')}`;
      wrapped = JSON.stringify(wrapKeyForSubstation(out.privateKeyPem, kek, p.gateway_id, keyId));
      out.privateKeyPem = undefined;
    }
    await this.tenantContext.withTenantContext(tenantId, async c => {
      await c.query(
        `UPDATE certificate_placements SET certificate_pem = $2, chain_pem = $3, fingerprint_sha256 = $4, not_after = $5,
                key_id = $6, pending_key_id = NULL, wrapped_key = $7::jsonb, status = $8, error_message = NULL, updated_at = NOW()
          WHERE id = $1`,
        [placementId, out.certificatePem, out.chainPem ?? null, fingerprint, new Date(out.notAfter), keyId, wrapped, wrapped ? 'KEY_PENDING' : 'ISSUED'],
      );
      // The certificate record mirrors the first placement; each placement has its own key/cert.
      await c.query(
        `UPDATE certificates SET certificate_pem = $2, chain_pem = $3, fingerprint_sha256 = $4, serial_number = $5, not_before = $6,
                not_after = $7, issuer = $8, issued_by = $8, purchased_from = $11, status = 'PENDING_DEPLOYMENT', key_gateway_id = $9, key_id = $10, updated_at = NOW()
          WHERE id = $1 AND (not_after IS NULL OR not_after <= $7)`,
        [p.certificate_id, out.certificatePem, out.chainPem ?? null, fingerprint, out.serialNumber, new Date(out.notBefore),
         new Date(out.notAfter), out.issuedBy, p.gateway_id, keyId, out.purchasedFrom],
      );
      if (out.resourceId) await this.recordLocation(c, tenantId, p.certificate_id, out);
    });
    await this.auditLogs.log(tenantId, {
      actorType: AuditActorType.SYSTEM, actorId: 'workflow', action: req.request_type === 'RENEWAL' ? AuditAction.CERT_RENEWED : AuditAction.CERT_ISSUED,
      resourceType: 'CERTIFICATE', resourceId: p.certificate_id,
      metadata: { placement: p.label, requestId: req.id, fingerprint, issuedBy: out.issuedBy, purchasedFrom: out.purchasedFrom, notAfter: out.notAfter },
    });
    if (wrapped) {
      const job = await this.gatewayJobs.createJob(tenantId, {
        gatewayId: p.gateway_id, type: GatewayJobType.IMPORT_KEY, payload: JSON.parse(wrapped), idempotencyKey: `cloudkey-${p.id}-${fingerprint}`,
        certificateId: p.certificate_id, placementId: p.id, requestId: req.id, actor: { email: 'workflow' },
      });
      await this.setPlacement(tenantId, placementId, { last_job_id: job.id });
      return; // IMPORT_KEY result continues with afterIssued()
    }
    await this.afterIssued(tenantId, placementId);
  }

  private async hasIssuingRequest(tenantId: string, certificateId: string) {
    const r = await this.tenantContext.withTenantContext(tenantId, c =>
      c.query(`SELECT 1 FROM certificate_requests WHERE certificate_id = $1 AND status = 'ISSUING' LIMIT 1`, [certificateId]),
    );
    return r.rows.length > 0;
  }

  /** Orders for the same name share one DNS validation record, so they run one after another. */
  private readonly turns = new Map<string, Promise<void>>();
  private async takeTurn(tenantId: string, name: string): Promise<() => void> {
    const key = `${tenantId}:${name.replace(/^\*\./, '')}`;
    const before = this.turns.get(key);
    let done!: () => void;
    const mine = new Promise<void>(resolve => (done = resolve));
    this.turns.set(key, mine);
    await before;
    return () => {
      if (this.turns.get(key) === mine) this.turns.delete(key);
      done();
    };
  }

  private async issueRequest(tenantId: string, requestId: string) {
    const req = await this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT * FROM certificate_requests WHERE id = $1 AND status = 'ISSUING'`, [requestId])).rows[0],
    );
    if (!req) return;
    const release = await this.takeTurn(tenantId, req.common_name);
    try {
      await this.issueCertificateOnly(tenantId, req, [req.common_name, ...(req.sans || [])]);
    } finally {
      release();
    }
  }

  /** No placements, one order: cloud-only issuers (e.g. Google-managed, non-exportable ACM), or the owner's CSR. */
  private async issueCertificateOnly(tenantId: string, req: any, names: string[]) {
    try {
      const csrPem = await this.heldCsr(tenantId, req.certificate_id);
      let out: IssuedCertificate | null;
      if (req.issuer === 'INTERNAL') {
        if (!csrPem) throw new Error('This certificate has no substation and no CSR');
        const s = await this.caDriver.issueInternal(tenantId, csrPem, names);
        out = { ...s, issuedBy: 'CertFlow Internal CA', purchasedFrom: 'INTERNAL', provider: 'INTERNAL' };
      } else {
        out = await this.issuerOrders.order(tenantId, { placementId: null, certificateId: req.certificate_id, issuer: req.issuer, names, csrPem, keyAlgorithm: req.key_algorithm });
      }
      if (out) await this.completeCertificateOnly(tenantId, req.certificate_id, out);
    } catch (err: any) {
      await this.tenantContext.withTenantContext(tenantId, c =>
        c.query(`UPDATE certificate_requests SET status = 'FAILED', error_message = $2, updated_at = NOW() WHERE id = $1`, [req.id, String(err.message).slice(0, 1000)]),
      );
    }
  }

  /** The CSR of an owner who keeps the key; undefined for cloud-held keys. */
  private async heldCsr(tenantId: string, certificateId: string): Promise<string | undefined> {
    const r = await this.tenantContext.withTenantContext(tenantId, c => c.query(`SELECT renewal_csr FROM certificates WHERE id = $1`, [certificateId]));
    return r.rows[0]?.renewal_csr ?? undefined;
  }

  async completeCertificateOnly(tenantId: string, certificateId: string, out: IssuedCertificate) {
    const csrPem = await this.heldCsr(tenantId, certificateId);
    if (csrPem && !certificateFitsCsr(out.certificatePem, csrPem)) {
      await this.tenantContext.withTenantContext(tenantId, c =>
        c.query(`UPDATE certificate_requests SET status = 'FAILED', error_message = $2, updated_at = NOW() WHERE certificate_id = $1 AND status = 'ISSUING'`,
          [certificateId, 'The CA returned a certificate that does not fit your CSR. Nothing was replaced.']),
      );
      return;
    }
    const req = await this.tenantContext.withTenantContext(tenantId, async c => {
      await c.query(
        `UPDATE certificates SET certificate_pem = $2, chain_pem = $3, fingerprint_sha256 = $4, serial_number = $5, not_before = $6, not_after = $7,
                issuer = $8, issued_by = $8, purchased_from = $9, status = 'ACTIVE', updated_at = NOW() WHERE id = $1`,
        [certificateId, out.certificatePem, out.chainPem ?? null, out.fingerprintSha256, out.serialNumber, new Date(out.notBefore), new Date(out.notAfter), out.issuedBy, out.purchasedFrom],
      );
      if (out.resourceId) await this.recordLocation(c, tenantId, certificateId, out);
      return (await c.query(`UPDATE certificate_requests SET status = 'ISSUED', updated_at = NOW() WHERE certificate_id = $1 AND status = 'ISSUING' RETURNING *`, [certificateId])).rows[0];
    });
    await this.auditLogs.log(tenantId, {
      actorType: AuditActorType.SYSTEM, actorId: 'workflow', action: AuditAction.CERT_ISSUED, resourceType: 'CERTIFICATE', resourceId: certificateId,
      metadata: { issuedBy: out.issuedBy, purchasedFrom: out.purchasedFrom, resourceId: out.resourceId, notAfter: out.notAfter },
    });
    if (csrPem && req) {
      const body = 'The certificate fits the key you already have. Open the certificate, download the PEM bundle and put it on your server.';
      await this.tellDeployers(tenantId, req, {
        kind: 'HELD_ISSUED', title: `${req.request_type === 'RENEWAL' ? 'Renewed' : 'Issued'}, install it: ${req.common_name}`, body, linkTab: 'certificates', emailText: body,
      });
    }
  }

  private async recordLocation(c: any, tenantId: string, certificateId: string, out: IssuedCertificate) {
    const region = /^arn:aws:acm:([^:]+):(\d+):/.exec(out.resourceId || '');
    await c.query(
      `INSERT INTO certificate_locations (tenant_id, certificate_id, cloud_account_id, provider, account_ref, region, resource_id, exportable)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (tenant_id, resource_id) DO UPDATE SET certificate_id = EXCLUDED.certificate_id, last_seen_at = NOW()`,
      [tenantId, certificateId, out.cloudAccountId ?? null, out.provider, region?.[2] ?? null, region?.[1] ?? null, out.resourceId, null],
    );
  }

  /** Placement has key + certificate: apply per the request's mode; close the request when all are issued. */
  private async afterIssued(tenantId: string, placementId: string) {
    const p = await this.loadPlacement(tenantId, placementId);
    if (!p) return;
    const req = await this.tenantContext.withTenantContext(tenantId, async c => {
      const r = (await c.query(`SELECT * FROM certificate_requests WHERE certificate_id = $1 AND status = 'ISSUING' ORDER BY created_at DESC LIMIT 1`, [p.certificate_id])).rows[0];
      if (!r) return null;
      const pending = await c.query(
        `SELECT 1 FROM certificate_placements WHERE certificate_id = $1 AND status IN ('PENDING', 'KEY_PENDING', 'ISSUING') LIMIT 1`,
        [p.certificate_id],
      );
      if (!pending.rows[0]) {
        await c.query(`UPDATE certificate_requests SET status = 'ISSUED', updated_at = NOW() WHERE id = $1`, [r.id]);
        if (r.request_type === 'IMPORT') {
          await c.query(`UPDATE certificates SET status = 'PENDING_DEPLOYMENT', key_gateway_id = $2, key_id = $3 WHERE id = $1`, [p.certificate_id, p.gateway_id, p.key_id]);
        }
      }
      return r;
    });
    if (!req) return;
    if (req.apply_mode === 'MANUAL') {
      await this.setPlacement(tenantId, placementId, { status: 'AWAITING_APPLY' });
      await this.announceReadyToDeploy(tenantId, req);
      return;
    }
    const at = req.apply_mode === 'SCHEDULED' && req.apply_at && new Date(req.apply_at) > new Date() ? new Date(req.apply_at) : undefined;
    await this.install(tenantId, p, at, { email: 'workflow' });
  }

  /** The certificate is issued and waits for a person: tell everyone who may deploy (bell and email). */
  private announceReadyToDeploy(tenantId: string, req: any): Promise<void> {
    return this.tellDeployers(tenantId, req, {
      kind: 'READY_TO_DEPLOY',
      title: `Ready to deploy: ${req.common_name}`,
      body: 'Approved and issued. Open Requests, Ready to deploy, and press Apply.',
      linkTab: 'requests',
      emailText: `The certificate for ${req.common_name} is approved and issued. It waits for you to deploy it.\nOpen Requests, then Ready to deploy, and press Apply.`,
    });
  }

  private async tellDeployers(tenantId: string, req: any, n: { kind: string; title: string; body: string; linkTab: string; emailText: string }): Promise<void> {
    try {
      const roles = Object.entries(ROLE_PERMISSIONS)
        .filter(([role, perms]) => role !== 'SUPER_ADMIN' && (perms as readonly string[]).includes(Permission.CERTIFICATE_DEPLOY))
        .map(([role]) => role);
      const people = await this.notifications.usersWithRoles(tenantId, roles);
      const portal = (process.env.PORTAL_URL || 'http://localhost:3000').replace(/\/$/, '');
      await this.notifications.notify(tenantId, people, { ...n, requestId: req.id, dedupeKey: `deploy:${req.id}`, emailText: `${n.emailText}\n${portal}` });
    } catch (e: any) {
      this.logger.warn(`Could not tell the deployers about request ${req?.id}: ${e.message}`);
    }
  }

  // ------------------------------------------------------------------ apply
  /** Apply button: install an issued placement now (or re-apply after a failed install). */
  async apply(tenantId: string, placementId: string, actor: Actor) {
    const p = await this.loadPlacement(tenantId, placementId);
    if (!p) throw new NotFoundException('Placement not found');
    if (!p.certificate_pem || !p.key_id) throw new BadRequestException('This placement has no issued certificate yet');
    if (!['AWAITING_APPLY', 'SCHEDULED', 'FAILED', 'DEPLOYED', 'ISSUED'].includes(p.status)) throw new ConflictException(`Placement is ${p.status}`);
    if (p.status === 'SCHEDULED' && p.last_job_id) {
      await this.gatewayJobs.cancelJob(tenantId, p.gateway_id, p.last_job_id, actor).catch(() => undefined);
    }
    const job = await this.install(tenantId, p, undefined, actor);
    return { placementId, jobId: job.id, status: 'DEPLOYING' };
  }

  /** True when the substation reports a version at or above `min` (dotted numbers). */
  private async substationAtLeast(tenantId: string, gatewayId: string | null, min: string): Promise<boolean> {
    if (!gatewayId) return false;
    const v = (await this.tenantContext.withTenantContext(tenantId, c => c.query(`SELECT version FROM gateways WHERE id = $1`, [gatewayId]))).rows[0]?.version;
    const a = String(v || '').split('.').map(n => parseInt(n, 10) || 0);
    const b = min.split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    return true;
  }

  private async install(tenantId: string, p: any, notBefore: Date | undefined, actor: Actor) {
    const domain = (await this.tenantContext.withTenantContext(tenantId, c => c.query(`SELECT domain FROM certificates WHERE id = $1`, [p.certificate_id]))).rows[0]?.domain || 'certificate';
    const o = p.overrides || {};
    const payload: Record<string, unknown> = {
      profile: p.profile,
      certificatePem: p.certificate_pem,
      keyId: p.key_id,
      ...defaultInstallPaths(p.profile, domain),
      ...Object.fromEntries(
        ['certPath', 'keyPath', 'chainPath', 'bundlePath', 'keystorePath', 'storeName', 'site', 'hostHeader', 'bindingIp', 'sqlInstance', 'namespace', 'secretName']
          .filter(k => o[k])
          .map(k => [k, o[k]]),
      ),
    };
    if (o.bindingPort) payload.bindingPort = Number(o.bindingPort);
    if (p.chain_pem) payload.chainPem = p.chain_pem;
    if (o.verifyHost) {
      payload.verifyHost = o.verifyHost;
      payload.verifyPort = Number(o.verifyPort) || 443;
    } else if (LOCAL_HTTPS_PORT[p.profile] && (await this.substationAtLeast(tenantId, p.gateway_id, '2.1.0'))) {
      // Check on the server itself that the service now serves this exact certificate. Soft: a server
      // without an HTTPS listener keeps the new files and is reported as "not verified".
      payload.verifyHost = '127.0.0.1';
      payload.verifyPort = Number(o.verifyPort) || LOCAL_HTTPS_PORT[p.profile];
      payload.verifySoft = true;
    }
    // NGINX and Apache: let the substation add an HTTPS server block unless the placement opts out.
    // Older substations reject fields they do not know, so only send this to 2.1.0 and newer.
    if ((p.profile === 'NGINX' || p.profile === 'APACHE') && o.configureWebServer !== false && (await this.substationAtLeast(tenantId, p.gateway_id, '2.1.0'))) payload.configureWebServer = true;
    const job = await this.gatewayJobs.createJob(tenantId, {
      gatewayId: p.gateway_id,
      type: GatewayJobType.INSTALL_CERT,
      payload,
      notBefore,
      idempotencyKey: `install-${p.id}-${p.fingerprint_sha256}-${notBefore ? notBefore.getTime() : Date.now()}`,
      certificateId: p.certificate_id,
      placementId: p.id,
      actor,
    });
    await this.setPlacement(tenantId, p.id, { status: notBefore ? 'SCHEDULED' : 'DEPLOYING', last_job_id: job.id, error_message: null });
    return job;
  }

  // ------------------------------------------------------------------ helpers
  private async failPlacement(tenantId: string, placementId: string, message: string, requestId: string | null) {
    await this.setPlacement(tenantId, placementId, { status: 'FAILED', error_message: message.slice(0, 1000) });
    if (requestId) {
      await this.tenantContext.withTenantContext(tenantId, c =>
        c.query(`UPDATE certificate_requests SET status = 'FAILED', error_message = $2, updated_at = NOW() WHERE id = $1 AND status = 'ISSUING'`, [requestId, message.slice(0, 1000)]),
      );
    }
    this.logger.warn(`Placement ${placementId}: ${message}`);
  }

  private loadPlacement(tenantId: string, id: string) {
    return this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT * FROM certificate_placements WHERE id = $1`, [id])).rows[0]);
  }

  private async setPlacement(tenantId: string, id: string, fields: Record<string, unknown>) {
    const keys = Object.keys(fields);
    const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
    const values = keys.map(k => (k === 'wrapped_key' && fields[k] !== null ? JSON.stringify(fields[k]) : fields[k]));
    await this.tenantContext.withTenantContext(tenantId, c =>
      c.query(`UPDATE certificate_placements SET ${sets}, updated_at = NOW() WHERE id = $1`, [id, ...values]),
    );
  }
}
