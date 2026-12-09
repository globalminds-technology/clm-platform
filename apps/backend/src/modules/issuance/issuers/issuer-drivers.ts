import * as crypto from 'crypto';
import * as https from 'https';
import { ACMClient, DescribeCertificateCommand, ExportCertificateCommand, GetCertificateCommand, RequestCertificateCommand } from '@aws-sdk/client-acm';
import { awsCredentials, azureToken, gcpToken, http, normalizeGcp, ociRequest, pemCerts } from '../cloud/cloud-auth';

/** Where the private key lives after issuance. */
export type KeyCustody =
  | 'CSR' // we send a CSR; the key stays where the CSR was made (substation)
  | 'CLOUD_EXPORTABLE' // generated in the cloud, exported once and encrypted for the substation
  | 'CLOUD_ONLY'; // never leaves the cloud; usable only on that cloud's services

export interface DcvRecord {
  domain: string;
  name: string;
  type: 'TXT' | 'CNAME';
  value: string;
}

export interface OrderRequest {
  names: string[];
  csrPem?: string;
  keyAlgorithm: string;
  validityDays?: number;
  /** stable id (issuer_orders.id) used for idempotent cloud resource names */
  orderRef: string;
}

export interface OrderState {
  status: 'PENDING_DCV' | 'PENDING_ISSUANCE' | 'ISSUED' | 'FAILED';
  externalOrderId?: string;
  dcv?: DcvRecord[];
  certificatePem?: string;
  chainPem?: string;
  privateKeyPem?: string;
  costCents?: number | null;
  error?: string;
  /** cloud resource now holding the certificate (ARN / resource name / OCID) */
  resourceId?: string;
}

export interface IssuerDriver {
  readonly purchasedFrom: string;
  keyCustody(): KeyCustody;
  /** CA identities for the CAA check (RFC 8659), or null when not applicable (private CA). */
  caaDomains(): string[] | null;
  /** Available funds in cents, or null when the issuer has no balance API. */
  balanceCents?(): Promise<number | null>;
  estimateCostCents(names: string[]): number | null;
  place(req: OrderRequest): Promise<OrderState>;
  check(externalOrderId: string, req: OrderRequest): Promise<OrderState>;
}

const cents = (v: unknown) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 100));
const isWild = (n: string) => n.startsWith('*.');
const base = (n: string) => n.replace(/^\*\./, '');
const cdata = (s: string) => s.replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').trim();

// ------------------------------------------------------------------ Namecheap (SSL resale; Sectigo-issued)
export class NamecheapIssuer implements IssuerDriver {
  readonly purchasedFrom = 'NAMECHEAP';
  private api: string;
  constructor(private c: any) {
    if (!c?.apiUser || !c.apiKey || !c.clientIp) throw new Error('Namecheap needs apiUser, apiKey and the whitelisted clientIp');
    this.api = c.sandbox ? 'https://api.sandbox.namecheap.com/xml.response' : 'https://api.namecheap.com/xml.response';
  }
  keyCustody(): KeyCustody {
    return 'CSR';
  }
  caaDomains() {
    return ['sectigo.com', 'comodoca.com'];
  }
  private product(names: string[]) {
    if (names.some(isWild)) return this.c.wildcardProductType || 'PositiveSSL Wildcard';
    if (names.length > 1) return this.c.multiDomainProductType || 'PositiveSSL Multi-Domain';
    return this.c.productType || 'PositiveSSL';
  }
  estimateCostCents(names: string[]) {
    return cents((this.c.prices || {})[this.product(names)] ?? null);
  }
  private async call(command: string, params: Record<string, string>) {
    const q = new URLSearchParams({ ApiUser: this.c.apiUser, ApiKey: this.c.apiKey, UserName: this.c.userName || this.c.apiUser, ClientIp: this.c.clientIp, Command: command, ...params });
    const res = await fetch(this.api, { method: 'POST', body: q.toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(45_000) });
    const xml = await res.text();
    if (!/Status="OK"/.test(xml)) throw new Error(`Namecheap ${command}: ${/<Error[^>]*>([^<]+)<\/Error>/.exec(xml)?.[1] || `HTTP ${res.status}`}`);
    return xml;
  }
  async balanceCents() {
    const xml = await this.call('namecheap.users.getBalances', {});
    return cents(/AvailableBalance="([\d.]+)"/.exec(xml)?.[1]);
  }
  async place(req: OrderRequest): Promise<OrderState> {
    if (!req.csrPem) throw new Error('Namecheap orders need a CSR');
    const multi = req.names.length > 1 && !req.names.some(isWild);
    const created = await this.call('namecheap.ssl.create', {
      Type: this.product(req.names),
      Years: String(this.c.years || 1),
      ...(multi ? { SANStoADD: String(req.names.length - 1) } : {}),
    });
    const id = /CertificateID="(\d+)"/.exec(created)?.[1];
    if (!id) throw new Error('Namecheap did not return a CertificateID');
    const charged = cents(/ChargedAmount="([\d.]+)"/.exec(created)?.[1]);
    const act = await this.call('namecheap.ssl.activate', {
      CertificateID: id,
      CSR: req.csrPem,
      AdminEmailAddress: this.c.adminEmail || `admin@${base(req.names[0]!)}`,
      DNSDCValidation: 'true',
      WebServerType: 'nginx',
      ...(multi ? { DNSNames: req.names.slice(1).join(','), ApproverEmails: req.names.slice(1).map(() => 'CNAMECSRHASH').join(',') } : {}),
    });
    const dcv: DcvRecord[] = [...act.matchAll(/<DNS domain="([^"]+)">\s*<HostName>([\s\S]*?)<\/HostName>\s*<Target>([\s\S]*?)<\/Target>/g)].map(m => ({
      domain: m[1]!,
      name: cdata(m[2]!).replace(/\.$/, ''),
      type: 'CNAME' as const,
      value: cdata(m[3]!).replace(/\.$/, ''),
    }));
    return { status: 'PENDING_DCV', externalOrderId: id, dcv, costCents: charged };
  }
  async check(id: string): Promise<OrderState> {
    const xml = await this.call('namecheap.ssl.getInfo', { CertificateID: id, Returncertificate: 'true', Returntype: 'Individual' });
    const status = /<SSLGetInfoResult[^>]*Status="([^"]+)"/i.exec(xml)?.[1]?.toLowerCase();
    if (status === 'active') {
      const certs = [...xml.matchAll(/<Certificate>([\s\S]*?)<\/Certificate>/g)].map(m => cdata(m[1]!)).flatMap(pemCerts);
      if (certs[0]) return { status: 'ISSUED', externalOrderId: id, certificatePem: certs[0], chainPem: certs.slice(1).join('\n') || undefined };
    }
    if (['cancelled', 'rejected', 'revoked', 'expired'].includes(status || '')) return { status: 'FAILED', error: `Namecheap order ${status}` };
    return { status: 'PENDING_DCV', externalOrderId: id };
  }
}

// ------------------------------------------------------------------ GoDaddy certificates
export class GoDaddyIssuer implements IssuerDriver {
  readonly purchasedFrom = 'GODADDY';
  private base: string;
  constructor(private c: any) {
    if (!c?.apiKey || !c.apiSecret) throw new Error('GoDaddy needs apiKey and apiSecret');
    this.base = c.ote ? 'https://api.ote-godaddy.com' : 'https://api.godaddy.com';
  }
  keyCustody(): KeyCustody {
    return 'CSR';
  }
  caaDomains() {
    return ['godaddy.com', 'starfieldtech.com'];
  }
  private product(names: string[]) {
    return names.some(isWild) ? 'DV_WILDCARD_SSL' : names.length > 1 ? 'UCC_DV_SSL' : 'DV_SSL';
  }
  estimateCostCents(names: string[]) {
    return cents((this.c.prices || {})[this.product(names)] ?? null);
  }
  private h() {
    return { Authorization: `sso-key ${this.c.apiKey}:${this.c.apiSecret}`, 'Content-Type': 'application/json', Accept: 'application/json' };
  }
  async place(req: OrderRequest): Promise<OrderState> {
    if (!req.csrPem) throw new Error('GoDaddy orders need a CSR');
    const r = await http<any>(`${this.base}/v1/certificates`, {
      method: 'POST',
      headers: this.h(),
      body: JSON.stringify({
        csr: req.csrPem,
        productType: this.product(req.names),
        period: Number(this.c.period || 1),
        commonName: req.names[0],
        subjectAlternativeNames: req.names.slice(1),
        slotSize: req.names.length > 1 ? 'FIVE' : undefined,
        contact: this.c.contact || { email: this.c.contactEmail, nameFirst: 'Certificate', nameLast: 'Admin', phone: this.c.contactPhone },
      }),
    });
    return this.check(r.certificateId);
  }
  async check(id: string): Promise<OrderState> {
    const cert = await http<any>(`${this.base}/v1/certificates/${id}`, { headers: this.h() });
    if (cert.status === 'ISSUED') {
      const d = await http<any>(`${this.base}/v1/certificates/${id}/download`, { headers: this.h() });
      return { status: 'ISSUED', externalOrderId: id, certificatePem: d.pems?.certificate, chainPem: [d.pems?.intermediate, d.pems?.cross].filter(Boolean).join('\n') || undefined };
    }
    if (['CANCELED', 'DENIED', 'REVOKED', 'EXPIRED'].includes(cert.status)) return { status: 'FAILED', error: `GoDaddy certificate ${cert.status}` };
    const dv = await http<any[]>(`${this.base}/v1/certificates/${id}/domainVerifications`, { headers: this.h() }).catch(() => []);
    // GoDaddy DV: a TXT record at the domain holding the domain-control token.
    const dcv = (dv || [])
      .filter(v => v.dceToken || v.token)
      .map(v => ({ domain: v.domain, name: base(v.domain), type: 'TXT' as const, value: v.dceToken || v.token }));
    return { status: dcv.length ? 'PENDING_DCV' : 'PENDING_ISSUANCE', externalOrderId: id, dcv };
  }
}

// ------------------------------------------------------------------ GlobalSign Atlas HVCA (mTLS + API key)
/** Domains must be validated in the Atlas account (Atlas domain validation) before issuance. */
export class GlobalSignAtlasIssuer implements IssuerDriver {
  readonly purchasedFrom = 'GLOBALSIGN';
  private agent: https.Agent;
  private base: string;
  constructor(private c: any) {
    if (!c?.apiKey || !c.apiSecret || !c.mtlsCertPem || !c.mtlsKeyPem) throw new Error('GlobalSign Atlas needs apiKey, apiSecret and the mTLS certificate + key');
    this.agent = new https.Agent({ cert: c.mtlsCertPem, key: c.mtlsKeyPem });
    this.base = c.baseUrl || 'https://emea.api.hvca.globalsign.com:8443';
  }
  keyCustody(): KeyCustody {
    return 'CSR';
  }
  caaDomains() {
    return ['globalsign.com'];
  }
  estimateCostCents() {
    return cents(this.c.unitPrice ?? null);
  }
  private req(method: string, path: string, body?: unknown, token?: string): Promise<{ status: number; headers: any; body: any }> {
    return new Promise((resolve, reject) => {
      const u = new URL(this.base + path);
      const data = body === undefined ? undefined : JSON.stringify(body);
      const r = https.request(
        {
          method,
          hostname: u.hostname,
          port: u.port || 443,
          path: u.pathname + u.search,
          agent: this.agent,
          timeout: 30_000,
          headers: {
            'Content-Type': 'application/json;charset=utf-8',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
          },
        },
        res => {
          let t = '';
          res.on('data', d => (t += d));
          res.on('end', () => {
            let b: any = t;
            try {
              b = t ? JSON.parse(t) : null;
            } catch {
              /* PEM or text */
            }
            if ((res.statusCode || 0) >= 400) {
              reject(new Error(`GlobalSign ${res.statusCode}: ${typeof b === 'object' ? b?.detail || b?.title || JSON.stringify(b) : t}`.slice(0, 400)));
            } else resolve({ status: res.statusCode || 0, headers: res.headers, body: b });
          });
        },
      );
      r.on('timeout', () => r.destroy(new Error('GlobalSign request timed out')));
      r.on('error', reject);
      if (data) r.write(data);
      r.end();
    });
  }
  private async token() {
    return (await this.req('POST', '/v2/login', { api_key: this.c.apiKey, api_secret: this.c.apiSecret })).body.access_token as string;
  }
  async balanceCents() {
    // Atlas is prepaid in issuance units, not money: units x configured unit price.
    const t = await this.token();
    const q = await this.req('GET', '/v2/quotas/issuance', undefined, t);
    const units = Number(q.body?.value ?? q.body);
    return this.c.unitPrice ? Math.round(units * Number(this.c.unitPrice) * 100) : null;
  }
  async place(req: OrderRequest): Promise<OrderState> {
    if (!req.csrPem) throw new Error('GlobalSign orders need a CSR');
    const t = await this.token();
    const now = Math.floor(Date.now() / 1000);
    const days = Math.min(req.validityDays || 90, 397);
    const r = await this.req(
      'POST',
      '/v2/certificates',
      { validity: { not_before: now, not_after: now + days * 86400 }, subject_dn: { common_name: req.names[0] }, san: { dns_names: req.names }, public_key: publicKeyPemFromCsr(req.csrPem) },
      t,
    );
    const id = String(r.headers.location || '').split('/').pop();
    if (!id) throw new Error('GlobalSign did not return a certificate location');
    return this.check(id);
  }
  async check(id: string): Promise<OrderState> {
    const t = await this.token();
    const b = (await this.req('GET', `/v2/certificates/${id}`, undefined, t)).body;
    if (b?.status === 'ISSUED' && b.certificate) {
      const chain = await this.req('GET', '/v2/trustchain', undefined, t).catch(() => ({ body: [] }) as any);
      return { status: 'ISSUED', externalOrderId: id, certificatePem: b.certificate, chainPem: Array.isArray(chain.body) ? chain.body.join('\n') : undefined };
    }
    if (b?.status === 'REVOKED') return { status: 'FAILED', error: 'GlobalSign certificate revoked' };
    return { status: 'PENDING_ISSUANCE', externalOrderId: id };
  }
}

/** SubjectPublicKeyInfo of a PKCS#10 CSR, as PEM. */
export function publicKeyPemFromCsr(csrPem: string): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const x509 = require('@peculiar/x509');
  const der = Buffer.from(new x509.Pkcs10CertificateRequest(csrPem).publicKey.rawData);
  return crypto.createPublicKey({ key: der, format: 'der', type: 'spki' }).export({ type: 'spki', format: 'pem' }).toString();
}

// ------------------------------------------------------------------ DigiCert (balance; issuance stays in CaDriverService)
export async function digicertBalanceCents(apiKey: string): Promise<number | null> {
  const r = await http<any>('https://www.digicert.com/services/v2/finance/balance', { headers: { 'X-DC-DEVKEY': apiKey, 'Content-Type': 'application/json' } });
  return cents(r.balance);
}

// ------------------------------------------------------------------ AWS Certificate Manager
export class AcmIssuer implements IssuerDriver {
  readonly purchasedFrom = 'AWS_ACM';
  constructor(private c: any) {}
  keyCustody(): KeyCustody {
    return this.c.exportable ? 'CLOUD_EXPORTABLE' : 'CLOUD_ONLY';
  }
  caaDomains() {
    return ['amazon.com', 'amazontrust.com', 'awstrust.com', 'amazonaws.com'];
  }
  estimateCostCents(names: string[]) {
    // Exportable public certificates are charged per FQDN (wildcards cost more); non-exportable are free.
    if (!this.c.exportable) return 0;
    return names.reduce((s, n) => s + (isWild(n) ? Number(this.c.wildcardPriceCents ?? 14900) : Number(this.c.fqdnPriceCents ?? 1500)), 0);
  }
  private async client() {
    return new ACMClient({ region: this.c.region || 'us-east-1', credentials: await awsCredentials(this.c) });
  }
  async place(req: OrderRequest): Promise<OrderState> {
    const acm = await this.client();
    const keyAlgorithm =
      req.keyAlgorithm === 'ECDSA_P384' ? 'EC_secp384r1' : req.keyAlgorithm === 'ECDSA_P256' ? 'EC_prime256v1' : req.keyAlgorithm === 'RSA_4096' ? 'RSA_4096' : 'RSA_2048';
    const r = await acm.send(
      new RequestCertificateCommand({
        DomainName: req.names[0],
        SubjectAlternativeNames: req.names.length > 1 ? req.names : undefined,
        ValidationMethod: 'DNS',
        KeyAlgorithm: keyAlgorithm as any,
        IdempotencyToken: req.orderRef.replace(/-/g, '').slice(0, 32),
        Options: this.c.exportable ? ({ Export: 'ENABLED' } as any) : undefined,
        Tags: [{ Key: 'managed-by', Value: 'certflow' }],
      }),
    );
    // Validation records appear a few seconds after the request.
    for (let i = 0; i < 5; i++) {
      const s = await this.check(r.CertificateArn!, req);
      if (s.dcv?.length || s.status !== 'PENDING_DCV') return s;
      await new Promise(res => setTimeout(res, 2000));
    }
    return { status: 'PENDING_DCV', externalOrderId: r.CertificateArn, resourceId: r.CertificateArn };
  }
  async check(arn: string, _req?: OrderRequest): Promise<OrderState> {
    const acm = await this.client();
    const c = (await acm.send(new DescribeCertificateCommand({ CertificateArn: arn }))).Certificate!;
    if (c.Status === 'ISSUED') {
      if (this.c.exportable) {
        const passphrase = crypto.randomBytes(24).toString('base64url');
        const e = await acm.send(new ExportCertificateCommand({ CertificateArn: arn, Passphrase: Buffer.from(passphrase) }));
        const key = crypto.createPrivateKey({ key: e.PrivateKey!, passphrase }).export({ type: 'pkcs8', format: 'pem' }).toString();
        return { status: 'ISSUED', externalOrderId: arn, resourceId: arn, certificatePem: e.Certificate, chainPem: e.CertificateChain, privateKeyPem: key };
      }
      const g = await acm.send(new GetCertificateCommand({ CertificateArn: arn }));
      return { status: 'ISSUED', externalOrderId: arn, resourceId: arn, certificatePem: g.Certificate, chainPem: g.CertificateChain };
    }
    if (['FAILED', 'VALIDATION_TIMED_OUT', 'REVOKED', 'INACTIVE', 'EXPIRED'].includes(String(c.Status))) {
      return { status: 'FAILED', error: `ACM ${c.Status}${c.FailureReason ? `: ${c.FailureReason}` : ''}` };
    }
    const dcv = (c.DomainValidationOptions || [])
      .filter(o => o.ResourceRecord)
      .map(o => ({ domain: o.DomainName!, name: o.ResourceRecord!.Name!.replace(/\.$/, ''), type: 'CNAME' as const, value: o.ResourceRecord!.Value!.replace(/\.$/, '') }));
    return { status: 'PENDING_DCV', externalOrderId: arn, resourceId: arn, dcv: dedupe(dcv) };
  }
}

// ------------------------------------------------------------------ Google Certificate Manager (Google-managed)
export class GcpCertificateManagerIssuer implements IssuerDriver {
  readonly purchasedFrom = 'GCP_CERTIFICATE_MANAGER';
  private g;
  constructor(private c: any) {
    this.g = normalizeGcp(c);
    if (!this.g.projectId) throw new Error('Certificate Manager needs a GCP projectId');
  }
  keyCustody(): KeyCustody {
    return 'CLOUD_ONLY';
  }
  caaDomains() {
    return ['pki.goog'];
  }
  estimateCostCents() {
    return 0;
  }
  private path(p: string) {
    return `projects/${this.g.projectId}/locations/${this.c.location || 'global'}${p}`;
  }
  private url(p: string) {
    return `https://certificatemanager.googleapis.com/v1/${this.path(p)}`;
  }
  private async h() {
    return { Authorization: `Bearer ${await gcpToken(this.g)}`, 'Content-Type': 'application/json' };
  }
  private authId(ref: string, domain: string) {
    return `cf-${crypto.createHash('sha256').update(`${ref}|${domain}`).digest('hex').slice(0, 20)}`;
  }
  private certId(ref: string) {
    return `cf-${ref.replace(/-/g, '').slice(0, 24)}`;
  }
  async place(req: OrderRequest): Promise<OrderState> {
    const h = await this.h();
    const domains = [...new Set(req.names.map(base))];
    const ignoreExists = (e: any) => {
      if (!String(e.message).startsWith('409')) throw e;
    };
    for (const d of domains) {
      await http(this.url(`/dnsAuthorizations?dnsAuthorizationId=${this.authId(req.orderRef, d)}`), { method: 'POST', headers: h, body: JSON.stringify({ domain: d }) }).catch(ignoreExists);
    }
    await http(this.url(`/certificates?certificateId=${this.certId(req.orderRef)}`), {
      method: 'POST',
      headers: h,
      body: JSON.stringify({
        managed: { domains: req.names, dnsAuthorizations: domains.map(d => this.path(`/dnsAuthorizations/${this.authId(req.orderRef, d)}`)) },
        labels: { 'managed-by': 'certflow' },
      }),
    }).catch(ignoreExists);
    return this.check(this.certId(req.orderRef), req);
  }
  async check(certId: string, req: OrderRequest): Promise<OrderState> {
    const h = await this.h();
    const cert = await http<any>(this.url(`/certificates/${certId}`), { headers: h });
    if (cert.managed?.state === 'ACTIVE' && cert.pemCertificate) {
      const [leaf, ...chain] = pemCerts(cert.pemCertificate);
      return { status: 'ISSUED', externalOrderId: certId, resourceId: cert.name, certificatePem: leaf, chainPem: chain.join('\n') || undefined };
    }
    if (cert.managed?.state === 'FAILED') return { status: 'FAILED', error: `Certificate Manager: ${JSON.stringify(cert.managed.provisioningIssue || {})}` };
    const dcv: DcvRecord[] = [];
    for (const d of [...new Set(req.names.map(base))]) {
      const a = await http<any>(this.url(`/dnsAuthorizations/${this.authId(req.orderRef, d)}`), { headers: h }).catch(() => null);
      if (a?.dnsResourceRecord) dcv.push({ domain: d, name: a.dnsResourceRecord.name.replace(/\.$/, ''), type: 'CNAME', value: a.dnsResourceRecord.data.replace(/\.$/, '') });
    }
    return { status: 'PENDING_DCV', externalOrderId: certId, resourceId: cert.name, dcv };
  }
}

// ------------------------------------------------------------------ Azure Key Vault
export class AzureKeyVaultIssuer implements IssuerDriver {
  readonly purchasedFrom = 'AZURE_KEY_VAULT';
  constructor(private c: any) {
    if (!c?.vaultUri) throw new Error('Azure Key Vault needs vaultUri');
  }
  keyCustody(): KeyCustody {
    return 'CLOUD_EXPORTABLE';
  }
  caaDomains() {
    const i = String(this.c.issuerName || 'Self').toLowerCase();
    return i.includes('digicert') ? ['digicert.com'] : i.includes('globalsign') ? ['globalsign.com'] : null;
  }
  estimateCostCents() {
    return cents(this.c.unitPrice ?? null);
  }
  private vault() {
    return String(this.c.vaultUri).replace(/\/$/, '');
  }
  private async h() {
    return { Authorization: `Bearer ${await azureToken(this.c, 'https://vault.azure.net/.default')}`, 'Content-Type': 'application/json' };
  }
  private name(ref: string) {
    return `cf-${ref.replace(/-/g, '').slice(0, 24)}`;
  }
  async place(req: OrderRequest): Promise<OrderState> {
    const ec = req.keyAlgorithm.startsWith('ECDSA');
    const name = this.name(req.orderRef);
    await http(`${this.vault()}/certificates/${name}/create?api-version=7.4`, {
      method: 'POST',
      headers: await this.h(),
      body: JSON.stringify({
        policy: {
          key_props: {
            exportable: true,
            kty: ec ? 'EC' : 'RSA',
            ...(ec ? { crv: req.keyAlgorithm === 'ECDSA_P384' ? 'P-384' : 'P-256' } : { key_size: req.keyAlgorithm === 'RSA_4096' ? 4096 : 2048 }),
            reuse_key: false,
          },
          secret_props: { contentType: 'application/x-pem-file' },
          x509_props: { subject: `CN=${req.names[0]}`, sans: { dns_names: req.names }, validity_months: Math.max(1, Math.round((req.validityDays || 90) / 30)) },
          issuer: { name: this.c.issuerName || 'Self' },
        },
        tags: { 'managed-by': 'certflow' },
      }),
    });
    return this.check(name);
  }
  async check(name: string): Promise<OrderState> {
    const op = await http<any>(`${this.vault()}/certificates/${name}/pending?api-version=7.4`, { headers: await this.h() }).catch(e => {
      if (String(e.message).startsWith('404')) return { status: 'completed' };
      throw e;
    });
    if (op.status === 'inProgress') return { status: 'PENDING_ISSUANCE', externalOrderId: name };
    if (op.status !== 'completed') return { status: 'FAILED', error: `Key Vault: ${op.status_details || op.error?.message || op.status}` };
    const secret = await http<any>(`${this.vault()}/secrets/${name}?api-version=7.4`, { headers: await this.h() });
    const pem = String(secret.value || '');
    const key = /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA |EC )?PRIVATE KEY-----/.exec(pem)?.[0];
    const [leaf, ...chain] = pemCerts(pem);
    if (!leaf || !key) return { status: 'FAILED', error: 'Key Vault secret did not contain a PEM certificate and key' };
    return {
      status: 'ISSUED',
      externalOrderId: name,
      resourceId: `${this.vault()}/certificates/${name}`,
      certificatePem: leaf,
      chainPem: chain.join('\n') || undefined,
      privateKeyPem: crypto.createPrivateKey(key).export({ type: 'pkcs8', format: 'pem' }).toString(),
    };
  }
}

// ------------------------------------------------------------------ OCI Certificates (issued by an OCI private CA)
export class OciCertificatesIssuer implements IssuerDriver {
  readonly purchasedFrom = 'OCI_CERTIFICATES';
  constructor(private c: any) {
    if (!c?.region || !c.compartmentOcid || !c.certificateAuthorityOcid) throw new Error('OCI Certificates needs region, compartmentOcid and certificateAuthorityOcid');
  }
  keyCustody(): KeyCustody {
    return 'CLOUD_EXPORTABLE';
  }
  caaDomains() {
    return null; // private CA
  }
  estimateCostCents() {
    return 0;
  }
  private mgmt() {
    return `https://certificatesmanagement.${this.c.region}.oci.oraclecloud.com/20210224`;
  }
  async place(req: OrderRequest): Promise<OrderState> {
    const alg = req.keyAlgorithm === 'ECDSA_P384' ? 'ECDSA_P384' : req.keyAlgorithm === 'RSA_4096' ? 'RSA4096' : req.keyAlgorithm === 'RSA_2048' ? 'RSA2048' : 'ECDSA_P256';
    const r = await ociRequest<any>(this.c, 'POST', `${this.mgmt()}/certificates`, {
      name: `cf-${req.orderRef.slice(0, 24)}`,
      compartmentId: this.c.compartmentOcid,
      certificateConfig: {
        configType: 'ISSUED_BY_INTERNAL_CA',
        issuerCertificateAuthorityId: this.c.certificateAuthorityOcid,
        certificateProfileType: 'TLS_SERVER_OR_CLIENT',
        subject: { commonName: req.names[0] },
        subjectAlternativeNames: req.names.map(value => ({ type: 'DNS', value })),
        keyAlgorithm: alg,
        signatureAlgorithm: alg.startsWith('ECDSA') ? 'SHA256_WITH_ECDSA' : 'SHA256_WITH_RSA',
        validity: { timeOfValidityNotAfter: new Date(Date.now() + (req.validityDays || 90) * 86_400_000).toISOString() },
      },
      freeformTags: { 'managed-by': 'certflow' },
    });
    return this.check(r.id);
  }
  async check(id: string): Promise<OrderState> {
    const c = await ociRequest<any>(this.c, 'GET', `${this.mgmt()}/certificates/${id}`);
    if (c.lifecycleState === 'CREATING') return { status: 'PENDING_ISSUANCE', externalOrderId: id };
    if (c.lifecycleState !== 'ACTIVE') return { status: 'FAILED', error: `OCI certificate ${c.lifecycleState}` };
    const b = await ociRequest<any>(
      this.c,
      'GET',
      `https://certificates.${this.c.region}.oci.oraclecloud.com/20210224/certificateBundles/${id}?certificateBundleType=CERTIFICATE_CONTENT_WITH_PRIVATE_KEY`,
    );
    return {
      status: 'ISSUED',
      externalOrderId: id,
      resourceId: id,
      certificatePem: b.certificatePem,
      chainPem: b.certChainPem,
      privateKeyPem: b.privateKeyPem ? crypto.createPrivateKey(b.privateKeyPem).export({ type: 'pkcs8', format: 'pem' }).toString() : undefined,
    };
  }
}

const dedupe = (d: DcvRecord[]) => d.filter((x, i) => d.findIndex(y => y.name === x.name && y.value === x.value) === i);

export function createIssuerDriver(provider: string, creds: any): IssuerDriver | null {
  switch (provider) {
    case 'NAMECHEAP':
      return new NamecheapIssuer(creds);
    case 'GODADDY':
      return new GoDaddyIssuer(creds);
    case 'GLOBALSIGN':
      return new GlobalSignAtlasIssuer(creds);
    case 'AWS_ACM':
      return new AcmIssuer(creds);
    case 'GCP_CERTIFICATE_MANAGER':
      return new GcpCertificateManagerIssuer(creds);
    case 'AZURE_KEYVAULT':
      return new AzureKeyVaultIssuer(creds);
    case 'OCI_CERTIFICATES':
      return new OciCertificatesIssuer(creds);
    default:
      return null; // handled by CaDriverService (ACME, DigiCert, Sectigo, Vault, AWS PCA, MSCA)
  }
}

/** CAA identities for providers that CaDriverService issues through. */
export const LEGACY_CAA: Record<string, string[]> = {
  LETS_ENCRYPT: ['letsencrypt.org'],
  ZEROSSL: ['sectigo.com', 'zerossl.com'],
  BUYPASS: ['buypass.com'],
  DIGICERT: ['digicert.com', 'www.digicert.com'],
  SECTIGO: ['sectigo.com', 'comodoca.com'],
  TELIA: ['telia.com'],
};

/** Key custody for any issuer value used on a request ('INTERNAL' or a CA integration provider). */
export function custodyOf(provider: string | null, creds: any): KeyCustody {
  if (!provider) return 'CSR';
  try {
    return createIssuerDriver(provider, creds)?.keyCustody() ?? 'CSR';
  } catch {
    return provider === 'GCP_CERTIFICATE_MANAGER' ? 'CLOUD_ONLY' : 'CSR';
  }
}
