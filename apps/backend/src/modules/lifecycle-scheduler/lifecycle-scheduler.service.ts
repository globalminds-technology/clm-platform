import { Injectable, Logger, OnModuleInit, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type PgBoss = require('pg-boss');
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { MailService } from '../../shared/mail/mail.service';
import { JobsService } from '../../shared/jobs/jobs.service';
import { CertificateRequestsService } from '../workflow/requests.service';
import { CertificatesService } from '../certificates/certificates.service';
import { GatewayJobsService } from '../gateways/gateway-jobs.service';

export const QUEUE_LIFECYCLE_SCAN = 'lifecycle-scan';
export const QUEUE_GATEWAY_WATCHDOG = 'gateway-watchdog';
export const QUEUE_CERT_RENEW = 'certificate-renew';
export const QUEUE_EXPIRY_ALERT = 'certificate-expiry-alert';

interface CertJob {
  tenantId: string;
  certificateId: string;
}

interface ScanJob {
  /** Limit the scan to one tenant (manual "evaluate now" by a tenant user). */
  tenantId?: string;
}

export interface SchedulerExecutionStats {
  lastRunAt: string;
  nextRunInSeconds: number;
  /** Renewal jobs queued by the last scan (renewals then run in the background). */
  autoRenewedCerts: number;
  offlineGateways: number;
  /** Expiry alert jobs queued by the last scan (at most one per certificate per day). */
  criticalAlertsSent: number;
  isEngineActive: boolean;
  queues?: Record<string, number>;
}

/** Hours between renewal attempts for the same certificate once retries are exhausted. */
const RENEW_THROTTLE_HOURS = 6;
const GATEWAY_OFFLINE_AFTER_SECONDS = 90;

/**
 * Certificate lifecycle engine on durable jobs (pg-boss):
 *  - lifecycle-scan (cron): finds certificates due for renewal or alert and queues
 *    one job per certificate. Deduplicated, so no CA hammering and no alert spam.
 *  - certificate-renew: renews one certificate; retried with backoff; the final
 *    failure marks the certificate RENEWAL_FAILED and is audited.
 *  - certificate-expiry-alert: emails the tenant admin, at most once per day.
 *  - gateway-watchdog (every minute): marks silent gateways OFFLINE.
 */
@Injectable()
export class LifecycleSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(LifecycleSchedulerService.name);
  private readonly scanCron: string;
  private lastStats: SchedulerExecutionStats = {
    lastRunAt: new Date(0).toISOString(),
    nextRunInSeconds: 0,
    autoRenewedCerts: 0,
    offlineGateways: 0,
    criticalAlertsSent: 0,
    isEngineActive: false,
  };

  constructor(
    private readonly tenantContextService: TenantContextService,
    private readonly mailService: MailService,
    private readonly jobs: JobsService,
    config: ConfigService,
    @Inject(forwardRef(() => CertificatesService))
    private readonly certificatesService: CertificatesService,
    @Inject(forwardRef(() => GatewayJobsService))
    private readonly gatewayJobs: GatewayJobsService,
    @Inject(forwardRef(() => CertificateRequestsService))
    private readonly certificateRequests: CertificateRequestsService,
  ) {
    this.scanCron = config.get<string>('LIFECYCLE_SCAN_CRON') || '*/5 * * * *';
  }

  onModuleInit() {
    this.jobs.register<ScanJob>({
      name: QUEUE_LIFECYCLE_SCAN,
      cron: this.scanCron,
      retryLimit: 1,
      handler: async job => {
        await this.scan(job.data?.tenantId);
      },
    });
    this.jobs.register({
      name: QUEUE_GATEWAY_WATCHDOG,
      cron: '* * * * *',
      retryLimit: 0,
      handler: async () => {
        await this.markSilentGatewaysOffline();
      },
    });
    this.jobs.register<CertJob>({
      name: QUEUE_CERT_RENEW,
      retryLimit: 3,
      retryDelaySeconds: 600,
      retryBackoff: true,
      expireInSeconds: 1800,
      handler: job => this.renewCertificate(job),
    });
    this.jobs.register<CertJob>({
      name: QUEUE_EXPIRY_ALERT,
      retryLimit: 2,
      retryDelaySeconds: 300,
      handler: job => this.sendExpiryAlert(job.data),
    });
  }

  async getStatus(): Promise<SchedulerExecutionStats> {
    return {
      ...this.lastStats,
      nextRunInSeconds: this.secondsToNextScan(),
      isEngineActive: this.jobs.isRunning,
      queues: await this.jobs.queueSizes(),
    };
  }

  /** Manual trigger: scans now (one tenant, or all for platform admins) and queues the work. */
  async evaluateLifecycle(tenantId?: string): Promise<SchedulerExecutionStats> {
    const offline = tenantId ? 0 : await this.markSilentGatewaysOffline();
    const stats = await this.scan(tenantId);
    return { ...stats, offlineGateways: offline };
  }

  /** Finds due renewals and critical expiries and queues one deduplicated job per certificate. */
  async scan(tenantId?: string): Promise<SchedulerExecutionStats> {
    let renewalsQueued = 0;
    let alertsQueued = 0;

    const { due, critical } = await this.tenantContextService.withSystemContext(async client => {
      const scope = tenantId ? 'AND c.tenant_id = $1' : '';
      const params = tenantId ? [tenantId] : [];
      const dueRes = await client.query(
        `SELECT c.id, c.tenant_id FROM certificates c
          WHERE c.auto_renew = true
            AND c.status NOT IN ('REVOKED', 'RENEWAL_FAILED')
            AND c.not_after IS NOT NULL
            AND c.not_after <= NOW() + make_interval(days => COALESCE(c.renew_before_days, 30))
            ${scope}`,
        params,
      );
      const criticalRes = await client.query(
        `SELECT c.id, c.tenant_id FROM certificates c
          WHERE c.status <> 'REVOKED'
            AND c.not_after > NOW() AND c.not_after <= NOW() + INTERVAL '7 days'
            ${scope}`,
        params,
      );
      return { due: dueRes.rows, critical: criticalRes.rows };
    });

    for (const c of due) {
      const id = await this.jobs.send<CertJob>(
        QUEUE_CERT_RENEW,
        { tenantId: c.tenant_id, certificateId: c.id },
        { singletonKey: c.id, singletonHours: RENEW_THROTTLE_HOURS },
      );
      if (id) renewalsQueued++;
    }
    for (const c of critical) {
      const id = await this.jobs.send<CertJob>(
        QUEUE_EXPIRY_ALERT,
        { tenantId: c.tenant_id, certificateId: c.id },
        { singletonKey: c.id, singletonHours: 24 },
      );
      if (id) alertsQueued++;
    }

    if (renewalsQueued || alertsQueued) {
      this.logger.log(`Lifecycle scan${tenantId ? ` (tenant ${tenantId})` : ''}: ${renewalsQueued} renewal(s), ${alertsQueued} alert(s) queued`);
    }
    this.lastStats = {
      ...this.lastStats,
      lastRunAt: new Date().toISOString(),
      autoRenewedCerts: renewalsQueued,
      criticalAlertsSent: alertsQueued,
    };
    return { ...this.lastStats, nextRunInSeconds: this.secondsToNextScan(), isEngineActive: this.jobs.isRunning };
  }

  private async renewCertificate(job: PgBoss.JobWithMetadata<CertJob>): Promise<void> {
    const { tenantId, certificateId } = job.data;
    try {
      // Certificates installed through placements renew through the request workflow:
      // a new key on every substation, auto-approved when the product allows it.
      const placed = await this.tenantContextService.withTenantContext(tenantId, c =>
        c.query(`SELECT 1 FROM certificate_placements WHERE certificate_id = $1 LIMIT 1`, [certificateId]),
      );
      if (placed.rows[0]) {
        const r = await this.certificateRequests.createRenewalRequest(tenantId, certificateId, 'expiry window');
        this.logger.log(`Renewal request ${r.id} (${r.status}) for placed certificate ${certificateId}`);
        return;
      }
      const cert = await this.certificatesService.renew(tenantId, certificateId);
      this.logger.log(`Auto-renewed certificate ${cert.domain} (${certificateId})`);
    } catch (err: any) {
      const finalAttempt = job.retryCount >= job.retryLimit;
      this.logger.error(
        `Renewal attempt ${job.retryCount + 1}/${job.retryLimit + 1} failed for ${certificateId}: ${err.message}`,
      );
      if (finalAttempt) {
        await this.tenantContextService.withSystemContext(async client => {
          await client.query(`UPDATE certificates SET status = 'RENEWAL_FAILED', updated_at = NOW() WHERE id = $1 AND tenant_id = $2`, [
            certificateId,
            tenantId,
          ]);
          await client.query(
            `INSERT INTO audit_logs (tenant_id, actor_type, actor_id, actor_email, action, resource_type, resource_id, metadata, created_at)
             VALUES ($1, 'SYSTEM', 'clm-scheduler-engine', 'watchdog@clm.internal', 'CERT_RENEWAL_FAILED', 'CERTIFICATE', $2, $3, NOW())`,
            [tenantId, certificateId, JSON.stringify({ attempts: job.retryCount + 1, error: err.message, triggeredBy: 'certificate-renew job' })],
          );
        });
      }
      throw err; // let pg-boss record the failure and schedule the retry
    }
  }

  private async sendExpiryAlert({ tenantId, certificateId }: CertJob): Promise<void> {
    const row = await this.tenantContextService.withSystemContext(async client => {
      const res = await client.query(
        `SELECT c.domain, c.issuer, c.not_after, t.name AS tenant_name,
                (SELECT email FROM users u WHERE u.tenant_id = c.tenant_id AND u.role = 'TENANT_ADMIN' AND u.status = 'ACTIVE'
                  ORDER BY u.created_at LIMIT 1) AS admin_email
           FROM certificates c JOIN tenants t ON t.id = c.tenant_id
          WHERE c.id = $1 AND c.tenant_id = $2 AND c.status <> 'REVOKED' AND c.not_after > NOW()`,
        [certificateId, tenantId],
      );
      return res.rows[0];
    });
    if (!row || !row.admin_email) return; // renewed, revoked or nobody to notify
    const daysRemaining = Math.max(1, Math.ceil((new Date(row.not_after).getTime() - Date.now()) / 86_400_000));
    await this.mailService.sendCertificateExpiryWarning({
      email: row.admin_email,
      domain: row.domain,
      daysRemaining,
      expiryDate: new Date(row.not_after).toLocaleDateString(),
      issuer: row.issuer,
      tenantName: row.tenant_name,
      portalUrl: process.env.PORTAL_URL || 'http://localhost:3000',
    });
  }

  /**
   * Legacy agents: OFFLINE after 90 s without a heartbeat. Substations: health from
   * their own poll interval (LATE / MISSED / OFFLINE). OFFLINE transitions are audited.
   */
  async markSilentGatewaysOffline(): Promise<number> {
    const substationsOffline = await this.gatewayJobs.evaluateSubstationHealth();
    const rows = await this.tenantContextService.withSystemContext(async client => {
      const res = await client.query(
        `UPDATE gateways SET status = 'OFFLINE', updated_at = NOW()
          WHERE status = 'ONLINE' AND agent_kind = 'LEGACY'
            AND (last_heartbeat_at IS NULL OR last_heartbeat_at < NOW() - make_interval(secs => $1))
          RETURNING id, tenant_id, name, hostname, last_heartbeat_at`,
        [GATEWAY_OFFLINE_AFTER_SECONDS],
      );
      for (const gw of res.rows) {
        await client.query(
          `INSERT INTO audit_logs (tenant_id, actor_type, actor_id, actor_email, action, resource_type, resource_id, metadata, created_at)
           VALUES ($1, 'SYSTEM', 'clm-scheduler-engine', 'watchdog@clm.internal', 'GATEWAY_OFFLINE', 'GATEWAY', $2, $3, NOW())`,
          [
            gw.tenant_id,
            gw.id,
            JSON.stringify({
              gatewayName: gw.name,
              hostname: gw.hostname,
              lastHeartbeat: gw.last_heartbeat_at,
              reason: `No heartbeat for more than ${GATEWAY_OFFLINE_AFTER_SECONDS} seconds`,
            }),
          ],
        );
      }
      for (const gw of substationsOffline) {
        await client.query(
          `INSERT INTO audit_logs (tenant_id, actor_type, actor_id, actor_email, action, resource_type, resource_id, metadata, created_at)
           VALUES ($1, 'SYSTEM', 'clm-scheduler-engine', 'watchdog@clm.internal', 'GATEWAY_OFFLINE', 'GATEWAY', $2, $3, NOW())`,
          [gw.tenant_id, gw.id, JSON.stringify({ gatewayName: gw.name, reason: 'No poll for more than 4x the poll interval' })],
        );
      }
      return [...res.rows, ...substationsOffline];
    });
    for (const gw of rows) this.logger.warn(`Gateway ${gw.name} marked OFFLINE`);
    this.lastStats = { ...this.lastStats, offlineGateways: rows.length };
    return rows.length;
  }

  private secondsToNextScan(): number {
    // Default cron is every 5 minutes; for custom crons this is an estimate.
    const m = this.scanCron.match(/^\*\/(\d+) \* \* \* \*$/);
    const everyMin = m ? Number(m[1]) : 5;
    const now = new Date();
    const next = new Date(now);
    next.setUTCSeconds(0, 0);
    next.setUTCMinutes(Math.floor(now.getUTCMinutes() / everyMin) * everyMin + everyMin);
    return Math.max(0, Math.round((next.getTime() - now.getTime()) / 1000));
  }

  async sendTestAlert(
    tenantId: string,
    recipientEmail: string,
  ): Promise<{ success: boolean; message: string; recipient: string }> {
    let orgName = 'Your Organization';
    try {
      const orgRes = await this.tenantContextService.withSystemContext(async client => {
        return client.query('SELECT name FROM tenants WHERE id = $1 LIMIT 1;', [tenantId]);
      });
      if (orgRes.rows.length > 0) {
        orgName = orgRes.rows[0].name;
      }
    } catch {
      // fallback
    }

    const testDomain = 'api.production.yourcompany.com';
    const sent = await this.mailService.sendCertificateExpiryWarning({
      email: recipientEmail,
      domain: testDomain,
      daysRemaining: 5,
      expiryDate: new Date(Date.now() + 5 * 86400000).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }),
      issuer: 'DigiCert Global Root G2',
      tenantName: orgName,
      portalUrl: process.env.PORTAL_URL || 'http://localhost:3000',
    });

    return {
      success: sent,
      message: sent
        ? `Test alert sent to ${recipientEmail}`
        : `Test alert NOT sent to ${recipientEmail}: SMTP is not configured or the mail server rejected it.`,
      recipient: recipientEmail,
    };
  }
}


