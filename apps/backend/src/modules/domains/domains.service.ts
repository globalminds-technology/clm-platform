import { Injectable, BadRequestException, NotFoundException, Logger } from '@nestjs/common';
import * as tls from 'tls';
import * as dns from 'dns/promises';
import * as crypto from 'crypto';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { hasCertificateRoom } from '../../shared/tenancy/quota';

export interface DomainInspectResult {
  domain: string;
  inspectedAt: string;
  tls: {
    reachable: boolean;
    hasCertificate: boolean;
    subjectCN?: string;
    issuer?: string;
    sans: string[];
    notBefore?: string;
    notAfter?: string;
    daysRemaining?: number;
    fingerprintSha256?: string;
    serialNumber?: string;
    authorized?: boolean;
    error?: string;
  };
  whois: {
    available: boolean;
    domainName?: string;
    registrar?: string;
    status: string[];
    createdDate?: string;
    updatedDate?: string;
    expiryDate?: string;
    nameservers: string[];
    source?: string;
    error?: string;
  };
}

@Injectable()
export class DomainsService {
  private readonly logger = new Logger(DomainsService.name);

  constructor(private readonly tenantContextService: TenantContextService) {}

  private normalizeDomain(raw: string): string {
    const cleaned = (raw || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .split('/')[0]!
      .split(':')[0]!
      .replace(/^\*\./, '');

    if (!cleaned || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleaned)) {
      throw new BadRequestException('Please provide a valid public domain name (e.g. example.com)');
    }
    return cleaned;
  }

  private getRegistrableDomain(domain: string): string {
    const parts = domain.split('.');
    if (parts.length <= 2) return domain;
    return parts.slice(-2).join('.');
  }

  private probeTls(domain: string, timeoutMs = 6000): Promise<DomainInspectResult['tls']> {
    return new Promise((resolve) => {
      let settled = false;
      const done = (result: DomainInspectResult['tls']) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      const socket = tls.connect(
        {
          host: domain,
          port: 443,
          servername: domain,
          rejectUnauthorized: false,
          timeout: timeoutMs,
        },
        () => {
          try {
            const peer = socket.getPeerCertificate(false);
            if (!peer || !peer.raw) {
              socket.destroy();
              return done({
                reachable: true,
                hasCertificate: false,
                sans: [],
                error: 'No TLS certificate presented by host.',
              });
            }

            const notBefore = peer.valid_from ? new Date(peer.valid_from).toISOString() : undefined;
            const notAfter = peer.valid_to ? new Date(peer.valid_to).toISOString() : undefined;
            const daysRemaining = notAfter
              ? Math.ceil((new Date(notAfter).getTime() - Date.now()) / 86400000)
              : undefined;

            const sans = (peer.subjectaltname || '')
              .split(',')
              .map((s) => s.trim().replace(/^DNS:/i, ''))
              .filter(Boolean);

            const rawIssuer =
              typeof peer.issuer === 'object'
                ? peer.issuer.O || peer.issuer.CN || 'Unknown CA'
                : String(peer.issuer || 'Unknown CA');
            const issuer = Array.isArray(rawIssuer) ? rawIssuer[0] : rawIssuer;

            const rawCN = typeof peer.subject === 'object' ? peer.subject.CN : undefined;
            const subjectCN = Array.isArray(rawCN) ? rawCN[0] : rawCN;

            const result: DomainInspectResult['tls'] = {
              reachable: true,
              hasCertificate: true,
              subjectCN,
              issuer,
              sans,
              notBefore,
              notAfter,
              daysRemaining,
              fingerprintSha256: peer.fingerprint256?.replace(/:/g, '').toLowerCase(),
              serialNumber: peer.serialNumber,
              authorized: socket.authorized,
            };
            socket.destroy();
            done(result);
          } catch (err: any) {
            socket.destroy();
            done({
              reachable: true,
              hasCertificate: false,
              sans: [],
              error: err?.message || 'Failed to parse TLS certificate',
            });
          }
        },
      );

      socket.on('timeout', () => {
        socket.destroy();
        done({
          reachable: false,
          hasCertificate: false,
          sans: [],
          error: 'TLS connection timed out on port 443',
        });
      });

      socket.on('error', (err: any) => {
        socket.destroy();
        done({
          reachable: false,
          hasCertificate: false,
          sans: [],
          error: err?.message || 'Could not connect on port 443',
        });
      });
    });
  }

  private async lookupRdapWhois(domain: string): Promise<DomainInspectResult['whois']> {
    const rootDomain = this.getRegistrableDomain(domain);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const resp = await fetch(`https://rdap.org/domain/${encodeURIComponent(rootDomain)}`, {
        headers: { Accept: 'application/rdap+json, application/json' },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!resp.ok) {
        throw new Error(`RDAP lookup returned HTTP ${resp.status}`);
      }
      const data: any = await resp.json();

      const events: Array<{ eventAction?: string; eventDate?: string }> = data.events || [];
      const findEvent = (action: string) =>
        events.find((e) => (e.eventAction || '').toLowerCase() === action)?.eventDate;

      const entities: any[] = data.entities || [];
      const registrarEntity = entities.find(
        (ent) => Array.isArray(ent.roles) && ent.roles.includes('registrar'),
      );
      let registrar: string | undefined;
      if (registrarEntity?.vcardArray?.[1]) {
        const fnEntry = registrarEntity.vcardArray[1].find((item: any[]) => item[0] === 'fn');
        if (fnEntry?.[3]) registrar = String(fnEntry[3]);
      }

      let nameservers: string[] = (data.nameservers || [])
        .map((ns: any) => ns.ldhName)
        .filter(Boolean);

      if (nameservers.length === 0) {
        nameservers = await dns.resolveNs(rootDomain).catch(() => []);
      }

      return {
        available: true,
        domainName: data.ldhName || rootDomain.toUpperCase(),
        registrar,
        status: Array.isArray(data.status) ? data.status : [],
        createdDate: findEvent('registration'),
        updatedDate: findEvent('last changed'),
        expiryDate: findEvent('expiration'),
        nameservers,
        source: 'IANA RDAP (rdap.org)',
      };
    } catch (err: any) {
      this.logger.warn(`RDAP lookup failed for ${rootDomain}: ${err?.message}`);
      const nameservers = await dns.resolveNs(rootDomain).catch(() => []);
      return {
        available: nameservers.length > 0,
        domainName: rootDomain.toUpperCase(),
        status: [],
        nameservers,
        source: 'DNS Fallback',
        error: err?.message || 'WHOIS/RDAP data unavailable',
      };
    }
  }

  async inspectDomain(rawDomain: string): Promise<DomainInspectResult> {
    const domain = this.normalizeDomain(rawDomain);
    const [tlsResult, whoisResult] = await Promise.all([
      this.probeTls(domain),
      this.lookupRdapWhois(domain),
    ]);

    return {
      domain,
      inspectedAt: new Date().toISOString(),
      tls: tlsResult,
      whois: whoisResult,
    };
  }

  async listVerifiedDomains(tenantId: string) {
    return this.tenantContextService.withTenantContext(tenantId, async (client) => {
      const res = await client.query(
        `SELECT * FROM verified_domains
         WHERE tenant_id = $1
         ORDER BY created_at DESC;`,
        [tenantId],
      );
      return res.rows.map((r) => ({
        id: r.id,
        tenantId: r.tenant_id,
        domain: r.domain,
        verificationMethod: r.verification_method,
        verificationToken: r.verification_token,
        status: r.status,
        verifiedAt: r.verified_at instanceof Date ? r.verified_at.toISOString() : r.verified_at,
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
      }));
    });
  }

  async startVerification(
    tenantId: string,
    rawDomain: string,
    method: 'DNS_TXT' | 'HTTP_01' = 'DNS_TXT',
  ) {
    const domain = this.normalizeDomain(rawDomain);
    const safeMethod = method === 'HTTP_01' ? 'HTTP_01' : 'DNS_TXT';
    const token = `clm-verify-${crypto.randomBytes(12).toString('hex')}`;

    const record = await this.tenantContextService.withTenantContext(tenantId, async (client) => {
      const res = await client.query(
        `INSERT INTO verified_domains (
          tenant_id, domain, verification_method, verification_token, status
        ) VALUES ($1, $2, $3, $4, 'PENDING')
        ON CONFLICT (tenant_id, domain) DO UPDATE SET
          verification_method = EXCLUDED.verification_method,
          verification_token = COALESCE(verified_domains.verification_token, EXCLUDED.verification_token),
          status = CASE WHEN verified_domains.status = 'VERIFIED' THEN 'VERIFIED' ELSE 'PENDING' END
        RETURNING *;`,
        [tenantId, domain, safeMethod, token],
      );
      return res.rows[0];
    });

    return {
      id: record.id,
      domain: record.domain,
      verificationMethod: record.verification_method,
      verificationToken: record.verification_token,
      status: record.status,
      instructions:
        record.verification_method === 'HTTP_01'
          ? {
              type: 'HTTP_01',
              url: `http://${domain}/.well-known/clm-verify.txt`,
              expectedBody: record.verification_token,
            }
          : {
              type: 'DNS_TXT',
              recordHost: `_clm-verify.${domain}`,
              recordType: 'TXT',
              expectedValue: record.verification_token,
            },
    };
  }

  async checkVerification(tenantId: string, rawDomain: string) {
    const domain = this.normalizeDomain(rawDomain);
    const record = await this.tenantContextService.withTenantContext(tenantId, async (client) => {
      const res = await client.query(
        'SELECT * FROM verified_domains WHERE tenant_id = $1 AND domain = $2;',
        [tenantId, domain],
      );
      return res.rows[0] || null;
    });

    if (!record) {
      throw new NotFoundException(`No verification challenge started for ${domain}`);
    }

    if (record.status === 'VERIFIED') {
      return { verified: true, domain, status: 'VERIFIED', importedCert: false };
    }

    let matched = false;
    let failureReason = '';

    if (record.verification_method === 'HTTP_01') {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const resp = await fetch(`http://${domain}/.well-known/clm-verify.txt`, {
          signal: controller.signal,
        });
        clearTimeout(timer);
        const body = (await resp.text()).trim();
        if (resp.ok && body.includes(record.verification_token)) {
          matched = true;
        } else {
          failureReason = `HTTP ${resp.status} did not contain expected verification token.`;
        }
      } catch (err: any) {
        failureReason = err?.message || 'Could not reach HTTP-01 verification URL.';
      }
    } else {
      try {
        const txtRecords = await dns.resolveTxt(`_clm-verify.${domain}`);
        const flat = txtRecords.map((chunks) => chunks.join(''));
        if (flat.some((val) => val.includes(record.verification_token))) {
          matched = true;
        } else {
          failureReason = `TXT record at _clm-verify.${domain} did not match expected token.`;
        }
      } catch (err: any) {
        failureReason = `DNS TXT lookup for _clm-verify.${domain} failed (${err?.code || err?.message}).`;
      }
    }

    if (!matched) {
      return {
        verified: false,
        domain,
        status: 'PENDING',
        message: failureReason,
      };
    }

    // Mark domain VERIFIED in PostgreSQL and auto-import live TLS cert if present
    const tlsInfo = await this.probeTls(domain);
    let importedCert = false;

    await this.tenantContextService.withTenantContext(tenantId, async (client) => {
      await client.query(
        `UPDATE verified_domains
         SET status = 'VERIFIED',
             verified_at = NOW()
         WHERE id = $1 AND tenant_id = $2;`,
        [record.id, tenantId],
      );

      if (tlsInfo.hasCertificate && tlsInfo.notBefore && tlsInfo.notAfter) {
        const existingCert = await client.query(
          'SELECT id FROM certificates WHERE tenant_id = $1 AND domain = $2 LIMIT 1;',
          [tenantId, domain],
        );
        if (existingCert.rows.length === 0 && (await hasCertificateRoom(client, tenantId))) {
          await client.query(
            `INSERT INTO certificates (
              tenant_id, domain, sans, status, issuer, serial_number, fingerprint_sha256,
              not_before, not_after, auto_renew, renew_before_days, deployment_target_type
            ) VALUES ($1, $2, $3, 'ACTIVE', $4, $5, $6, $7, $8, false, 30, 'EXTERNAL_VERIFIED');`,
            [
              tenantId,
              domain,
              tlsInfo.sans.length > 0 ? tlsInfo.sans : [domain],
              tlsInfo.issuer || 'External CA',
              tlsInfo.serialNumber || null,
              tlsInfo.fingerprintSha256 || null,
              tlsInfo.notBefore,
              tlsInfo.notAfter,
            ],
          );
          importedCert = true;
        }
      }
    });

    return {
      verified: true,
      domain,
      status: 'VERIFIED',
      importedCert,
    };
  }
}
