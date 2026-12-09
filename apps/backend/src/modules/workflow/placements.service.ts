import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import * as crypto from 'crypto';
import { AuditActorType, AuditAction, GatewayJobType } from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { JobsService } from '../../shared/jobs/jobs.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { CaDriverService, CaPendingVerificationError } from '../certificates/ca-driver.service';
import { GatewayJobsService, defaultInstallPaths, type FinishedPlacementJob } from '../gateways/gateway-jobs.service';
import { CertificateRequestsService } from './requests.service';

export const QUEUE_PLACEMENT_ISSUE = 'placement-issue';
type Actor = { id?: string; email?: string };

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
  ) {}

  onModuleInit() {
    this.requests.setProcureHandler((t, r) => this.procure(t, r));
    this.gatewayJobs.onPlacementJobFinished(job => this.onJobFinished(job));
    this.jobs.register<{ tenantId: string; placementId: string }>({
      name: QUEUE_PLACEMENT_ISSUE,
      retryLimit: 5,
      retryDelaySeconds: 120,
      retryBackoff: true,
      expireInSeconds: 1800,
      handler: async job => this.issue(job.data.tenantId, job.data.placementId, job.retryCount >= (job.retryLimit ?? 5)),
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
    for (const p of placements) {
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
      await this.setPlacement(tenantId, placementId, { status: 'DEPLOYED', deployed_fingerprint: reported || p?.fingerprint_sha256, deployed_at: new Date(), error_message: null });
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
    if (!p || p.status !== 'ISSUING' || !p.csr_pem) return;
    const req = await this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT * FROM certificate_requests WHERE certificate_id = $1 AND status = 'ISSUING' ORDER BY created_at DESC LIMIT 1`, [p.certificate_id])).rows[0],
    );
    if (!req) return;
    const names = [req.common_name, ...(req.sans || [])];
    let out: { certificatePem: string; chainPem?: string; fingerprintSha256: string; serialNumber: string; notBefore: string; notAfter: string; issuer: string };
    try {
      if (req.issuer === 'INTERNAL') {
        const s = await this.caDriver.issueInternal(tenantId, p.csr_pem, names);
        out = { ...s, issuer: 'CertFlow Internal CA' };
      } else {
        const s = await this.caDriver.issueOrRenewCertificate({ tenantId, domain: req.common_name, sans: names, csrPem: p.csr_pem, caIntegrationId: req.issuer });
        const certs = s.certificatePem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
        out = { ...s, certificatePem: certs[0] || s.certificatePem, chainPem: certs.slice(1).join('\n') || undefined };
      }
    } catch (err: any) {
      if (err instanceof CaPendingVerificationError) {
        await this.setPlacement(tenantId, placementId, { error_message: `Waiting for CA: ${err.message}` });
        throw err; // retried with backoff
      }
      if (finalAttempt) await this.failPlacement(tenantId, placementId, `Issuance failed: ${err.message}`, req.id);
      else await this.setPlacement(tenantId, placementId, { error_message: `Issuance attempt failed: ${err.message}` });
      throw err;
    }
    const fingerprint = new crypto.X509Certificate(out.certificatePem).fingerprint256.replace(/:/g, '').toLowerCase();
    await this.tenantContext.withTenantContext(tenantId, async c => {
      await c.query(
        `UPDATE certificate_placements SET certificate_pem = $2, chain_pem = $3, fingerprint_sha256 = $4, not_after = $5,
                key_id = pending_key_id, pending_key_id = NULL, status = 'ISSUED', error_message = NULL, updated_at = NOW()
          WHERE id = $1`,
        [placementId, out.certificatePem, out.chainPem ?? null, fingerprint, new Date(out.notAfter)],
      );
      // The certificate record mirrors the first placement; each placement has its own key/cert.
      await c.query(
        `UPDATE certificates SET certificate_pem = $2, chain_pem = $3, fingerprint_sha256 = $4, serial_number = $5, not_before = $6,
                not_after = $7, issuer = $8, status = 'PENDING_DEPLOYMENT', key_gateway_id = $9, key_id = $10, updated_at = NOW()
          WHERE id = $1 AND (not_after IS NULL OR not_after <= $7)`,
        [p.certificate_id, out.certificatePem, out.chainPem ?? null, fingerprint, out.serialNumber, new Date(out.notBefore),
         new Date(out.notAfter), out.issuer, p.gateway_id, p.pending_key_id],
      );
    });
    await this.auditLogs.log(tenantId, {
      actorType: AuditActorType.SYSTEM, actorId: 'workflow', action: req.request_type === 'RENEWAL' ? AuditAction.CERT_RENEWED : AuditAction.CERT_ISSUED,
      resourceType: 'CERTIFICATE', resourceId: p.certificate_id, metadata: { placement: p.label, requestId: req.id, fingerprint, issuer: out.issuer, notAfter: out.notAfter },
    });
    await this.afterIssued(tenantId, placementId);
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
      return;
    }
    const at = req.apply_mode === 'SCHEDULED' && req.apply_at && new Date(req.apply_at) > new Date() ? new Date(req.apply_at) : undefined;
    await this.install(tenantId, p, at, { email: 'workflow' });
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

  private async install(tenantId: string, p: any, notBefore: Date | undefined, actor: Actor) {
    const domain = (await this.tenantContext.withTenantContext(tenantId, c => c.query(`SELECT domain FROM certificates WHERE id = $1`, [p.certificate_id]))).rows[0]?.domain || 'certificate';
    const o = p.overrides || {};
    const payload: Record<string, unknown> = {
      profile: p.profile,
      certificatePem: p.certificate_pem,
      keyId: p.key_id,
      ...defaultInstallPaths(p.profile, domain),
      ...Object.fromEntries(['certPath', 'keyPath', 'chainPath', 'bundlePath'].filter(k => o[k]).map(k => [k, o[k]])),
    };
    if (p.chain_pem) payload.chainPem = p.chain_pem;
    if (o.verifyHost) {
      payload.verifyHost = o.verifyHost;
      payload.verifyPort = Number(o.verifyPort) || 443;
    }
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
