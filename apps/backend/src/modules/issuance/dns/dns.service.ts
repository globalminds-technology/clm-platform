import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Resolver } from 'dns/promises';
import { AuditActorType, AuditAction } from '@clm/shared-types';
import { TenantContextService } from '../../../shared/tenancy/tenant-context.service';
import { CryptoService } from '../../../shared/crypto/crypto.service';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { DNS_PROVIDER_FIELDS, addValue, createDnsDriver, removeValue, type DnsProviderType, type RecordType } from './dns-drivers';

export interface PublishedRecord {
  id: string;
  name: string;
  type: RecordType;
  value: string;
  mode: 'AUTO' | 'MANUAL';
  status: string;
  zone: string | null;
  providerName: string | null;
  errorMessage: string | null;
}

const norm = (n: string) => String(n || '').trim().toLowerCase().replace(/\.$/, '');

/**
 * Validation records (ACME dns-01 TXT, CA DCV CNAME/TXT). Published through the DNS provider
 * account that serves the longest matching zone; otherwise recorded as MANUAL for the user
 * to create. Either way the record is checked against public resolvers before use.
 */
@Injectable()
export class DnsService {
  private readonly logger = new Logger(DnsService.name);

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly cryptoService: CryptoService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  // ------------------------------------------------------------------ provider accounts
  async listProviders(tenantId: string) {
    return this.tenantContext.withTenantContext(tenantId, async c => {
      const r = await c.query(`SELECT id, provider, name, zones, status, last_error, created_at FROM dns_providers ORDER BY name`);
      return r.rows.map(x => ({ id: x.id, provider: x.provider, name: x.name, zones: x.zones, status: x.status, lastError: x.last_error, createdAt: x.created_at }));
    });
  }

  async createProvider(tenantId: string, dto: { provider: DnsProviderType; name: string; zones?: string[]; credentials: Record<string, unknown> }, actor: { id?: string; email?: string }) {
    const fields = DNS_PROVIDER_FIELDS[dto.provider];
    if (!fields) throw new BadRequestException('Unsupported DNS provider');
    const creds = Object.fromEntries(Object.entries(dto.credentials || {}).filter(([k, v]) => fields.includes(k) && v !== '' && v !== undefined));
    let zones = (dto.zones || []).map(norm).filter(Boolean);
    try {
      const driver = createDnsDriver(dto.provider, creds);
      if (!zones.length) zones = (await driver.listZones()).map(norm);
    } catch (e: any) {
      throw new BadRequestException(`Could not connect to ${dto.provider}: ${e.message}`);
    }
    const enc = JSON.stringify(this.cryptoService.encryptAes256Gcm(JSON.stringify(creds)));
    const row = await this.tenantContext.withTenantContext(tenantId, async c => {
      const r = await c
        .query(`INSERT INTO dns_providers (tenant_id, provider, name, zones, encrypted_credentials) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [tenantId, dto.provider, dto.name.trim(), zones, enc])
        .catch(e => {
          if (e.code === '23505') throw new BadRequestException(`A DNS provider named '${dto.name}' already exists`);
          throw e;
        });
      return r.rows[0];
    });
    await this.auditLogs.log(tenantId, {
      actorType: AuditActorType.USER, actorId: actor?.id || 'system', actorEmail: actor?.email, action: AuditAction.DNS_PROVIDER_CREATED,
      resourceType: 'DNS_PROVIDER', resourceId: row.id, metadata: { provider: dto.provider, zones },
    });
    return { id: row.id, zones };
  }

  async deleteProvider(tenantId: string, id: string) {
    const r = await this.tenantContext.withTenantContext(tenantId, c => c.query(`DELETE FROM dns_providers WHERE id = $1 RETURNING id`, [id]));
    if (!r.rows[0]) throw new NotFoundException('DNS provider not found');
    return { success: true };
  }

  async testProvider(tenantId: string, id: string) {
    const { provider, creds } = await this.loadProvider(tenantId, id);
    try {
      const zones = (await createDnsDriver(provider.provider, creds).listZones()).map(norm);
      await this.tenantContext.withTenantContext(tenantId, c => c.query(`UPDATE dns_providers SET status = 'ACTIVE', last_error = NULL, updated_at = NOW() WHERE id = $1`, [id]));
      return { ok: true, zones };
    } catch (e: any) {
      await this.tenantContext.withTenantContext(tenantId, c => c.query(`UPDATE dns_providers SET status = 'ERROR', last_error = $2, updated_at = NOW() WHERE id = $1`, [id, e.message]));
      return { ok: false, error: e.message };
    }
  }

  // ------------------------------------------------------------------ records
  /** Publishes (or records for manual entry) a validation record. Never throws for MANUAL. */
  async publish(tenantId: string, rec: { name: string; type: RecordType; value: string; purpose: string; referenceId?: string }): Promise<PublishedRecord> {
    const name = norm(rec.name);
    const match = await this.findProviderFor(tenantId, name);
    const mode = match ? 'AUTO' : 'MANUAL';
    let status = 'PENDING';
    let error: string | null = null;
    if (match) {
      try {
        await addValue(createDnsDriver(match.provider.provider, match.creds), match.zone, name, rec.type, rec.value);
        status = 'PUBLISHED';
      } catch (e: any) {
        status = 'FAILED';
        error = e.message;
        this.logger.warn(`DNS publish ${rec.type} ${name} via ${match.provider.name} failed: ${e.message}`);
      }
    }
    const row = await this.tenantContext.withTenantContext(tenantId, async c =>
      (
        await c.query(
          `INSERT INTO dns_records (tenant_id, dns_provider_id, purpose, reference_id, zone, name, type, value, mode, status, error_message)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
          [tenantId, match?.provider.id ?? null, rec.purpose, rec.referenceId ?? null, match?.zone ?? null, name, rec.type, rec.value, mode, status, error],
        )
      ).rows[0],
    );
    return { id: row.id, name, type: rec.type, value: rec.value, mode, status, zone: match?.zone ?? null, providerName: match?.provider.name ?? null, errorMessage: error };
  }

  /** Checks public DNS for the record; marks VERIFIED when every resolver agrees. */
  async verify(tenantId: string, recordId: string): Promise<boolean> {
    const r = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT * FROM dns_records WHERE id = $1`, [recordId])).rows[0]);
    if (!r) throw new NotFoundException('DNS record not found');
    const ok = await DnsService.lookupMatches(r.name, r.type, r.value);
    if (ok && r.status !== 'VERIFIED') {
      await this.tenantContext.withTenantContext(tenantId, c => c.query(`UPDATE dns_records SET status = 'VERIFIED', verified_at = NOW(), updated_at = NOW() WHERE id = $1`, [recordId]));
    }
    return ok;
  }

  static async lookupMatches(name: string, type: RecordType, value: string): Promise<boolean> {
    const servers = (process.env.DNS_CHECK_RESOLVERS || '1.1.1.1,8.8.8.8').split(',').map(s => s.trim()).filter(Boolean);
    for (const s of servers) {
      const res = new Resolver({ timeout: 4000, tries: 2 });
      res.setServers([s]);
      try {
        if (type === 'TXT') {
          const recs = await res.resolveTxt(name);
          if (!recs.some(parts => parts.join('') === value)) return false;
        } else {
          const recs = await res.resolveCname(name);
          if (!recs.some(c => norm(c) === norm(value))) return false;
        }
      } catch {
        return false;
      }
    }
    return true;
  }

  /**
   * Waits until the zone's own name servers (not a caching resolver) serve the record, so a CA
   * that checks straight away does not hit a "not found" that resolvers then remember.
   * Never throws: on timeout the caller carries on and the CA's own check decides.
   */
  static async waitUntilServed(name: string, type: RecordType, value: string, timeoutMs = 240_000, everyMs = 8_000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    const labels = norm(name).split('.');
    const system = new Resolver({ timeout: 4000, tries: 1 });
    // Name servers of the closest parent zone that has NS records.
    let ips: string[] = [];
    for (let i = 1; i < labels.length - 1 && !ips.length; i++) {
      try {
        const ns = await system.resolveNs(labels.slice(i).join('.'));
        const found = await Promise.all(ns.map(h => system.resolve4(h).catch(() => [] as string[])));
        ips = found.flat();
      } catch {
        /* try the next parent */
      }
    }
    if (!ips.length) return DnsService.lookupMatches(name, type, value);
    while (Date.now() < deadline) {
      const results = await Promise.all(ips.map(async ip => {
        const r = new Resolver({ timeout: 3000, tries: 1 });
        r.setServers([ip]);
        try {
          if (type === 'TXT') return (await r.resolveTxt(name)).some(parts => parts.join('') === value);
          return (await r.resolveCname(name)).some(c => norm(c) === norm(value));
        } catch {
          return false;
        }
      }));
      if (results.every(Boolean)) return true;
      await new Promise(res => setTimeout(res, everyMs));
    }
    return false;
  }

  async listRecords(tenantId: string, referenceId?: string): Promise<PublishedRecord[]> {
    return this.tenantContext.withTenantContext(tenantId, async c => {
      const r = await c.query(
        `SELECT d.*, p.name AS provider_name FROM dns_records d LEFT JOIN dns_providers p ON p.id = d.dns_provider_id
          WHERE ($1::text IS NULL OR d.reference_id = $1) AND d.status <> 'REMOVED' ORDER BY d.created_at DESC LIMIT 200`,
        [referenceId ?? null],
      );
      return r.rows.map(x => ({ id: x.id, name: x.name, type: x.type, value: x.value, mode: x.mode, status: x.status, zone: x.zone, providerName: x.provider_name, errorMessage: x.error_message }));
    });
  }

  /** Removes records published for a reference (AUTO ones are deleted at the provider). */
  async cleanup(tenantId: string, referenceId: string) {
    const recs = await this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT * FROM dns_records WHERE reference_id = $1 AND status <> 'REMOVED'`, [referenceId])).rows,
    );
    for (const r of recs) {
      if (r.mode === 'AUTO' && r.dns_provider_id && r.zone) {
        try {
          const { provider, creds } = await this.loadProvider(tenantId, r.dns_provider_id);
          await removeValue(createDnsDriver(provider.provider, creds), r.zone, r.name, r.type, r.value);
        } catch (e: any) {
          this.logger.warn(`DNS cleanup ${r.name}: ${e.message}`);
        }
      }
      await this.tenantContext.withTenantContext(tenantId, c => c.query(`UPDATE dns_records SET status = 'REMOVED', updated_at = NOW() WHERE id = $1`, [r.id]));
    }
  }

  /** Names whose records no active DNS account could publish automatically. */
  async uncoveredNames(tenantId: string, names: string[]): Promise<string[]> {
    const rows = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT zones FROM dns_providers WHERE status = 'ACTIVE'`)).rows);
    const zones = rows.flatMap(r => r.zones as string[]);
    const bases = [...new Set(names.map(n => n.replace(/^\*\./, '')))];
    return bases.filter(n => !zones.some(z => n === z || n.endsWith(`.${z}`)));
  }

  private async findProviderFor(tenantId: string, name: string) {
    const providers = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT * FROM dns_providers WHERE status = 'ACTIVE'`)).rows);
    let best: { p: any; zone: string } | null = null;
    for (const p of providers) {
      for (const z of p.zones as string[]) {
        if ((name === z || name.endsWith(`.${z}`)) && (!best || z.length > best.zone.length)) best = { p, zone: z };
      }
    }
    if (!best) return null;
    return { provider: best.p, zone: best.zone, creds: this.decrypt(best.p.encrypted_credentials) };
  }

  private async loadProvider(tenantId: string, id: string) {
    const p = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT * FROM dns_providers WHERE id = $1`, [id])).rows[0]);
    if (!p) throw new NotFoundException('DNS provider not found');
    return { provider: p, creds: this.decrypt(p.encrypted_credentials) };
  }

  private decrypt(stored: string) {
    const { ciphertext, iv, tag } = JSON.parse(stored);
    return JSON.parse(this.cryptoService.decryptAes256Gcm(ciphertext, iv, tag));
  }
}
