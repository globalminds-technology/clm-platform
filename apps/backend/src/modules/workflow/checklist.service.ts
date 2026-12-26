import { Inject, Injectable, NotFoundException, forwardRef } from '@nestjs/common';
import { CertStatus, type ChecklistRequest, type CoverageChecklist, type RequestIssuer, type RequestTarget } from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { certificateCoverage, COVERAGE_COLUMNS } from '../certificates/coverage';
import { CertificatesService } from '../certificates/certificates.service';
import { DnsService } from '../issuance/dns/dns.service';
import { IssuerOrdersService } from '../issuance/issuer-orders.service';
import { substationChecklist, type ChecklistFacts, type ChecklistIssuer, type ChecklistPlacement } from './checklist';

/** Providers CaDriverService issues through its ACME driver. */
const ACME_PROVIDERS = ['LETS_ENCRYPT', 'ZEROSSL', 'BUYPASS', 'TELIA'];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

@Injectable()
export class ChecklistService {
  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly issuerOrders: IssuerOrdersService,
    private readonly dns: DnsService,
    @Inject(forwardRef(() => CertificatesService)) private readonly certificates: CertificatesService,
  ) {}

  /** What an existing certificate still needs so that its next renewal works. */
  async forCertificate(tenantId: string, id: string): Promise<CoverageChecklist> {
    const found = await this.tenantContext.withTenantContext(tenantId, async c => {
      const cert = (await c.query(`SELECT *, ${COVERAGE_COLUMNS} FROM certificates WHERE id = $1`, [id])).rows[0];
      if (!cert) return null;
      const placements = (await c.query(`SELECT label, gateway_id, profile FROM certificate_placements WHERE certificate_id = $1 ORDER BY label`, [id])).rows;
      return { cert, placements };
    });
    if (!found) throw new NotFoundException('Certificate not found');
    const { cert } = found;
    const request = cert.coverage_request;
    const coverage = certificateCoverage({
      status: cert.status, trackingMode: cert.tracking_mode, autoRenew: cert.auto_renew, gatewayId: cert.gateway_id,
      placements: cert.coverage_placements, request,
      hasRenewalCsr: !!cert.renewal_csr, caProvider: cert.coverage_ca_provider,
    });
    if (!coverage) return { level: null, items: [] };

    if (coverage.target === 'ACME_CLIENT') {
      const waiting = cert.status === CertStatus.AWAITING_CA_VERIFICATION;
      return {
        level: coverage.level,
        items: [{
          id: 'acme', state: waiting ? 'TODO' : 'DONE', label: waiting ? 'Finish the ACME order' : 'ACME client uses CertFlow',
          detail: waiting ? 'The client asked for this certificate, but it has not been issued yet.' : undefined,
        }],
      };
    }
    // Watched only: the alerts need no setup.
    if (coverage.level === 'WATCH' && !coverage.attention) return { level: coverage.level, items: [] };

    // No substation: the owner keeps the key, and we need only their CSR.
    const direct = !found.placements.length;
    if (direct && !cert.renewal_csr && request) {
      return {
        level: coverage.level,
        items: [{ id: 'by-hand', state: 'TODO', label: 'Renew it by hand when it is due', detail: 'It has no substation, so CertFlow does not renew it by itself. It sends a notice; then press Renew Certificate.' }],
      };
    }
    if (direct && !cert.renewal_csr) {
      return {
        level: coverage.level,
        items: [{
          id: 'csr', state: 'TODO', label: 'Give CertFlow a CSR, or use a substation',
          detail: 'Press Renew Certificate and paste a CSR made on your server; CertFlow then renews it and you install it. For automatic installation, request a new certificate on a substation instead.',
        }],
      };
    }
    const directIssuer = direct && !request ? await this.certificates.renewalIssuer(tenantId, { domain: cert.domain, caIntegrationId: cert.ca_integration_id }) : null;

    const { items } = await this.build(tenantId, {
      csr: direct ? 'SAVED' : undefined, startsByHand: direct && !request,
      names: [cert.domain, ...(cert.sans || [])], issuer: directIssuer ? directIssuer.integrationId ?? 'LETS_ENCRYPT' : request?.issuer, applyMode: request?.applyMode ?? 'AUTO',
      placements: found.placements.map((p: any) => ({ label: p.label, gatewayId: p.gateway_id ?? undefined, profile: p.profile })),
      renewalNeedsApproval: coverage.attention === 'NEEDS_APPROVAL',
    });
    if (!direct && !request) {
      items.unshift({
        id: 'request', state: 'TODO', label: 'Issue it through a request',
        detail: 'CertFlow renews by repeating the request that made the certificate, and this one has none. Open Requests & Approvals, New request.',
      });
    }
    if (coverage.attention === 'RENEWAL_FAILED') {
      items.unshift({
        id: 'failed', state: 'TODO', label: 'Renew it again by hand',
        detail: 'The last automatic renewal failed, so CertFlow stopped trying. Fix the cause, then press Renew Certificate.',
      });
    }
    return { level: coverage.level, items };
  }

  /** The CAs for the request form, each with the targets it can serve. */
  async issuers(tenantId: string): Promise<RequestIssuer[]> {
    const cas = (await this.tenantContext.withTenantContext(tenantId, c => c.query(`SELECT id, name, provider FROM ca_integrations ORDER BY name`))).rows;
    const targets: Record<string, RequestTarget[]> = { CSR: ['SUBSTATION', 'NONE'], CLOUD_EXPORTABLE: ['SUBSTATION'], CLOUD_ONLY: ['CLOUD'] };
    return [
      { id: 'INTERNAL', name: 'Internal CA (private trust)', targets: targets.CSR! },
      ...(await Promise.all(cas.map(async (ca: any): Promise<RequestIssuer> => {
        // Settings that do not work: still offered, so the checklist can say what is wrong.
        const custody = await this.issuerOrders.describe(tenantId, ca.id).then(d => d.custody, () => 'CSR');
        return { id: ca.id, name: `${ca.name} (${ca.provider})`, targets: targets[custody] ?? targets.CSR! };
      }))),
    ];
  }

  /** The same list for a request that is still being filled in. */
  async forRequest(tenantId: string, dto: ChecklistRequest): Promise<CoverageChecklist> {
    const importing = dto.mode === 'IMPORT';
    // Kept only to be tracked: nothing to set up.
    if (importing && dto.target === 'NONE') return { level: 'WATCH', items: [] };
    if (dto.target === 'NONE' || dto.target === 'CLOUD') {
      const cloud = dto.target === 'CLOUD';
      const { items } = await this.build(tenantId, { ...dto, placements: [], cloudTarget: cloud, csr: cloud ? undefined : dto.hasCsr ? 'SAVED' : 'MISSING', ...(cloud ? { renewalNeedsApproval: false } : {}) });
      return { level: cloud ? 'WATCH' : 'HAND_OVER', items };
    }
    const { items, costCents } = await this.build(tenantId, { ...dto, issuer: importing ? undefined : dto.issuer, importsKey: importing });
    const level = certificateCoverage({
      status: CertStatus.ACTIVE, trackingMode: 'MANAGED_GATEWAY', autoRenew: !importing,
      placements: { profiles: dto.placements.map(p => p.profile || 'NGINX'), missingGateway: false },
      request: { applyMode: dto.applyMode, costCents, autoApprove: true },
    })!.level;
    return { level, items };
  }

  private async build(
    tenantId: string,
    f: { names: string[]; issuer?: string; applyMode: string; placements: ChecklistRequest['placements']; importsKey?: boolean; csr?: 'SAVED' | 'MISSING'; cloudTarget?: boolean; startsByHand?: boolean; renewalNeedsApproval?: boolean },
  ) {
    const names = [...new Set(f.names.map(n => n.trim().toLowerCase()).filter(Boolean))];
    const issuer = f.issuer ? await this.issuer(tenantId, f.issuer, names) : undefined;
    const ids = f.placements.map(p => p.gatewayId).filter((id): id is string => !!id && UUID.test(id));
    const { gateways, hasCloudAccount } = await this.tenantContext.withTenantContext(tenantId, async c => ({
      gateways: (await c.query(`SELECT id, name, status, kek_public_key IS NOT NULL AS has_kek FROM gateways WHERE id = ANY($1::uuid[]) AND agent_kind = 'SUBSTATION'`, [ids])).rows as any[],
      hasCloudAccount: !!(await c.query(`SELECT 1 FROM cloud_accounts LIMIT 1`)).rows[0],
    }));
    const placements: ChecklistPlacement[] = f.placements.map(p => {
      const g = gateways.find(x => x.id === p.gatewayId);
      return { label: p.label, profile: p.profile || 'NGINX', substation: g ? { name: g.name, online: g.status === 'ONLINE', canReceiveKeys: g.has_kek } : null };
    });
    // Nothing to say about DNS until a name is typed.
    if (issuer && !names.length) issuer.facts.isPublic = false;
    const facts: ChecklistFacts = {
      placements, issuer: issuer?.facts, hasCloudAccount, applyMode: f.applyMode, importsKey: f.importsKey, csr: f.csr, cloudTarget: f.cloudTarget, startsByHand: f.startsByHand,
      uncoveredNames: issuer?.facts.isPublic ? await this.dns.uncoveredNames(tenantId, names) : [],
      renewalNeedsApproval: f.renewalNeedsApproval ?? (!!issuer?.facts.usable && issuer.costCents !== 0),
    };
    return { items: substationChecklist(facts), costCents: issuer?.costCents ?? 0 };
  }

  private async issuer(tenantId: string, issuer: string, names: string[]): Promise<{ facts: ChecklistIssuer; costCents: number | null }> {
    // Direct renewals fall back to Let's Encrypt even when no CA is connected.
    if (issuer === 'LETS_ENCRYPT') return { facts: { usable: true, cloudOnly: false, sendsKey: false, isPublic: true, isAcme: true }, costCents: 0 };
    try {
      const d = await this.issuerOrders.describe(tenantId, issuer);
      return {
        facts: {
          usable: true, cloudOnly: d.custody === 'CLOUD_ONLY', sendsKey: d.custody === 'CLOUD_EXPORTABLE',
          isPublic: d.caaDomains !== null, isAcme: ACME_PROVIDERS.includes(d.provider ?? ''),
        },
        costCents: d.estimateCostCents(names),
      };
    } catch {
      return { facts: { usable: false, cloudOnly: false, sendsKey: false, isPublic: false, isAcme: false }, costCents: null };
    }
  }
}
