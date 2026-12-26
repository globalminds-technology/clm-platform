import { BadRequestException, Injectable, Logger, OnModuleInit, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type PgBoss = require('pg-boss');
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { MailService } from '../../shared/mail/mail.service';
import { JobsService } from '../../shared/jobs/jobs.service';
import { CertificateRequestsService } from '../workflow/requests.service';
import { CertificatesService } from '../certificates/certificates.service';
import { GatewayJobsService } from '../gateways/gateway-jobs.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CertStatus, Permission, ROLE_PERMISSIONS } from '@clm/shared-types';
import { chatKind, parseRecipients, postChatMessage, validateChatWebhook } from '../../shared/notify/webhooks';

export const QUEUE_LIFECYCLE_SCAN = 'lifecycle-scan';
export const QUEUE_GATEWAY_WATCHDOG = 'gateway-watchdog';
export const QUEUE_CERT_RENEW = 'certificate-renew';
export const QUEUE_EXPIRY_ALERT = 'certificate-expiry-alert';

interface CertJob {
  tenantId: string;
  certificateId: string;
}

interface AlertJob extends CertJob {
  /** Milestone (days) this alert is for. */
  level?: number;
}

/** Alert milestones below the tenant's own threshold. */
const ALERT_MILESTONES = [14, 7, 3, 1];
const BLOCKED_TENANT_STATUSES = ['SUSPENDED', 'DEACTIVATED', 'DECOMMISSIONED', 'REJECTED'];

/**
 * The milestone a certificate with `daysLeft` days is at: the smallest of the
 * tenant threshold and 14/7/3/1 days that is still >= daysLeft.
 */
export function alertLevel(daysLeft: number, threshold: number): number | null {
  const steps = [...new Set([threshold, ...ALERT_MILESTONES.filter(m => m < threshold)])].sort((a, b) => b - a);
  let level: number | null = null;
  for (const m of steps) if (daysLeft <= m) level = m;
  return level;
}

export interface AlertDelivery {
  email: { sent: boolean; recipients: string[]; detail: string };
  chat: { sent: boolean; kind: string | null; detail: string };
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
    private readonly notifications: NotificationsService,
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
    this.jobs.register<AlertJob>({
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
            AND c.tracking_mode IS DISTINCT FROM 'MONITORED'
            AND c.status NOT IN ('REVOKED', 'RENEWAL_FAILED')
            AND c.not_after IS NOT NULL
            AND c.not_after <= NOW() + make_interval(days => COALESCE(c.renew_before_days, 30))
            ${scope}`,
        params,
      );
      const criticalRes = await client.query(
        `SELECT c.id, c.tenant_id, c.not_after, c.expiry_alert_not_after, c.expiry_alert_level,
                COALESCE(ts.alert_threshold_days, 7) AS threshold
           FROM certificates c
           JOIN tenants t ON t.id = c.tenant_id
           LEFT JOIN tenant_settings ts ON ts.tenant_id = c.tenant_id
          WHERE c.status <> 'REVOKED'
            AND t.status <> ALL($${params.length + 1}::text[])
            AND c.not_after > NOW()
            AND c.not_after <= NOW() + make_interval(days => GREATEST(COALESCE(ts.alert_threshold_days, 7), 1))
            -- An ACME client gets a new certificate at each renewal: the one it replaced is no reason to alert.
            -- Only the same client account counts, so another server with the same names does not hide this one.
            AND NOT (c.tracking_mode = 'ACME_CLIENT' AND EXISTS (
              SELECT 1 FROM acme_orders mine
                JOIN acme_orders newer ON newer.account_id = mine.account_id AND newer.tenant_id = mine.tenant_id
                JOIN certificates n ON n.id = newer.certificate_id
               WHERE mine.certificate_id = c.id AND n.id <> c.id AND n.status <> 'REVOKED' AND n.certificate_pem IS NOT NULL
                 AND n.not_after > c.not_after AND n.sans @> c.sans AND n.sans <@ c.sans))
            ${scope}`,
        [...params, BLOCKED_TENANT_STATUSES],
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
      const notAfter = new Date(c.not_after);
      const daysLeft = Math.max(0, Math.ceil((notAfter.getTime() - Date.now()) / 86_400_000));
      const level = alertLevel(daysLeft, Number(c.threshold));
      if (level === null) continue;
      const sameExpiry = c.expiry_alert_not_after && new Date(c.expiry_alert_not_after).getTime() === notAfter.getTime();
      if (sameExpiry && c.expiry_alert_level !== null && Number(c.expiry_alert_level) <= level) continue; // already told
      const id = await this.jobs.send<AlertJob>(
        QUEUE_EXPIRY_ALERT,
        { tenantId: c.tenant_id, certificateId: c.id, level },
        { singletonKey: `${c.id}:${level}:${notAfter.getTime()}`, singletonHours: 24 },
      );
      if (id) alertsQueued++;
    }

    // Renewals that still wait for a person: remind the approvers, then the admins (once per milestone).
    try {
      const reminded = await this.certificateRequests.sendApprovalReminders();
      if (reminded) this.logger.log(`Approval reminders sent for ${reminded} request(s)`);
    } catch (e: any) {
      this.logger.warn(`Approval reminders failed: ${e.message}`);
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
      // These renew through the request workflow, auto-approved when the product allows it:
      // placed certificates (a new key on every substation), and requested ones held for the owner (same CSR).
      const byRequest = await this.tenantContextService.withTenantContext(tenantId, c =>
        c.query(
          `SELECT 1 FROM certificates c WHERE c.id = $1 AND (
             EXISTS (SELECT 1 FROM certificate_placements p WHERE p.certificate_id = c.id)
             OR (c.renewal_csr IS NOT NULL AND EXISTS (SELECT 1 FROM certificate_requests r WHERE r.certificate_id = c.id AND r.request_type <> 'IMPORT' AND r.status = 'ISSUED')))`,
          [certificateId],
        ),
      );
      if (byRequest.rows[0]) {
        const r = await this.certificateRequests.createRenewalRequest(tenantId, certificateId, 'expiry window');
        this.logger.log(`Renewal request ${r.id} (${r.status}) for certificate ${certificateId}`);
        return;
      }
      // Without placements the owner holds the key. If we cannot renew alone, ask; the current certificate stays as it is.
      const state = await this.certificatesService.directRenewalState(tenantId, certificateId);
      if (state !== 'READY') {
        await this.tellOwners(tenantId, certificateId, state);
        return;
      }
      const cert = await this.certificatesService.renew(tenantId, certificateId);
      if (cert.status !== CertStatus.ACTIVE) return; // the CA has not issued it yet
      this.logger.log(`Auto-renewed certificate ${cert.domain} (${certificateId})`);
      await this.tellOwners(tenantId, certificateId, 'RENEWED');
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
        await this.notifyRenewalFailed(tenantId, certificateId, err.message).catch(e =>
          this.logger.warn(`Renewal-failure alert for ${certificateId} not delivered: ${e.message}`),
        );
      }
      throw err; // let pg-boss record the failure and schedule the retry
    }
  }

  private async sendExpiryAlert({ tenantId, certificateId, level }: AlertJob): Promise<void> {
    const row = await this.tenantContextService.withSystemContext(async client => {
      const res = await client.query(
        `SELECT c.domain, c.issuer, c.not_after, c.expiry_alert_not_after, c.expiry_alert_level, t.name AS tenant_name,
                COALESCE(ts.alert_threshold_days, 7) AS threshold
           FROM certificates c JOIN tenants t ON t.id = c.tenant_id
           LEFT JOIN tenant_settings ts ON ts.tenant_id = c.tenant_id
          WHERE c.id = $1 AND c.tenant_id = $2 AND c.status <> 'REVOKED' AND c.not_after > NOW()
            AND t.status <> ALL($3::text[])`,
        [certificateId, tenantId, BLOCKED_TENANT_STATUSES],
      );
      return res.rows[0];
    });
    if (!row) return; // renewed, revoked, expired or tenant inactive
    const notAfter = new Date(row.not_after);
    const daysRemaining = Math.max(1, Math.ceil((notAfter.getTime() - Date.now()) / 86_400_000));
    const current = alertLevel(daysRemaining, Number(row.threshold)) ?? level ?? daysRemaining;
    const sameExpiry = row.expiry_alert_not_after && new Date(row.expiry_alert_not_after).getTime() === notAfter.getTime();
    if (sameExpiry && row.expiry_alert_level !== null && Number(row.expiry_alert_level) <= current) return;

    const portalUrl = process.env.PORTAL_URL || 'http://localhost:3000';
    const expiryDate = notAfter.toUTCString().replace(/ \d\d:\d\d:\d\d GMT$/, '');
    const delivery = await this.deliver(tenantId, {
      email: to =>
        this.mailService.sendCertificateExpiryWarning({
          email: to, domain: row.domain, daysRemaining, expiryDate, issuer: row.issuer || 'Unknown', tenantName: row.tenant_name, portalUrl,
        }),
      chat: {
        title: `Certificate for ${row.domain} expires in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}`,
        lines: [`Organization: ${row.tenant_name}`, `Expires: ${expiryDate}`, `Issuer: ${row.issuer || 'Unknown'}`],
        link: { label: 'Open the CLM portal', url: portalUrl },
      },
    });
    // A chat channel that failed with no email delivered: let the job retry.
    if (!delivery.email.sent && delivery.chat.kind && !delivery.chat.sent) throw new Error(`Alert not delivered: ${delivery.chat.detail}`);

    await this.tenantContextService.withSystemContext(async client => {
      await client.query(
        `UPDATE certificates SET expiry_alert_not_after = $3, expiry_alert_level = $4 WHERE id = $1 AND tenant_id = $2`,
        [certificateId, tenantId, notAfter, current],
      );
      await client.query(
        `INSERT INTO audit_logs (tenant_id, actor_type, actor_id, actor_email, action, resource_type, resource_id, metadata, created_at)
         VALUES ($1, 'SYSTEM', 'clm-scheduler-engine', 'watchdog@clm.internal', 'CERT_EXPIRY_ALERT_SENT', 'CERTIFICATE', $2, $3, NOW())`,
        [tenantId, certificateId, JSON.stringify({ domain: row.domain, daysRemaining, milestone: current, email: delivery.email, chat: delivery.chat })],
      );
    });
  }

  /** Tells everyone who may deploy what their part is, once per certificate validity (bell and email). */
  private async tellOwners(tenantId: string, certificateId: string, what: 'RENEWED' | 'NEEDS_CSR' | 'PAID_CA' | 'BY_HAND'): Promise<void> {
    try {
      const { domain, notAfter } = await this.certificatesService.findById(tenantId, certificateId);
      const expires = notAfter ? new Date(notAfter).toUTCString() : 'unknown';
      const [title, body] = {
        RENEWED: [`Renewed, install it: ${domain}`, 'CertFlow renewed this certificate for the key you already have. Open the certificate, download the PEM bundle and put it on your server.'],
        NEEDS_CSR: [`Needs a CSR to renew: ${domain}`, `It expires ${expires}. It has no substation, so CertFlow needs a CSR from your server. Open the certificate and press Renew Certificate.`],
        PAID_CA: [`Renewal waits for you: ${domain}`, `It expires ${expires}. This CA charges for each certificate, so a person must start the renewal. Open the certificate and press Renew Certificate.`],
        BY_HAND: [`Renewal waits for you: ${domain}`, `It expires ${expires}. It has no substation, so a person must start the renewal. Open the certificate and press Renew Certificate.`],
      }[what] as [string, string];
      const roles = Object.entries(ROLE_PERMISSIONS)
        .filter(([role, perms]) => role !== 'SUPER_ADMIN' && (perms as readonly string[]).includes(Permission.CERTIFICATE_DEPLOY))
        .map(([role]) => role);
      const portal = (process.env.PORTAL_URL || 'http://localhost:3000').replace(/\/$/, '');
      await this.notifications.notify(tenantId, await this.notifications.usersWithRoles(tenantId, roles), {
        kind: `DIRECT_${what}`, title, body, linkTab: 'certificates', dedupeKey: `direct:${what}:${certificateId}:${notAfter ?? ''}`, emailText: `${body}\n${portal}`,
      });
    } catch (e: any) {
      this.logger.warn(`Could not tell the owners of ${certificateId} (${what}): ${e.message}`);
    }
  }

  private async notifyRenewalFailed(tenantId: string, certificateId: string, error: string) {
    const row = await this.tenantContextService.withSystemContext(async client =>
      (await client.query(
        `SELECT c.domain, c.not_after, t.name AS tenant_name FROM certificates c JOIN tenants t ON t.id = c.tenant_id WHERE c.id = $1 AND c.tenant_id = $2`,
        [certificateId, tenantId],
      )).rows[0],
    );
    if (!row) return;
    const portalUrl = process.env.PORTAL_URL || 'http://localhost:3000';
    const expires = row.not_after ? new Date(row.not_after).toUTCString() : 'unknown';
    const title = `Automatic renewal failed for ${row.domain}`;
    const lines = [`Organization: ${row.tenant_name}`, `Current certificate expires: ${expires}`, `Last error: ${String(error).slice(0, 300)}`, 'Renew it manually from the portal before it expires.'];
    await this.deliver(tenantId, {
      email: to => this.mailService.sendSecurityAlert(to, `[ACTION NEEDED] ${title}`, [title, '', ...lines, '', portalUrl].join('\n')),
      chat: { title, lines, link: { label: 'Open the CLM portal', url: portalUrl } },
    });
  }

  /**
   * Sends to the tenant's alert recipients (else its active admins) and its
   * Slack/Teams webhook, as saved on the Alerts screen.
   */
  private async deliver(
    tenantId: string,
    msg: { email: (to: string) => Promise<boolean>; chat: { title: string; lines: string[]; link?: { label: string; url: string } } },
    override?: { recipients?: string[]; webhookUrl?: string },
  ): Promise<AlertDelivery> {
    const target = await this.alertTargets(tenantId);
    const recipients = override?.recipients ?? target.recipients;
    const webhook = override?.webhookUrl ?? target.webhookUrl;

    const out: AlertDelivery = {
      email: { sent: false, recipients, detail: '' },
      chat: { sent: false, kind: webhook ? chatKind(webhook) : null, detail: webhook ? '' : 'No Slack/Teams webhook saved' },
    };
    if (!recipients.length) out.email.detail = 'No recipient and no active tenant admin';
    else if (!this.mailService.canSend) out.email.detail = 'Email is not configured on the server (SMTP)';
    else {
      let ok = 0;
      for (const to of recipients) if (await msg.email(to).catch(() => false)) ok++;
      out.email.sent = ok > 0;
      out.email.detail = ok === recipients.length ? 'Sent' : `Sent to ${ok} of ${recipients.length}${this.mailService.lastError ? '. ' + this.mailService.lastError : ''}`;
    }
    if (webhook && out.chat.kind) {
      try {
        await postChatMessage(webhook, msg.chat);
        out.chat.sent = true;
        out.chat.detail = 'Sent';
      } catch (err: any) {
        out.chat.detail = err.message;
      }
    }
    return out;
  }

  private async alertTargets(tenantId: string): Promise<{ recipients: string[]; webhookUrl: string }> {
    return this.tenantContextService.withSystemContext(async client => {
      const s = (await client.query(`SELECT alert_recipient_email, slack_webhook_url FROM tenant_settings WHERE tenant_id = $1`, [tenantId])).rows[0];
      let recipients: string[] = [];
      try {
        recipients = parseRecipients(s?.alert_recipient_email);
      } catch {
        recipients = [];
      }
      if (!recipients.length) {
        recipients = (
          await client.query(
            `SELECT email FROM users WHERE tenant_id = $1 AND role = 'TENANT_ADMIN' AND status = 'ACTIVE' ORDER BY created_at LIMIT 5`,
            [tenantId],
          )
        ).rows.map(r => String(r.email).toLowerCase());
      }
      return { recipients, webhookUrl: s?.slack_webhook_url || '' };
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

  /**
   * Sends a clearly marked test through the alert settings: the saved ones, or
   * the values on the form when given. Email goes only to the saved recipients or
   * to people in the organization, so this cannot be used to mail anyone.
   */
  async sendTestAlert(
    tenantId: string,
    user: { email?: string },
    form: { recipientEmail?: string; webhookUrl?: string } = {},
  ): Promise<AlertDelivery & { message: string }> {
    const saved = await this.alertTargets(tenantId);
    let recipients = form.recipientEmail !== undefined ? parseRecipients(form.recipientEmail) : saved.recipients;
    if (!recipients.length && user.email) recipients = [user.email.toLowerCase()];
    const allowed = await this.tenantContextService.withSystemContext(async client => {
      const savedRaw = (await client.query(`SELECT alert_recipient_email FROM tenant_settings WHERE tenant_id = $1`, [tenantId])).rows[0]?.alert_recipient_email;
      let savedList: string[] = [];
      try {
        savedList = parseRecipients(savedRaw);
      } catch {
        savedList = [];
      }
      const members = (
        await client.query(`SELECT lower(email) AS email FROM users WHERE tenant_id = $1 AND status IN ('ACTIVE', 'INVITED') AND lower(email) = ANY($2::text[])`, [
          tenantId,
          recipients,
        ])
      ).rows.map(r => r.email);
      return new Set([...savedList, ...members]);
    });
    const outside = recipients.filter(r => !allowed.has(r));
    if (outside.length) {
      throw new BadRequestException(`Save ${outside.join(', ')} as the alert recipient first, then send the test`);
    }
    const webhookUrl = form.webhookUrl !== undefined ? await validateChatWebhook(form.webhookUrl) : saved.webhookUrl;

    const tenantName =
      (await this.tenantContextService.withSystemContext(c => c.query(`SELECT name FROM tenants WHERE id = $1`, [tenantId]))).rows[0]?.name ||
      'Your organization';
    const portalUrl = process.env.PORTAL_URL || 'http://localhost:3000';
    const expiry = new Date(Date.now() + 5 * 86_400_000).toUTCString().replace(/ \d\d:\d\d:\d\d GMT$/, '');
    const result = await this.deliver(
      tenantId,
      {
        email: to =>
          this.mailService.sendCertificateExpiryWarning({
            email: to, domain: 'test.example.com', daysRemaining: 5, expiryDate: expiry, issuer: 'Sample CA (test)', tenantName, portalUrl, test: true,
          }),
        chat: {
          title: 'Test alert from CLM: your alert settings work',
          lines: [`Organization: ${tenantName}`, 'Real alerts look like this: "Certificate for example.com expires in 5 days". No action is needed.'],
          link: { label: 'Open the CLM portal', url: portalUrl },
        },
      },
      { recipients, webhookUrl },
    );
    const parts = [
      result.email.sent ? `email sent to ${recipients.join(', ')}` : `email not sent (${result.email.detail})`,
      result.chat.kind ? (result.chat.sent ? `${result.chat.kind === 'SLACK' ? 'Slack' : 'Teams'} message sent` : `chat not sent (${result.chat.detail})`) : null,
    ].filter(Boolean);
    return { ...result, message: `Test alert: ${parts.join('; ')}` };
  }
}


