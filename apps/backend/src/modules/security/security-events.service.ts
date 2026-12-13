import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import * as crypto from 'crypto';
import * as dns from 'dns/promises';
import * as net from 'net';
import type { ChainVerification, SecurityAlert, SecurityCategory, SecurityEvent, SecurityOverview, SecuritySeverity } from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { JobsService } from '../../shared/jobs/jobs.service';
import { MailService } from '../../shared/mail/mail.service';
import { CryptoService } from '../../shared/crypto/crypto.service';

export interface SecurityEventInput {
  tenantId?: string | null;
  category: SecurityCategory;
  eventType: string;
  severity: SecuritySeverity;
  outcome?: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  actorId?: string | null;
  actorEmail?: string | null;
  sourceIp?: string | null;
  userAgent?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  message: string;
  details?: Record<string, unknown>;
}

const SEV_RANK: Record<string, number> = { INFO: 0, LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
const NO_TENANT = '00000000-0000-0000-0000-000000000000';

/** Anomaly rules, evaluated when the matching event is recorded. */
export const ANOMALY_RULES = [
  { rule: 'BRUTE_FORCE_ACCOUNT', severity: 'HIGH', description: '10+ failed sign-ins for one account within 15 minutes' },
  { rule: 'BRUTE_FORCE_SOURCE', severity: 'HIGH', description: '20+ failed sign-ins from one IP address within 15 minutes' },
  { rule: 'LOGIN_AFTER_FAILURES', severity: 'HIGH', description: 'Successful sign-in right after 5+ failures for the same account' },
  { rule: 'NEW_IP_ADMIN_LOGIN', severity: 'LOW', description: 'An administrator signed in from an IP address not seen for 30 days' },
  { rule: 'ACCESS_PROBING', severity: 'MEDIUM', description: '20+ permission denials for one user within 15 minutes' },
  { rule: 'DEPLOYMENT_ROLLBACKS', severity: 'MEDIUM', description: '3+ certificate installs rolled back within 1 hour' },
  { rule: 'MASS_REVOCATION', severity: 'HIGH', description: '10+ certificates revoked within 1 hour' },
  { rule: 'KEY_IMPORT_BURST', severity: 'MEDIUM', description: '10+ private keys imported within 1 hour' },
  { rule: 'ADMIN_CHANGE_BURST', severity: 'MEDIUM', description: '15+ security-relevant admin changes by one user within 10 minutes' },
  { rule: 'EVENT_CHAIN_BROKEN', severity: 'CRITICAL', description: 'The security event hash chain does not verify (events edited or deleted)' },
] as const;

/** Stable JSON (sorted keys) so the hash survives JSONB key reordering. */
function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  return `{${Object.keys(v as object)
    .sort()
    .map(k => `${JSON.stringify(k)}:${stable((v as any)[k])}`)
    .join(',')}}`;
}

function eventHash(prev: string | null, e: Record<string, any>): string {
  const canonical = stable([
    e.tenant_id ?? null, new Date(e.occurred_at).toISOString(), e.category, e.event_type, e.severity, e.outcome,
    e.actor_id ?? null, e.actor_email ?? null, e.source_ip ?? null, e.user_agent ?? null, e.target_type ?? null, e.target_id ?? null,
    e.message, e.details ?? {},
  ]);
  return crypto.createHash('sha256').update((prev ?? '') + canonical).digest('hex');
}

/**
 * Security event log for the SOC: append-only, hash-chained per tenant, forwarded to the
 * tenant's SIEM webhook (HMAC-signed) and to the process log (one JSON line per event,
 * tag SECURITY_EVENT) for log shippers. Anomaly rules raise de-duplicated alerts that
 * are e-mailed and posted to Slack.
 */
@Injectable()
export class SecurityEventsService implements OnModuleInit {
  private readonly logger = new Logger('SecurityEvents');
  private settingsCache = new Map<string, { at: number; v: any }>();

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly jobs: JobsService,
    private readonly mail: MailService,
    private readonly cryptoService: CryptoService,
  ) {}

  onModuleInit() {
    this.jobs.register({
      name: 'security-chain-verify',
      cron: '17 3 * * *',
      retryLimit: 1,
      handler: async () => {
        await this.verifyAllChains();
      },
    });
  }

  // ---------------------------------------------------------------- record
  /** Records an event. Never throws: security logging must not break the request. */
  async record(input: SecurityEventInput): Promise<void> {
    try {
      const ev = await this.insert(input);
      this.logger.log(JSON.stringify({ tag: 'SECURITY_EVENT', ...this.map(ev) }));
      void this.forward(ev).catch(() => undefined);
      if (input.category !== 'ANOMALY') await this.evaluate(ev);
    } catch (err: any) {
      this.logger.error(`could not record security event ${input.eventType}: ${err.message}`);
    }
  }

  private async insert(i: SecurityEventInput): Promise<any> {
    const tenantId = i.tenantId || null;
    return this.tenantContext.withSystemContext(async c => {
      // Serialise writers per tenant so the chain stays linear.
      await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`secev:${tenantId ?? 'platform'}`]);
      const last = await c.query(
        `SELECT hash FROM security_events WHERE tenant_id IS NOT DISTINCT FROM $1::uuid ORDER BY seq DESC LIMIT 1`,
        [tenantId],
      );
      const prev: string | null = last.rows[0]?.hash ?? null;
      const row = {
        tenant_id: tenantId,
        occurred_at: new Date(),
        category: i.category,
        event_type: i.eventType,
        severity: i.severity,
        outcome: i.outcome ?? 'SUCCESS',
        actor_id: i.actorId && /^[0-9a-f-]{36}$/i.test(i.actorId) ? i.actorId : null,
        actor_email: i.actorEmail?.slice(0, 255) ?? null,
        source_ip: i.sourceIp?.slice(0, 64) ?? null,
        user_agent: i.userAgent?.slice(0, 255) ?? null,
        target_type: i.targetType?.slice(0, 40) ?? null,
        target_id: i.targetId ? String(i.targetId).slice(0, 128) : null,
        message: i.message.slice(0, 2000),
        details: JSON.parse(JSON.stringify(i.details ?? {})),
      };
      const hash = eventHash(prev, row);
      const res = await c.query(
        `INSERT INTO security_events (tenant_id, occurred_at, category, event_type, severity, outcome, actor_id, actor_email, source_ip,
                                      user_agent, target_type, target_id, message, details, prev_hash, hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING *`,
        [row.tenant_id, row.occurred_at, row.category, row.event_type, row.severity, row.outcome, row.actor_id, row.actor_email, row.source_ip,
          row.user_agent, row.target_type, row.target_id, row.message, JSON.stringify(row.details), prev, hash],
      );
      return res.rows[0];
    });
  }

  // ---------------------------------------------------------------- anomaly rules
  private async count(sql: string, params: unknown[]): Promise<number> {
    return this.tenantContext.withSystemContext(async c => Number((await c.query(sql, params)).rows[0]?.n || 0));
  }

  private async evaluate(ev: any) {
    const t = ev.tenant_id;
    const recent = (type: string, minutes: number, extra: string, params: unknown[]) =>
      this.count(
        `SELECT COUNT(*) AS n FROM security_events WHERE event_type = $1 AND occurred_at > NOW() - make_interval(mins => $2) ${extra}`,
        [type, minutes, ...params],
      );
    switch (ev.event_type) {
      case 'LOGIN_FAILED': {
        if (ev.actor_email) {
          const n = await recent('LOGIN_FAILED', 15, 'AND lower(actor_email) = lower($3)', [ev.actor_email]);
          if (n >= 10) await this.raise(t, 'BRUTE_FORCE_ACCOUNT', ev.actor_email.toLowerCase(), `Repeated failed sign-ins for ${ev.actor_email}`, { failures15m: n, lastIp: ev.source_ip });
        }
        if (ev.source_ip) {
          const n = await recent('LOGIN_FAILED', 15, 'AND source_ip = $3', [ev.source_ip]);
          // Per source IP the attack can span tenants: raise it at platform level.
          if (n >= 20) await this.raise(null, 'BRUTE_FORCE_SOURCE', ev.source_ip, `Password guessing from ${ev.source_ip}`, { failures15m: n });
        }
        break;
      }
      case 'LOGIN_SUCCEEDED': {
        if (ev.actor_email) {
          const n = await recent('LOGIN_FAILED', 15, 'AND lower(actor_email) = lower($3)', [ev.actor_email]);
          if (n >= 5) await this.raise(t, 'LOGIN_AFTER_FAILURES', ev.actor_email.toLowerCase(), `${ev.actor_email} signed in after ${n} failed attempts`, { failures15m: n, ip: ev.source_ip });
        }
        const role = String(ev.details?.role || '');
        if (ev.actor_id && ev.source_ip && ['TENANT_ADMIN', 'SUPER_ADMIN', 'SECURITY_LEAD', 'SAAS_OPERATOR'].includes(role)) {
          const before = await this.count(
            `SELECT COUNT(*) FILTER (WHERE source_ip = $2) AS n, COUNT(*) AS total FROM security_events
              WHERE event_type = 'LOGIN_SUCCEEDED' AND actor_id = $1 AND id <> $3 AND occurred_at > NOW() - INTERVAL '30 days'`,
            [ev.actor_id, ev.source_ip, ev.id],
          );
          const total = await this.count(
            `SELECT COUNT(*) AS n FROM security_events WHERE event_type = 'LOGIN_SUCCEEDED' AND actor_id = $1 AND id <> $2`,
            [ev.actor_id, ev.id],
          );
          if (before === 0 && total > 0) await this.raise(t, 'NEW_IP_ADMIN_LOGIN', `${ev.actor_id}:${ev.source_ip}`, `${ev.actor_email} (${role}) signed in from a new IP address`, { ip: ev.source_ip, userAgent: ev.user_agent });
        }
        break;
      }
      case 'PERMISSION_DENIED': {
        if (!ev.actor_id) break;
        const n = await recent('PERMISSION_DENIED', 15, 'AND actor_id = $3', [ev.actor_id]);
        if (n >= 20) await this.raise(t, 'ACCESS_PROBING', ev.actor_id, `${ev.actor_email || ev.actor_id} keeps calling actions they are not allowed to use`, { denials15m: n, lastPath: ev.details?.path });
        break;
      }
      case 'INSTALL_ROLLED_BACK': {
        const n = await recent('INSTALL_ROLLED_BACK', 60, 'AND tenant_id = $3', [t]);
        if (n >= 3) await this.raise(t, 'DEPLOYMENT_ROLLBACKS', 'tenant', `${n} certificate installs were rolled back in the last hour`, { rollbacks1h: n });
        break;
      }
      case 'CERT_REVOKED': {
        const n = await recent('CERT_REVOKED', 60, 'AND tenant_id = $3', [t]);
        if (n >= 10) await this.raise(t, 'MASS_REVOCATION', 'tenant', `${n} certificates revoked in the last hour`, { revocations1h: n, lastActor: ev.actor_email });
        break;
      }
      case 'KEY_IMPORTED': {
        const n = await recent('KEY_IMPORTED', 60, 'AND tenant_id = $3', [t]);
        if (n >= 10) await this.raise(t, 'KEY_IMPORT_BURST', 'tenant', `${n} private keys imported in the last hour`, { imports1h: n });
        break;
      }
    }
    if (ev.category === 'ADMIN' && ev.actor_id) {
      const n = await this.count(
        `SELECT COUNT(*) AS n FROM security_events WHERE category = 'ADMIN' AND actor_id = $1 AND occurred_at > NOW() - INTERVAL '10 minutes'`,
        [ev.actor_id],
      );
      if (n >= 15) await this.raise(t, 'ADMIN_CHANGE_BURST', ev.actor_id, `${ev.actor_email || ev.actor_id} made ${n} security-relevant changes in 10 minutes`, { changes10m: n });
    }
  }

  /** Opens (or bumps) a de-duplicated alert; notifies once when it opens. */
  async raise(tenantId: string | null, rule: string, key: string, title: string, details: Record<string, unknown>) {
    const def = ANOMALY_RULES.find(r => r.rule === rule);
    const severity = def?.severity ?? 'MEDIUM';
    const row = await this.tenantContext.withSystemContext(async c =>
      (
        await c.query(
          `INSERT INTO security_alerts (tenant_id, rule, dedupe_key, severity, title, details)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT ((COALESCE(tenant_id, '${NO_TENANT}'::uuid)), rule, dedupe_key) WHERE status <> 'RESOLVED'
           DO UPDATE SET event_count = security_alerts.event_count + 1, last_seen_at = NOW(), details = EXCLUDED.details
           RETURNING *, (xmax = 0) AS inserted`,
          [tenantId, rule, key.slice(0, 255), severity, title.slice(0, 255), JSON.stringify(details)],
        )
      ).rows[0],
    );
    if (!row?.inserted) return;
    await this.record({
      tenantId, category: 'ANOMALY', eventType: `ALERT_${rule}`, severity: severity as SecuritySeverity, outcome: 'FAILURE',
      targetType: 'security_alert', targetId: row.id, message: title, details,
    });
    await this.notify(row).catch(err => this.logger.warn(`alert notification failed: ${err.message}`));
  }

  private async notify(alert: any) {
    let email = process.env.PLATFORM_SECURITY_EMAIL || '';
    let slack = '';
    if (alert.tenant_id) {
      const s = await this.settings(alert.tenant_id);
      email = s?.alert_recipient_email || email;
      slack = s?.slack_webhook_url || '';
    }
    const text = `[CertFlow security] ${alert.severity}: ${alert.title}\nRule: ${alert.rule}\nDetails: ${JSON.stringify(alert.details)}`;
    if (email) await this.mail.sendSecurityAlert(email, `[${alert.severity}] ${alert.title}`, text).catch(() => undefined);
    if (slack.startsWith('https://hooks.slack.com/')) {
      await fetch(slack, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(5000) }).catch(() => undefined);
    }
    await this.tenantContext.withSystemContext(c => c.query(`UPDATE security_alerts SET notified_at = NOW() WHERE id = $1`, [alert.id]));
  }

  // ---------------------------------------------------------------- SIEM forwarding
  private async settings(tenantId: string) {
    const hit = this.settingsCache.get(tenantId);
    if (hit && Date.now() - hit.at < 60_000) return hit.v;
    const v = await this.tenantContext.withSystemContext(async c =>
      (await c.query(
        `SELECT alert_recipient_email, slack_webhook_url, siem_webhook_url, siem_secret_enc, siem_min_severity FROM tenant_settings WHERE tenant_id = $1`,
        [tenantId],
      )).rows[0] ?? null,
    );
    this.settingsCache.set(tenantId, { at: Date.now(), v });
    return v;
  }

  private async forward(ev: any) {
    if (!ev.tenant_id) return;
    const s = await this.settings(ev.tenant_id);
    if (!s?.siem_webhook_url || !s.siem_secret_enc) return;
    if (SEV_RANK[ev.severity]! < SEV_RANK[s.siem_min_severity || 'LOW']!) return;
    await this.post(s.siem_webhook_url, this.secret(s.siem_secret_enc), { type: 'certflow.security_event', event: this.map(ev) });
  }

  private secret(enc: any): string {
    return this.cryptoService.decryptAes256Gcm(enc.ciphertext, enc.iv, enc.tag);
  }

  private async post(url: string, secret: string, body: unknown) {
    await assertPublicHttps(url);
    const payload = JSON.stringify(body);
    const ts = Math.floor(Date.now() / 1000).toString();
    const sig = crypto.createHmac('sha256', secret).update(`${ts}.${payload}`).digest('hex');
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json', 'x-certflow-timestamp': ts, 'x-certflow-signature': `sha256=${sig}` },
      body: payload,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`SIEM endpoint answered ${res.status}`);
  }

  async updateSiem(tenantId: string, dto: { webhookUrl?: string; minSeverity?: SecuritySeverity; rotateSecret?: boolean }) {
    if (dto.webhookUrl) await assertPublicHttps(dto.webhookUrl);
    let secret: string | undefined;
    const cur = await this.settings(tenantId);
    const sets: string[] = [];
    const vals: unknown[] = [tenantId];
    if (dto.webhookUrl !== undefined) {
      vals.push(dto.webhookUrl);
      sets.push(`siem_webhook_url = $${vals.length}`);
    }
    if (dto.minSeverity) {
      vals.push(dto.minSeverity);
      sets.push(`siem_min_severity = $${vals.length}`);
    }
    if (dto.rotateSecret || (dto.webhookUrl && !cur?.siem_secret_enc)) {
      secret = `whsec_${crypto.randomBytes(24).toString('base64url')}`;
      vals.push(JSON.stringify(this.cryptoService.encryptAes256Gcm(secret)));
      sets.push(`siem_secret_enc = $${vals.length}`);
    }
    if (sets.length) {
      await this.tenantContext.withTenantContext(tenantId, c =>
        c.query(
          `INSERT INTO tenant_settings (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING;`,
          [tenantId],
        ).then(() => c.query(`UPDATE tenant_settings SET ${sets.join(', ')}, updated_at = NOW() WHERE tenant_id = $1`, vals)),
      );
    }
    this.settingsCache.delete(tenantId);
    return { secret }; // shown once
  }

  async testSiem(tenantId: string) {
    const s = await this.settings(tenantId);
    if (!s?.siem_webhook_url || !s.siem_secret_enc) throw new BadRequestException('Set a SIEM webhook URL first');
    try {
      await this.post(s.siem_webhook_url, this.secret(s.siem_secret_enc), { type: 'certflow.test', sentAt: new Date().toISOString() });
      return { ok: true };
    } catch (err: any) {
      throw new BadRequestException(`Test delivery failed: ${err.message}`);
    }
  }

  // ---------------------------------------------------------------- reads
  async overview(tenantId: string | null): Promise<SecurityOverview> {
    return this.tenantContext.withSystemContext(async c => {
      const where = tenantId ? 'tenant_id = $1' : 'TRUE';
      const p = tenantId ? [tenantId] : [];
      const counts = await c.query(`SELECT severity, COUNT(*)::int AS n FROM security_events WHERE ${where} AND occurred_at > NOW() - INTERVAL '24 hours' GROUP BY severity`, p);
      const alerts = await c.query(
        `SELECT a.*, t.name AS tenant_name FROM security_alerts a LEFT JOIN tenants t ON t.id = a.tenant_id
          WHERE ${tenantId ? 'a.tenant_id = $1' : 'TRUE'} ORDER BY (a.status = 'RESOLVED'), a.last_seen_at DESC LIMIT 100`,
        p,
      );
      const events = await c.query(`SELECT * FROM security_events WHERE ${where} ORDER BY seq DESC LIMIT 100`, p);
      const s = tenantId ? await this.settings(tenantId) : null;
      return {
        counts24h: Object.fromEntries(counts.rows.map((r: any) => [r.severity, r.n])),
        openAlerts: alerts.rows.filter((a: any) => a.status !== 'RESOLVED').length,
        alerts: alerts.rows.map(mapAlert),
        events: events.rows.map(r => this.map(r)),
        siem: { webhookUrl: s?.siem_webhook_url || '', minSeverity: s?.siem_min_severity || 'LOW', secretSet: !!s?.siem_secret_enc },
        rules: ANOMALY_RULES.map(r => ({ ...r })),
      };
    });
  }

  async events(tenantId: string | null, q: { category?: string; severity?: string; type?: string; limit?: number; from?: string; to?: string }) {
    const cond: string[] = [];
    const vals: unknown[] = [];
    const add = (sql: string, v: unknown) => {
      vals.push(v);
      cond.push(sql.replace('?', `$${vals.length}`));
    };
    if (tenantId) add('tenant_id = ?', tenantId);
    if (q.category) add('category = ?', q.category);
    if (q.type) add('event_type = ?', q.type);
    if (q.severity) add(`severity = ANY(?)`, Object.keys(SEV_RANK).filter(s => SEV_RANK[s]! >= (SEV_RANK[q.severity!] ?? 0)));
    if (q.from) add('occurred_at >= ?', new Date(q.from));
    if (q.to) add('occurred_at < ?', new Date(q.to));
    const limit = Math.min(Math.max(Number(q.limit) || 200, 1), 10000);
    return this.tenantContext.withSystemContext(async c =>
      (await c.query(`SELECT * FROM security_events ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY seq DESC LIMIT ${limit}`, vals)).rows.map(r => this.map(r)),
    );
  }

  async updateAlert(tenantId: string | null, id: string, status: 'ACKNOWLEDGED' | 'RESOLVED' | 'OPEN', note: string | undefined, actor: string) {
    const row = await this.tenantContext.withSystemContext(async c =>
      (await c.query(
        `UPDATE security_alerts SET status = $3, note = COALESCE($4, note), handled_by = $5, handled_at = NOW()
          WHERE id = $1 AND ($2::uuid IS NULL OR tenant_id = $2::uuid) RETURNING *`,
        [id, tenantId, status, note ?? null, actor],
      )).rows[0],
    );
    if (!row) throw new NotFoundException('Alert not found');
    return mapAlert(row);
  }

  /** Re-computes a tenant's hash chain (optionally from a time); reports the first bad link. */
  async verifyChain(tenantId: string | null, since?: Date): Promise<ChainVerification> {
    return this.tenantContext.withSystemContext(async c => {
      let prev: string | null = null;
      let first = true;
      let checked = 0;
      let lastSeq = 0;
      for (;;) {
        const rows = (
          await c.query(
            `SELECT * FROM security_events WHERE tenant_id IS NOT DISTINCT FROM $1::uuid AND seq > $2 ${since ? 'AND occurred_at >= $3' : ''}
              ORDER BY seq LIMIT 2000`,
            since ? [tenantId, lastSeq, since] : [tenantId, lastSeq],
          )
        ).rows;
        if (!rows.length) return { ok: true, checked };
        for (const r of rows) {
          if (first) {
            prev = r.prev_hash; // start of the window
            first = false;
          }
          if ((r.prev_hash ?? null) !== (prev ?? null) || eventHash(prev, r) !== r.hash) {
            return { ok: false, checked, brokenAt: { id: r.id, occurredAt: new Date(r.occurred_at).toISOString() } };
          }
          prev = r.hash;
          lastSeq = Number(r.seq);
          checked++;
        }
      }
    });
  }

  private async verifyAllChains() {
    const since = new Date(Date.now() - 8 * 86_400_000);
    const tenants = await this.tenantContext.withSystemContext(async c =>
      (await c.query(`SELECT DISTINCT tenant_id FROM security_events WHERE occurred_at >= $1`, [since])).rows.map((r: any) => r.tenant_id as string | null),
    );
    for (const t of tenants) {
      const v = await this.verifyChain(t, since);
      if (!v.ok) await this.raise(t, 'EVENT_CHAIN_BROKEN', 'chain', 'Security event log failed its integrity check', { ...v });
    }
  }

  map(r: any): SecurityEvent {
    return {
      id: r.id, tenantId: r.tenant_id, occurredAt: new Date(r.occurred_at).toISOString(), category: r.category, eventType: r.event_type,
      severity: r.severity, outcome: r.outcome, actorId: r.actor_id, actorEmail: r.actor_email, sourceIp: r.source_ip, userAgent: r.user_agent,
      targetType: r.target_type, targetId: r.target_id, message: r.message, details: r.details || {}, hash: r.hash,
    };
  }
}

function mapAlert(r: any): SecurityAlert {
  return {
    id: r.id, tenantId: r.tenant_id, tenantName: r.tenant_name ?? null, rule: r.rule, severity: r.severity, title: r.title, details: r.details || {},
    eventCount: r.event_count, firstSeenAt: new Date(r.first_seen_at).toISOString(), lastSeenAt: new Date(r.last_seen_at).toISOString(),
    status: r.status, handledBy: r.handled_by, handledAt: r.handled_at ? new Date(r.handled_at).toISOString() : null, note: r.note,
  };
}

/** CEF line for SIEM import (ArcSight / Sentinel / QRadar). */
export function toCef(e: SecurityEvent): string {
  const h = (s: string) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
  const x = (s: string) => s.replace(/\\/g, '\\\\').replace(/=/g, '\\=').replace(/\r?\n/g, ' ');
  const sev = { INFO: 1, LOW: 3, MEDIUM: 5, HIGH: 8, CRITICAL: 10 }[e.severity];
  const ext = [
    `rt=${Date.parse(e.occurredAt)}`,
    e.actorEmail && `suser=${x(e.actorEmail)}`,
    e.sourceIp && `src=${x(e.sourceIp)}`,
    `outcome=${e.outcome}`,
    `cat=${e.category}`,
    e.tenantId && `cs1Label=tenantId cs1=${e.tenantId}`,
    e.targetId && `cs2Label=${x(e.targetType || 'target')} cs2=${x(e.targetId)}`,
    `externalId=${e.id}`,
    `msg=${x(e.message)}`,
  ].filter(Boolean);
  return `CEF:0|CertFlow|CLM|1.0|${h(e.eventType)}|${h(e.message.slice(0, 120))}|${sev}|${ext.join(' ')}`;
}

/** SIEM webhooks must be public HTTPS endpoints (no SSRF into private networks). */
async function assertPublicHttps(raw: string) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new BadRequestException('Webhook URL is invalid');
  }
  if (u.protocol !== 'https:') throw new BadRequestException('Webhook URL must use https://');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map(a => a.address);
  if (!addrs.length) throw new BadRequestException('Webhook host does not resolve');
  for (const a of addrs) {
    if (isPrivate(a)) throw new BadRequestException('Webhook URL must not point to a private or local address');
  }
}

function isPrivate(ip: string): boolean {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l.startsWith('::ffff:')) return isPrivate(l.slice(7));
    return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80');
  }
  const [a, b] = ip.split('.').map(Number) as [number, number];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** Caller IP: first X-Forwarded-For hop (set by the platform proxy), else the socket. */
/**
 * Client IP as Express resolves it. X-Forwarded-For is honoured only for
 * proxies trusted through TRUST_PROXY, so callers cannot spoof their address.
 */
export function clientIp(req: any): string | null {
  return (req?.ip || req?.socket?.remoteAddress || null)?.replace(/^::ffff:/, '') ?? null;
}
