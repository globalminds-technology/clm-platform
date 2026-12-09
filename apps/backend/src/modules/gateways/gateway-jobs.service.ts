import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, OnModuleInit, forwardRef } from '@nestjs/common';
import { Optional } from '@nestjs/common';
import { SecurityEventsService } from '../security/security-events.service';
import * as crypto from 'crypto';
import {
  AuditActorType,
  AuditAction,
  CertStatus,
  CertificateTrackingMode,
  GatewayAgentKind,
  GatewayHealthState,
  GatewayJobKind,
  GatewayJobStatus,
  GatewayJobType,
  InstallProfile,
  KeyAlgorithm,
  type GatewayJob,
  type GatewayJobDetail,
  type GatewaySummary,
  type UpdateGatewayPlacementRequest,
} from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { JobsService } from '../../shared/jobs/jobs.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { CertificatesRepository } from '../certificates/certificates.repository';
import { parseCertificatePem } from '../certificates/certificate-pem';

export interface CreateJobInput {
  gatewayId: string;
  type: GatewayJobType;
  payload: Record<string, unknown>;
  notBefore?: Date;
  expiresAt?: Date;
  certificateId?: string | null;
  idempotencyKey?: string;
  actor?: { id?: string; email?: string };
  /** Certificate workflow links; results of such jobs go to the workflow handler. */
  placementId?: string;
  requestId?: string;
}

/** Default install targets per profile; "*.x.com" is written as "wildcard.x.com". */
export function defaultInstallPaths(profile: string, domain: string): Record<string, string> {
  const safe = String(domain).toLowerCase().replace(/^\*\./, 'wildcard.').replace(/[^a-z0-9.-]/g, '_');
  const defaults: Record<string, Record<string, string>> = {
    NGINX: { certPath: `/etc/nginx/ssl/${safe}.crt`, keyPath: `/etc/nginx/ssl/${safe}.key` },
    APACHE: { certPath: `/etc/apache2/ssl/${safe}.crt`, keyPath: `/etc/apache2/ssl/${safe}.key`, chainPath: `/etc/apache2/ssl/${safe}.chain.crt` },
    FILE: { certPath: `/etc/ssl/clm/${safe}/cert.pem`, keyPath: `/etc/ssl/clm/${safe}/key.pem` },
    POSTGRESQL: { certPath: `/etc/postgresql/ssl/${safe}.crt`, keyPath: `/etc/postgresql/ssl/${safe}.key` },
    MONGODB: { bundlePath: `/etc/mongod/ssl/${safe}.pem` },
    HAPROXY: { bundlePath: `/etc/haproxy/certs/${safe}.pem` },
    TOMCAT: { keystorePath: `/opt/tomcat/conf/${safe}.p12` },
    KUBERNETES: { secretName: `${safe.replace(/\./g, '-').replace(/_/g, '-').slice(0, 240)}-tls` },
    // IIS: SNI binding for the domain on "Default Web Site", port 443.
    IIS: { hostHeader: String(domain).toLowerCase() },
    WINDOWS_STORE: {},
    MSSQL: {},
  };
  return defaults[profile] ?? defaults.FILE!;
}

export interface FinishedPlacementJob {
  id: string;
  tenant_id: string;
  gateway_id: string;
  type: GatewayJobType;
  status: 'COMPLETED' | 'FAILED' | 'EXPIRED' | 'CANCELLED';
  result: any;
  error_message: string | null;
  placement_id: string;
  request_id: string | null;
  certificate_id: string | null;
}

const KIND_BY_TYPE: Record<GatewayJobType, GatewayJobKind> = {
  [GatewayJobType.GENERATE_CSR]: GatewayJobKind.EXECUTION,
  [GatewayJobType.INSTALL_CERT]: GatewayJobKind.EXECUTION,
  [GatewayJobType.HTTP01_PUBLISH]: GatewayJobKind.EXECUTION,
  [GatewayJobType.HTTP01_CLEANUP]: GatewayJobKind.EXECUTION,
  [GatewayJobType.SCAN_NETWORK]: GatewayJobKind.DISCOVERY,
  [GatewayJobType.SCAN_FILES]: GatewayJobKind.DISCOVERY,
  [GatewayJobType.UPGRADE_AGENT]: GatewayJobKind.MAINTENANCE,
  [GatewayJobType.IMPORT_KEY]: GatewayJobKind.EXECUTION,
};

const MAX_SCHEDULE_AHEAD_DAYS = 90;
const DEFAULT_JOB_WINDOW_DAYS = 7;
const DAY = 86_400_000;
export const QUEUE_GATEWAY_JOB_RESULTS = 'gateway-job-results';

/**
 * Control-plane side of substation jobs. Jobs are written here (with the database
 * computing the payload hash) and handed out, signed, by the Go hub.
 *
 * Job hold rule: a job may only wait as long as its certificate is valid. Install
 * jobs get expires_at capped at the certificate's notAfter, and are refused when the
 * certificate is already expired or would expire before the job may start.
 */
@Injectable()
export class GatewayJobsService implements OnModuleInit {
  private readonly logger = new Logger(GatewayJobsService.name);
  private placementHandler?: (job: FinishedPlacementJob) => Promise<void>;

  /** The certificate workflow registers here to receive results of placement jobs. */
  onPlacementJobFinished(handler: (job: FinishedPlacementJob) => Promise<void>) {
    this.placementHandler = handler;
  }

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly jobs: JobsService,
    private readonly auditLogs: AuditLogsService,
    @Inject(forwardRef(() => CertificatesRepository))
    private readonly certificatesRepository: CertificatesRepository,
    @Optional() private readonly security?: SecurityEventsService,
  ) {}

  onModuleInit() {
    this.jobs.register({
      name: QUEUE_GATEWAY_JOB_RESULTS,
      cron: '* * * * *',
      retryLimit: 0,
      handler: async () => {
        if (this.processing) return;
        this.processing = true;
        try {
          await this.processResults();
        } finally {
          this.processing = false;
        }
      },
    });
    // Cron runs once a minute at most; nudge the same queue every few seconds so a result
    // is acted on soon after the substation reports it. singletonKey keeps one run queued
    // across all backend instances.
    const everyMs = Math.max(2000, Number(process.env.GATEWAY_RESULTS_POLL_MS) || 5000);
    this.resultsTimer = setInterval(() => {
      this.jobs
        .send(QUEUE_GATEWAY_JOB_RESULTS, {}, { singletonKey: 'results-tick', singletonSeconds: Math.ceil(everyMs / 1000) })
        .catch(() => undefined);
    }, everyMs);
    this.resultsTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.resultsTimer) clearInterval(this.resultsTimer);
  }

  private processing = false;
  private resultsTimer?: NodeJS.Timeout;

  // ---------------------------------------------------------------- create
  async createJob(tenantId: string, input: CreateJobInput): Promise<GatewayJob> {
    const kind = KIND_BY_TYPE[input.type];
    if (!kind) throw new BadRequestException(`Unsupported job type ${input.type}`);
    this.validatePayload(input.type, input.payload);

    const now = Date.now();
    const notBefore = input.notBefore ?? new Date(now);
    if (notBefore.getTime() > now + MAX_SCHEDULE_AHEAD_DAYS * DAY) {
      throw new BadRequestException(`Jobs can be scheduled at most ${MAX_SCHEDULE_AHEAD_DAYS} days ahead`);
    }
    let expiresAt = input.expiresAt ?? new Date(notBefore.getTime() + DEFAULT_JOB_WINDOW_DAYS * DAY);

    if (input.type === GatewayJobType.INSTALL_CERT) {
      const certNotAfter = new Date(parseCertificatePem(String(input.payload.certificatePem)).notAfter);
      if (certNotAfter.getTime() <= now) {
        throw new BadRequestException('Refused: the certificate has already expired');
      }
      if (certNotAfter.getTime() <= notBefore.getTime()) {
        throw new BadRequestException(
          `Refused: the certificate expires (${certNotAfter.toISOString()}) before the job may start. Schedule the renewal instead.`,
        );
      }
      if (expiresAt > certNotAfter) expiresAt = certNotAfter; // hold rule
    }
    if (expiresAt.getTime() <= notBefore.getTime()) {
      throw new BadRequestException('expiresAt must be after notBefore');
    }

    const job = await this.tenantContext.withTenantContext(tenantId, async client => {
      const gw = await client.query(`SELECT agent_kind FROM gateways WHERE id = $1`, [input.gatewayId]);
      if (!gw.rows[0]) throw new NotFoundException('Gateway not found');
      if (gw.rows[0].agent_kind !== GatewayAgentKind.SUBSTATION) {
        throw new BadRequestException('This gateway runs the legacy agent. Re-enroll it with the Go substation to send jobs.');
      }
      // Every current job type belongs to CLM: the substation must run it (Account > Products).
      if (!(await client.query(`SELECT 1 FROM gateway_products WHERE gateway_id = $1 AND product_code = 'CLM'`, [input.gatewayId])).rows[0]) {
        throw new BadRequestException('Certificate lifecycle (CLM) is not enabled on this substation');
      }
      const res = await client.query(
        `INSERT INTO gateway_jobs (tenant_id, gateway_id, kind, type, not_before, expires_at, payload, payload_sha256,
                                   idempotency_key, certificate_id, created_by, placement_id, request_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, encode(sha256(convert_to(($7::jsonb)::text, 'UTF8')), 'hex'), $8, $9, $10, $11, $12)
         ON CONFLICT (gateway_id, idempotency_key) DO NOTHING
         RETURNING *`,
        [
          tenantId,
          input.gatewayId,
          kind,
          input.type,
          notBefore.toISOString(),
          expiresAt.toISOString(),
          JSON.stringify(input.payload),
          input.idempotencyKey || crypto.randomUUID(),
          input.certificateId ?? null,
          input.actor?.email || input.actor?.id || 'system',
          input.placementId ?? null,
          input.requestId ?? null,
        ],
      );
      if (!res.rows[0]) throw new ConflictException('A job with this idempotency key already exists');
      return res.rows[0];
    });

    await this.auditLogs.log(tenantId, {
      actorType: input.actor ? AuditActorType.USER : AuditActorType.SYSTEM,
      actorId: input.actor?.id || 'system',
      actorEmail: input.actor?.email,
      action: AuditAction.GATEWAY_JOB_CREATED,
      resourceType: 'GATEWAY',
      resourceId: input.gatewayId,
      metadata: { jobId: job.id, type: input.type, notBefore: job.not_before, expiresAt: job.expires_at, certificateId: input.certificateId },
    });
    return this.mapJob(job);
  }

  private validatePayload(type: GatewayJobType, p: Record<string, any>) {
    const need = (cond: boolean, msg: string) => {
      if (!cond) throw new BadRequestException(msg);
    };
    const absPath = (v: unknown) => typeof v === 'string' && /^(\/|[A-Za-z]:\\)/.test(v);
    switch (type) {
      case GatewayJobType.GENERATE_CSR:
        need(/^[A-Za-z0-9._-]{1,128}$/.test(p.keyId || ''), 'keyId is required (letters, digits, . _ -)');
        need(typeof p.commonName === 'string' && p.commonName.length > 0, 'commonName is required');
        break;
      case GatewayJobType.INSTALL_CERT:
        need(Object.values(InstallProfile).includes(p.profile), `profile must be one of ${Object.values(InstallProfile).join(', ')}`);
        need(typeof p.certificatePem === 'string', 'certificatePem is required');
        need(/^[A-Za-z0-9._-]{1,128}$/.test(p.keyId || ''), 'keyId is required');
        if (p.profile === InstallProfile.TOMCAT) need(absPath(p.keystorePath), 'keystorePath must be an absolute path');
        else if (p.profile === InstallProfile.KUBERNETES) need(/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/.test(p.secretName || ''), 'secretName is required');
        else if (![InstallProfile.IIS, InstallProfile.WINDOWS_STORE, InstallProfile.MSSQL].includes(p.profile))
          need([p.certPath, p.keyPath, p.chainPath, p.bundlePath].some(absPath), 'at least one absolute target path is required');
        need(!JSON.stringify(p).includes('PRIVATE KEY'), 'private keys must never be sent in a job');
        break;
      case GatewayJobType.IMPORT_KEY:
        need(/^[A-Za-z0-9._-]{1,128}$/.test(p.keyId || ''), 'keyId is required');
        need(p.scheme === 'X25519-HKDF-SHA256-A256GCM' && !!p.ephemeralPublicKey && !!p.nonce && !!p.ciphertext, 'an encrypted key is required');
        need(!JSON.stringify(p).includes('PRIVATE KEY'), 'keys must be encrypted for the substation');
        break;
      case GatewayJobType.SCAN_NETWORK:
        need(Array.isArray(p.targets) && p.targets.length > 0 && p.targets.length <= 4096, 'targets: 1–4096 host[:port] entries');
        break;
      case GatewayJobType.SCAN_FILES:
        need(Array.isArray(p.paths) && p.paths.length > 0 && p.paths.every(absPath), 'paths: absolute file or directory paths');
        break;
      case GatewayJobType.HTTP01_PUBLISH:
      case GatewayJobType.HTTP01_CLEANUP:
        need(absPath(p.webroot) && /^[A-Za-z0-9_-]{16,256}$/.test(p.token || ''), 'webroot and token are required');
        break;
      case GatewayJobType.UPGRADE_AGENT:
        need(/^https:\/\//.test(p.url || '') && /^[0-9a-f]{64}$/i.test(p.sha256 || '') && !!p.version, 'version, https url and sha256 are required');
        break;
    }
  }

  async createDiscoveryJob(
    tenantId: string,
    gatewayId: string,
    req: { targets?: string[]; paths?: string[]; notBefore?: string },
    actor?: { id?: string; email?: string },
  ): Promise<GatewayJob[]> {
    const notBefore = req.notBefore ? new Date(req.notBefore) : undefined;
    if (notBefore && Number.isNaN(notBefore.getTime())) throw new BadRequestException('notBefore is not a valid date');
    const out: GatewayJob[] = [];
    if (req.targets?.length) {
      out.push(await this.createJob(tenantId, { gatewayId, type: GatewayJobType.SCAN_NETWORK, payload: { targets: req.targets }, notBefore, actor }));
    }
    if (req.paths?.length) {
      out.push(await this.createJob(tenantId, { gatewayId, type: GatewayJobType.SCAN_FILES, payload: { paths: req.paths }, notBefore, actor }));
    }
    if (!out.length) throw new BadRequestException('Give targets (host:port) and/or paths to scan');
    return out;
  }

  async agentKind(tenantId: string, gatewayId: string): Promise<GatewayAgentKind | null> {
    return this.tenantContext.withTenantContext(tenantId, async client => {
      const res = await client.query(`SELECT agent_kind FROM gateways WHERE id = $1`, [gatewayId]);
      return res.rows[0]?.agent_kind ?? null;
    });
  }

  /**
   * Deploys an issued certificate to a substation. The private key must already be on
   * that substation (generated there by GENERATE_CSR); it is referenced, never sent.
   */
  async deployCertificate(
    tenantId: string,
    certificateId: string,
    gatewayId: string,
    opts: { profile?: string; installPaths?: Record<string, string>; notBefore?: string; verifyHost?: string; verifyPort?: number },
    actor?: { id?: string; email?: string },
  ): Promise<GatewayJob> {
    const cert = await this.tenantContext.withTenantContext(tenantId, async client => {
      const res = await client.query(
        `SELECT id, domain, certificate_pem, key_gateway_id, key_id, not_after FROM certificates WHERE id = $1`,
        [certificateId],
      );
      return res.rows[0];
    });
    if (!cert) throw new NotFoundException('Certificate not found');
    if (!cert.certificate_pem) throw new BadRequestException(`Certificate '${cert.domain}' has no certificate material yet.`);
    if (!cert.key_id || cert.key_gateway_id !== gatewayId) {
      throw new BadRequestException(
        `The private key for '${cert.domain}' is not held by this substation. Generate the CSR on this substation (GENERATE_CSR) so the key stays on the host.`,
      );
    }
    const profile = (opts.profile || 'NGINX').toUpperCase();
    if (!Object.values(InstallProfile).includes(profile as InstallProfile)) {
      throw new BadRequestException(`profile must be one of ${Object.values(InstallProfile).join(', ')}`);
    }
    const paths = { ...defaultInstallPaths(profile, cert.domain), ...(opts.installPaths || {}) };
    const payload: Record<string, unknown> = { profile, certificatePem: cert.certificate_pem, keyId: cert.key_id, ...paths };
    if (opts.verifyHost) {
      payload.verifyHost = opts.verifyHost;
      payload.verifyPort = opts.verifyPort || 443;
    }
    return this.createJob(tenantId, {
      gatewayId,
      type: GatewayJobType.INSTALL_CERT,
      payload,
      notBefore: opts.notBefore ? new Date(opts.notBefore) : undefined,
      certificateId,
      actor,
    });
  }

  // ---------------------------------------------------------------- read / cancel
  async listJobs(tenantId: string, gatewayId: string, f: { status?: string; kind?: string; limit?: number }): Promise<GatewayJob[]> {
    return this.tenantContext.withTenantContext(tenantId, async client => {
      const res = await client.query(
        `SELECT * FROM gateway_jobs
          WHERE gateway_id = $1 AND ($2::text IS NULL OR status = $2) AND ($3::text IS NULL OR kind = $3)
          ORDER BY created_at DESC LIMIT $4`,
        [gatewayId, f.status || null, f.kind || null, Math.min(Math.max(f.limit || 100, 1), 500)],
      );
      return res.rows.map(r => this.mapJob(r));
    });
  }

  async getJob(tenantId: string, gatewayId: string, jobId: string): Promise<GatewayJobDetail> {
    return this.tenantContext.withTenantContext(tenantId, async client => {
      const res = await client.query(`SELECT * FROM gateway_jobs WHERE id = $1 AND gateway_id = $2`, [jobId, gatewayId]);
      if (!res.rows[0]) throw new NotFoundException('Job not found');
      const ev = await client.query(`SELECT id, at, level, message FROM gateway_job_events WHERE job_id = $1 ORDER BY id`, [jobId]);
      return {
        ...this.mapJob(res.rows[0]),
        events: ev.rows.map(e => ({ id: Number(e.id), at: new Date(e.at).toISOString(), level: e.level, message: e.message })),
      };
    });
  }

  async cancelJob(tenantId: string, gatewayId: string, jobId: string, actor?: { id?: string; email?: string }): Promise<GatewayJob> {
    const row = await this.tenantContext.withTenantContext(tenantId, async client => {
      const res = await client.query(
        `UPDATE gateway_jobs SET status = 'CANCELLED', updated_at = NOW()
          WHERE id = $1 AND gateway_id = $2 AND status IN ('SCHEDULED', 'DELIVERED') RETURNING *`,
        [jobId, gatewayId],
      );
      if (!res.rows[0]) {
        const exists = await client.query(`SELECT status FROM gateway_jobs WHERE id = $1 AND gateway_id = $2`, [jobId, gatewayId]);
        if (!exists.rows[0]) throw new NotFoundException('Job not found');
        throw new ConflictException(`Job is ${exists.rows[0].status} and can no longer be cancelled`);
      }
      return res.rows[0];
    });
    await this.auditLogs.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: actor?.id || 'system',
      actorEmail: actor?.email,
      action: AuditAction.GATEWAY_JOB_CANCELLED,
      resourceType: 'GATEWAY',
      resourceId: gatewayId,
      metadata: { jobId, type: row.type },
    });
    return this.mapJob(row);
  }

  async getSummary(tenantId: string, gatewayId: string): Promise<GatewaySummary> {
    return this.tenantContext.withTenantContext(tenantId, async client => {
      const g = (await client.query(`SELECT * FROM gateways WHERE id = $1`, [gatewayId])).rows[0];
      if (!g) throw new NotFoundException('Gateway not found');
      const c = (
        await client.query(
          `SELECT COUNT(*) FILTER (WHERE status <> 'CANCELLED')                 AS allocated,
                  COUNT(*) FILTER (WHERE status IN ('SCHEDULED', 'DELIVERED'))  AS pending,
                  COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')                AS in_progress,
                  COUNT(*) FILTER (WHERE status = 'COMPLETED')                  AS completed,
                  COUNT(*) FILTER (WHERE status IN ('FAILED', 'EXPIRED'))       AS failed
             FROM gateway_jobs WHERE gateway_id = $1 AND created_at > NOW() - INTERVAL '30 days'`,
          [gatewayId],
        )
      ).rows[0];
      const latest = (
        await client.query(
          // Only installable releases count: a substation upgrades from an https URL with a sha256.
          `SELECT version FROM gateway_releases
            WHERE download_url LIKE 'https://%' AND sha256 ~ '^[0-9a-fA-F]{64}$'
            ORDER BY released_at DESC NULLS LAST LIMIT 1`,
        ).catch(() => ({ rows: [] }))
      ).rows[0]?.version as string | undefined;
      const lastPoll = g.last_poll_at ? new Date(g.last_poll_at) : null;
      return {
        id: g.id,
        name: g.name,
        agentKind: g.agent_kind,
        environment: g.environment,
        locationType: g.location_type,
        region: g.region,
        siteLabel: g.site_label,
        hostname: g.hostname,
        os: g.os,
        version: g.version,
        latestVersion: latest ?? null,
        updateAvailable: !!latest && compareVersions(latest, g.version) > 0,
        healthState: g.health_state,
        lastPollAt: lastPoll?.toISOString() ?? null,
        nextPollExpectedAt: lastPoll ? new Date(lastPoll.getTime() + g.poll_interval_sec * 1000).toISOString() : null,
        pollIntervalSec: g.poll_interval_sec,
        prefetchWindowDays: g.prefetch_window_days,
        clientCertExpiresAt: g.client_cert_expires_at ? new Date(g.client_cert_expires_at).toISOString() : null,
        metrics: g.metrics || {},
        counters: {
          allocated: Number(c.allocated),
          pending: Number(c.pending),
          inProgress: Number(c.in_progress),
          completed: Number(c.completed),
          failed: Number(c.failed),
        },
      };
    });
  }

  async updatePlacement(tenantId: string, gatewayId: string, p: UpdateGatewayPlacementRequest, actor?: { id?: string; email?: string }) {
    if (p.pollIntervalSec !== undefined && (p.pollIntervalSec < 60 || p.pollIntervalSec > 900)) {
      throw new BadRequestException('pollIntervalSec must be between 60 and 900 (5–10 minutes recommended)');
    }
    if (p.prefetchWindowDays !== undefined && (p.prefetchWindowDays < 1 || p.prefetchWindowDays > 90)) {
      throw new BadRequestException('prefetchWindowDays must be between 1 and 90');
    }
    const row = await this.tenantContext.withTenantContext(tenantId, async client => {
      const res = await client.query(
        `UPDATE gateways SET environment = COALESCE($2, environment), location_type = COALESCE($3, location_type),
                region = CASE WHEN $4::boolean THEN $5 ELSE region END,
                site_label = CASE WHEN $6::boolean THEN $7 ELSE site_label END,
                poll_interval_sec = COALESCE($8, poll_interval_sec), prefetch_window_days = COALESCE($9, prefetch_window_days),
                updated_at = NOW()
          WHERE id = $1 RETURNING id`,
        [
          gatewayId,
          p.environment ?? null,
          p.locationType ?? null,
          p.region !== undefined,
          p.region ?? null,
          p.siteLabel !== undefined,
          p.siteLabel ?? null,
          p.pollIntervalSec ?? null,
          p.prefetchWindowDays ?? null,
        ],
      );
      if (!res.rows[0]) throw new NotFoundException('Gateway not found');
      return res.rows[0];
    });
    await this.auditLogs.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: actor?.id || 'system',
      actorEmail: actor?.email,
      action: AuditAction.GATEWAY_UPDATED,
      resourceType: 'GATEWAY',
      resourceId: row.id,
      metadata: { ...p },
    });
    return this.getSummary(tenantId, gatewayId);
  }

  /** Rollbacks and key imports on substations go to the SOC log. */
  private securityFromJob(job: any) {
    if (!this.security) return;
    const r = job.result || {};
    if (job.type === GatewayJobType.INSTALL_CERT && r.rolledBack) {
      void this.security.record({
        tenantId: job.tenant_id, category: 'SUBSTATION', eventType: 'INSTALL_ROLLED_BACK', severity: 'MEDIUM', outcome: 'FAILURE',
        targetType: 'gateway', targetId: job.gateway_id,
        message: `Certificate install rolled back on the substation (${job.payload?.profile || 'install'}): ${String(job.error_message || 'verification failed').slice(0, 300)}`,
        details: { jobId: job.id, profile: job.payload?.profile, thumbprint: r.thumbprint, previousThumbprint: r.previousThumbprint },
      });
    } else if (job.type === GatewayJobType.IMPORT_KEY && job.status === 'COMPLETED') {
      void this.security.record({
        tenantId: job.tenant_id, category: 'KEY', eventType: 'KEY_IMPORTED', severity: 'LOW',
        targetType: 'gateway', targetId: job.gateway_id, message: `Encrypted private key ${job.payload?.keyId || ''} delivered to a substation`,
        details: { jobId: job.id, keyId: job.payload?.keyId },
      });
    }
  }

  // ---------------------------------------------------------------- results
  /**
   * Ingests finished job results (runs every minute, once cluster-wide):
   *  - discovery results -> certificate inventory (monitored records)
   *  - GENERATE_CSR -> CSR and key location stored on the certificate
   *  - INSTALL_CERT -> certificate marked deployed
   */
  async processResults(): Promise<number> {
    const rows = await this.tenantContext.withSystemContext(async client => {
      const res = await client.query(
        `SELECT id, tenant_id, gateway_id, type, status, result, error_message, certificate_id, payload, placement_id, request_id
           FROM gateway_jobs
          WHERE result_processed_at IS NULL
            AND (status = 'COMPLETED' OR (placement_id IS NOT NULL AND status IN ('FAILED', 'EXPIRED', 'CANCELLED')))
          ORDER BY COALESCE(completed_at, updated_at) LIMIT 200`,
      );
      return res.rows;
    });
    for (const job of rows) {
      this.securityFromJob(job);
      try {
        if (job.placement_id) {
          if (!this.placementHandler) continue; // workflow not loaded yet; retry next run
          await this.placementHandler(job);
        } else {
          await this.processOne(job);
        }
      } catch (err: any) {
        this.logger.error(`Could not process result of job ${job.id}: ${err.message}`);
      }
      await this.tenantContext.withTenantContext(job.tenant_id, client =>
        client.query(`UPDATE gateway_jobs SET result_processed_at = NOW() WHERE id = $1`, [job.id]),
      );
    }
    return rows.length;
  }

  private async processOne(job: any) {
    const result = job.result || {};
    if (job.type === GatewayJobType.SCAN_NETWORK || job.type === GatewayJobType.SCAN_FILES) {
      for (const c of result.certificates || []) {
        if (!c.domain || !c.notAfter) continue;
        const notAfter = new Date(c.notAfter);
        const days = Math.ceil((notAfter.getTime() - Date.now()) / DAY);
        await this.certificatesRepository.upsertDiscovered(job.tenant_id, {
          domain: c.domain,
          sans: c.sans?.length ? c.sans : [c.domain],
          issuer: c.issuer || 'Unknown',
          serialNumber: c.serialNumber,
          fingerprintSha256: c.fingerprintSha256,
          keyAlgorithm: /ECDSA/i.test(c.keyAlgorithm) ? KeyAlgorithm.ECDSA_P256 : KeyAlgorithm.RSA_2048,
          notBefore: new Date(c.notBefore),
          notAfter,
          status: days <= 0 ? CertStatus.EXPIRED : days <= 30 ? CertStatus.EXPIRING_SOON : CertStatus.ACTIVE,
          trackingMode: CertificateTrackingMode.MONITORED,
        });
      }
      this.logger.log(`Discovery job ${job.id}: ${(result.certificates || []).length} certificate(s) ingested`);
    } else if (job.type === GatewayJobType.GENERATE_CSR && job.certificate_id && result.csrPem) {
      await this.tenantContext.withTenantContext(job.tenant_id, client =>
        client.query(
          `UPDATE certificates SET csr_pem = $2, key_gateway_id = $3, key_id = $4, updated_at = NOW() WHERE id = $1`,
          [job.certificate_id, result.csrPem, job.gateway_id, result.keyId],
        ),
      );
    } else if (job.type === GatewayJobType.INSTALL_CERT && job.certificate_id) {
      await this.tenantContext.withTenantContext(job.tenant_id, client =>
        client.query(`UPDATE certificates SET last_deployed_at = NOW(), updated_at = NOW() WHERE id = $1`, [job.certificate_id]),
      );
    }
  }

  // ---------------------------------------------------------------- health
  /**
   * Substation health from the time since the last poll, relative to its interval:
   * LATE > 1.5x, MISSED > 2x, OFFLINE > 4x. Returns gateways that just went OFFLINE.
   */
  async evaluateSubstationHealth(): Promise<Array<{ id: string; tenant_id: string; name: string }>> {
    return this.tenantContext.withSystemContext(async client => {
      const res = await client.query(
        `WITH h AS (
           SELECT id, tenant_id, name, health_state AS old_state,
                  CASE
                    WHEN last_poll_at IS NULL THEN 'UNKNOWN'
                    WHEN NOW() - last_poll_at > make_interval(secs => poll_interval_sec * 4)   THEN 'OFFLINE'
                    WHEN NOW() - last_poll_at > make_interval(secs => poll_interval_sec * 2)   THEN 'MISSED'
                    WHEN NOW() - last_poll_at > make_interval(secs => poll_interval_sec * 1.5) THEN 'LATE'
                    ELSE 'HEALTHY'
                  END AS new_state
             FROM gateways WHERE agent_kind = 'SUBSTATION')
         UPDATE gateways g
            SET health_state = h.new_state,
                status = CASE WHEN h.new_state = 'OFFLINE' THEN 'OFFLINE' ELSE g.status END,
                updated_at = NOW()
           FROM h
          WHERE g.id = h.id AND h.old_state IS DISTINCT FROM h.new_state
         RETURNING g.id, g.tenant_id, g.name, h.new_state`,
      );
      return res.rows.filter(r => r.new_state === GatewayHealthState.OFFLINE);
    });
  }

  // ---------------------------------------------------------------- mapping
  private mapJob(r: any): GatewayJob {
    const iso = (v: any) => (v ? new Date(v).toISOString() : null);
    return {
      id: r.id,
      gatewayId: r.gateway_id,
      kind: r.kind,
      type: r.type,
      status: r.status as GatewayJobStatus,
      notBefore: iso(r.not_before)!,
      expiresAt: iso(r.expires_at)!,
      payloadSummary: summarize(r.payload),
      attempts: r.attempts,
      deliveredAt: iso(r.delivered_at),
      startedAt: iso(r.started_at),
      completedAt: iso(r.completed_at),
      result: r.result ?? null,
      errorMessage: r.error_message ?? null,
      certificateId: r.certificate_id ?? null,
      createdBy: r.created_by ?? null,
      createdAt: iso(r.created_at)!,
    };
  }
}

function summarize(payload: any): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload || {})) {
    out[k] = typeof v === 'string' && v.includes('-----BEGIN') ? '[PEM omitted]' : v;
  }
  return out;
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(n => parseInt(n, 10) || 0);
  const pb = (b || '0').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}
