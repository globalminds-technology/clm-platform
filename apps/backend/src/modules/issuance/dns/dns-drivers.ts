import { ChangeResourceRecordSetsCommand, ListHostedZonesCommand, ListResourceRecordSetsCommand, Route53Client } from '@aws-sdk/client-route-53';
import { awsCredentials, azureToken, gcpToken, http, normalizeGcp, ociRequest, type AwsCreds, type AzureCreds, type OciCreds } from '../cloud/cloud-auth';

export type DnsProviderType = 'ROUTE53' | 'CLOUDFLARE' | 'GODADDY' | 'NAMECHEAP' | 'AZURE_DNS' | 'GCP_DNS' | 'OCI_DNS';
export type RecordType = 'TXT' | 'CNAME';

/**
 * Every driver works on full record sets: get the current values for a name, then set the
 * merged list. This keeps two TXT values on the same name (wildcard + apex validation).
 */
export interface DnsDriver {
  listZones(): Promise<string[]>;
  get(zone: string, fqdn: string, type: RecordType): Promise<string[]>;
  set(zone: string, fqdn: string, type: RecordType, values: string[]): Promise<void>;
}

const rel = (fqdn: string, zone: string) => (fqdn === zone ? '@' : fqdn.slice(0, -(zone.length + 1)));
const unq = (v: string) => v.replace(/^"|"$/g, '').replace(/"\s*"/g, '');
const TTL = 60;

export async function addValue(d: DnsDriver, zone: string, fqdn: string, type: RecordType, value: string) {
  const cur = await d.get(zone, fqdn, type);
  if (type === 'CNAME') return d.set(zone, fqdn, type, [value]);
  if (!cur.includes(value)) await d.set(zone, fqdn, type, [...cur, value]);
}
export async function removeValue(d: DnsDriver, zone: string, fqdn: string, type: RecordType, value: string) {
  const cur = await d.get(zone, fqdn, type);
  if (!cur.length) return;
  await d.set(zone, fqdn, type, type === 'CNAME' ? [] : cur.filter(v => v !== value));
}

// ------------------------------------------------------------------ Route 53
class Route53Driver implements DnsDriver {
  constructor(private c: AwsCreds) {}
  private async client() {
    return new Route53Client({ region: 'us-east-1', credentials: await awsCredentials(this.c) });
  }
  private async zoneId(zone: string) {
    const r53 = await this.client();
    let marker: string | undefined;
    do {
      const r: any = await r53.send(new ListHostedZonesCommand({ Marker: marker }));
      const z = r.HostedZones?.find((h: any) => h.Name.replace(/\.$/, '') === zone && !h.Config?.PrivateZone);
      if (z) return { r53, id: z.Id.replace('/hostedzone/', '') };
      marker = r.IsTruncated ? r.NextMarker : undefined;
    } while (marker);
    throw new Error(`Route 53 has no public hosted zone '${zone}'`);
  }
  async listZones() {
    const r53 = await this.client();
    const out: string[] = [];
    let marker: string | undefined;
    do {
      const r: any = await r53.send(new ListHostedZonesCommand({ Marker: marker }));
      out.push(...(r.HostedZones || []).filter((h: any) => !h.Config?.PrivateZone).map((h: any) => h.Name.replace(/\.$/, '')));
      marker = r.IsTruncated ? r.NextMarker : undefined;
    } while (marker);
    return out;
  }
  async get(zone: string, fqdn: string, type: RecordType) {
    const { r53, id } = await this.zoneId(zone);
    const r: any = await r53.send(new ListResourceRecordSetsCommand({ HostedZoneId: id, StartRecordName: fqdn, StartRecordType: type, MaxItems: 1 }));
    const rs = r.ResourceRecordSets?.find((s: any) => s.Name.replace(/\.$/, '').replace(/\\052/g, '*') === fqdn && s.Type === type);
    return (rs?.ResourceRecords || []).map((x: any) => (type === 'TXT' ? unq(x.Value) : x.Value.replace(/\.$/, '')));
  }
  async set(zone: string, fqdn: string, type: RecordType, values: string[]) {
    const { r53, id } = await this.zoneId(zone);
    const current = await this.get(zone, fqdn, type);
    const rr = (vals: string[]) => ({ Name: fqdn, Type: type, TTL: TTL, ResourceRecords: vals.map(v => ({ Value: type === 'TXT' ? `"${v}"` : v })) });
    const change = values.length ? { Action: 'UPSERT', ResourceRecordSet: rr(values) } : current.length ? { Action: 'DELETE', ResourceRecordSet: rr(current) } : null;
    if (!change) return;
    await r53.send(new ChangeResourceRecordSetsCommand({ HostedZoneId: id, ChangeBatch: { Comment: 'CertFlow validation', Changes: [change as any] } }));
  }
}

// ------------------------------------------------------------------ Cloudflare
class CloudflareDriver implements DnsDriver {
  constructor(private c: { apiToken: string }) {
    if (!c?.apiToken) throw new Error('Cloudflare needs an API token (Zone.DNS edit)');
  }
  private h() {
    return { Authorization: `Bearer ${this.c.apiToken}`, 'Content-Type': 'application/json' };
  }
  private async zoneId(zone: string) {
    const r = await http<any>(`https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(zone)}`, { headers: this.h() });
    const id = r.result?.[0]?.id;
    if (!id) throw new Error(`Cloudflare has no zone '${zone}'`);
    return id;
  }
  async listZones() {
    const r = await http<any>('https://api.cloudflare.com/client/v4/zones?per_page=50', { headers: this.h() });
    return (r.result || []).map((z: any) => z.name);
  }
  private async records(zone: string, fqdn: string, type: RecordType) {
    const id = await this.zoneId(zone);
    const r = await http<any>(`https://api.cloudflare.com/client/v4/zones/${id}/dns_records?type=${type}&name=${encodeURIComponent(fqdn)}`, { headers: this.h() });
    return { id, recs: (r.result || []) as any[] };
  }
  async get(zone: string, fqdn: string, type: RecordType) {
    return (await this.records(zone, fqdn, type)).recs.map(r => unq(r.content));
  }
  async set(zone: string, fqdn: string, type: RecordType, values: string[]) {
    const { id, recs } = await this.records(zone, fqdn, type);
    for (const r of recs.filter(r => !values.includes(unq(r.content)))) {
      await http(`https://api.cloudflare.com/client/v4/zones/${id}/dns_records/${r.id}`, { method: 'DELETE', headers: this.h() });
    }
    for (const v of values.filter(v => !recs.some(r => unq(r.content) === v))) {
      await http(`https://api.cloudflare.com/client/v4/zones/${id}/dns_records`, {
        method: 'POST', headers: this.h(), body: JSON.stringify({ type, name: fqdn, content: v, ttl: TTL, proxied: false }),
      });
    }
  }
}

// ------------------------------------------------------------------ GoDaddy
class GoDaddyDriver implements DnsDriver {
  private base: string;
  constructor(private c: { apiKey: string; apiSecret: string; ote?: boolean }) {
    if (!c?.apiKey || !c.apiSecret) throw new Error('GoDaddy needs apiKey and apiSecret');
    this.base = c.ote ? 'https://api.ote-godaddy.com' : 'https://api.godaddy.com';
  }
  private h() {
    return { Authorization: `sso-key ${this.c.apiKey}:${this.c.apiSecret}`, 'Content-Type': 'application/json', Accept: 'application/json' };
  }
  async listZones() {
    const r = await http<any[]>(`${this.base}/v1/domains?statuses=ACTIVE&limit=500`, { headers: this.h() });
    return r.map(d => d.domain);
  }
  async get(zone: string, fqdn: string, type: RecordType) {
    const r = await http<any[]>(`${this.base}/v1/domains/${zone}/records/${type}/${encodeURIComponent(rel(fqdn, zone))}`, { headers: this.h() });
    return (r || []).map(x => String(x.data).replace(/\.$/, ''));
  }
  async set(zone: string, fqdn: string, type: RecordType, values: string[]) {
    const name = encodeURIComponent(rel(fqdn, zone));
    if (!values.length) {
      await http(`${this.base}/v1/domains/${zone}/records/${type}/${name}`, { method: 'DELETE', headers: this.h() });
      return;
    }
    await http(`${this.base}/v1/domains/${zone}/records/${type}/${name}`, {
      method: 'PUT', headers: this.h(), body: JSON.stringify(values.map(data => ({ data, ttl: 600 }))),
    });
  }
}

// ------------------------------------------------------------------ Namecheap
/** Namecheap replaces the whole host list on setHosts, so the full list is read and written. */
class NamecheapDriver implements DnsDriver {
  private base: string;
  constructor(private c: { apiUser: string; apiKey: string; userName?: string; clientIp: string; sandbox?: boolean }) {
    if (!c?.apiUser || !c.apiKey || !c.clientIp) throw new Error('Namecheap needs apiUser, apiKey and the whitelisted clientIp');
    this.base = c.sandbox ? 'https://api.sandbox.namecheap.com/xml.response' : 'https://api.namecheap.com/xml.response';
  }
  async call(command: string, params: Record<string, string>, method: 'GET' | 'POST' = 'GET'): Promise<string> {
    const q = new URLSearchParams({ ApiUser: this.c.apiUser, ApiKey: this.c.apiKey, UserName: this.c.userName || this.c.apiUser, ClientIp: this.c.clientIp, Command: command, ...params });
    const res = await fetch(method === 'GET' ? `${this.base}?${q}` : this.base, {
      method, signal: AbortSignal.timeout(30_000),
      ...(method === 'POST' ? { body: q.toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } } : {}),
    });
    const xml = await res.text();
    if (!/Status="OK"/.test(xml)) throw new Error(`Namecheap ${command}: ${/<Error[^>]*>([^<]+)<\/Error>/.exec(xml)?.[1] || `HTTP ${res.status}`}`);
    return xml;
  }
  private split(zone: string) {
    const i = zone.indexOf('.');
    return { SLD: zone.slice(0, i), TLD: zone.slice(i + 1) };
  }
  private async hosts(zone: string) {
    const xml = await this.call('namecheap.domains.dns.getHosts', this.split(zone));
    return [...xml.matchAll(/<host\s([^>]+)\/>/gi)].map(m => {
      const a = Object.fromEntries([...m[1]!.matchAll(/(\w+)="([^"]*)"/g)].map(x => [x[1]!.toLowerCase(), x[2]!]));
      return { name: a.name!, type: a.type!, address: a.address!, ttl: a.ttl || '1800', mxpref: a.mxpref || '10' };
    });
  }
  async listZones() {
    const xml = await this.call('namecheap.domains.getList', { PageSize: '100' });
    return [...xml.matchAll(/<Domain [^>]*Name="([^"]+)"/g)].map(m => m[1]!);
  }
  async get(zone: string, fqdn: string, type: RecordType) {
    const name = rel(fqdn, zone);
    return (await this.hosts(zone)).filter(h => h.name === name && h.type === type).map(h => h.address.replace(/\.$/, ''));
  }
  async set(zone: string, fqdn: string, type: RecordType, values: string[]) {
    const name = rel(fqdn, zone);
    const keep = (await this.hosts(zone)).filter(h => !(h.name === name && h.type === type));
    const all = [...keep, ...values.map(v => ({ name, type, address: v, ttl: String(TTL), mxpref: '10' }))];
    const p: Record<string, string> = { ...this.split(zone) };
    all.forEach((h, i) => {
      p[`HostName${i + 1}`] = h.name;
      p[`RecordType${i + 1}`] = h.type;
      p[`Address${i + 1}`] = h.address;
      p[`TTL${i + 1}`] = h.ttl;
      if (h.type === 'MX') p[`MXPref${i + 1}`] = h.mxpref;
    });
    await this.call('namecheap.domains.dns.setHosts', p, 'POST');
  }
}

// ------------------------------------------------------------------ Azure DNS
class AzureDnsDriver implements DnsDriver {
  constructor(private c: AzureCreds) {
    if (!c?.subscriptionId || !c.resourceGroup) throw new Error('Azure DNS needs subscriptionId and resourceGroup');
  }
  private url(zone: string, path = '') {
    return `https://management.azure.com/subscriptions/${this.c.subscriptionId}/resourceGroups/${this.c.resourceGroup}/providers/Microsoft.Network/dnsZones/${zone}${path}?api-version=2018-05-01`;
  }
  private async h() {
    return { Authorization: `Bearer ${await azureToken(this.c, 'https://management.azure.com/.default')}`, 'Content-Type': 'application/json' };
  }
  async listZones() {
    const r = await http<any>(this.url('').replace('/dnsZones/?', '/dnsZones?'), { headers: await this.h() });
    return (r.value || []).map((z: any) => z.name);
  }
  async get(zone: string, fqdn: string, type: RecordType) {
    try {
      const r = await http<any>(this.url(zone, `/${type}/${rel(fqdn, zone)}`), { headers: await this.h() });
      return type === 'TXT' ? (r.properties?.TXTRecords || []).map((t: any) => t.value.join('')) : r.properties?.CNAMERecord ? [r.properties.CNAMERecord.cname.replace(/\.$/, '')] : [];
    } catch (e: any) {
      if (String(e.message).startsWith('404')) return [];
      throw e;
    }
  }
  async set(zone: string, fqdn: string, type: RecordType, values: string[]) {
    const url = this.url(zone, `/${type}/${rel(fqdn, zone)}`);
    if (!values.length) {
      await http(url, { method: 'DELETE', headers: await this.h() });
      return;
    }
    const properties = type === 'TXT' ? { TTL, TXTRecords: values.map(v => ({ value: [v] })) } : { TTL, CNAMERecord: { cname: values[0] } };
    await http(url, { method: 'PUT', headers: await this.h(), body: JSON.stringify({ properties }) });
  }
}

// ------------------------------------------------------------------ Google Cloud DNS
class GcpDnsDriver implements DnsDriver {
  private c;
  constructor(raw: any) {
    this.c = normalizeGcp(raw);
    if (!this.c.projectId) throw new Error('Google Cloud DNS needs projectId');
  }
  private async h() {
    return { Authorization: `Bearer ${await gcpToken(this.c, 'https://www.googleapis.com/auth/ndev.clouddns.readwrite')}`, 'Content-Type': 'application/json' };
  }
  private async zoneName(zone: string) {
    const r = await http<any>(`https://dns.googleapis.com/dns/v1/projects/${this.c.projectId}/managedZones?dnsName=${zone}.`, { headers: await this.h() });
    const z = r.managedZones?.find((m: any) => m.visibility !== 'private');
    if (!z) throw new Error(`Cloud DNS has no public zone '${zone}'`);
    return z.name;
  }
  async listZones() {
    const r = await http<any>(`https://dns.googleapis.com/dns/v1/projects/${this.c.projectId}/managedZones`, { headers: await this.h() });
    return (r.managedZones || []).filter((m: any) => m.visibility !== 'private').map((m: any) => m.dnsName.replace(/\.$/, ''));
  }
  private async rrset(zone: string, fqdn: string, type: RecordType) {
    const z = await this.zoneName(zone);
    const r = await http<any>(`https://dns.googleapis.com/dns/v1/projects/${this.c.projectId}/managedZones/${z}/rrsets?name=${fqdn}.&type=${type}`, { headers: await this.h() });
    return { z, rs: r.rrsets?.[0] };
  }
  async get(zone: string, fqdn: string, type: RecordType) {
    const { rs } = await this.rrset(zone, fqdn, type);
    return (rs?.rrdatas || []).map((v: string) => (type === 'TXT' ? unq(v) : v.replace(/\.$/, '')));
  }
  async set(zone: string, fqdn: string, type: RecordType, values: string[]) {
    const { z, rs } = await this.rrset(zone, fqdn, type);
    const change: any = { deletions: rs ? [rs] : [], additions: [] };
    if (values.length) change.additions.push({ name: `${fqdn}.`, type, ttl: TTL, rrdatas: values.map(v => (type === 'TXT' ? `"${v}"` : `${v}.`)) });
    if (!change.deletions.length && !change.additions.length) return;
    await http(`https://dns.googleapis.com/dns/v1/projects/${this.c.projectId}/managedZones/${z}/changes`, { method: 'POST', headers: await this.h(), body: JSON.stringify(change) });
  }
}

// ------------------------------------------------------------------ OCI DNS
class OciDnsDriver implements DnsDriver {
  constructor(private c: OciCreds) {
    if (!c?.region || !c.compartmentOcid) throw new Error('OCI DNS needs region and compartmentOcid');
  }
  private base() {
    return `https://dns.${this.c.region}.oraclecloud.com/20180115`;
  }
  async listZones() {
    const r = await ociRequest<any[]>(this.c, 'GET', `${this.base()}/zones?compartmentId=${encodeURIComponent(this.c.compartmentOcid!)}&zoneType=PRIMARY`);
    return (r || []).map(z => z.name);
  }
  async get(zone: string, fqdn: string, type: RecordType) {
    try {
      const r = await ociRequest<any>(this.c, 'GET', `${this.base()}/zones/${zone}/records/${fqdn}/${type}`);
      return (r.items || []).map((i: any) => (type === 'TXT' ? unq(i.rdata) : i.rdata.replace(/\.$/, '')));
    } catch (e: any) {
      if (String(e.message).startsWith('404')) return [];
      throw e;
    }
  }
  async set(zone: string, fqdn: string, type: RecordType, values: string[]) {
    await ociRequest(this.c, 'PUT', `${this.base()}/zones/${zone}/records/${fqdn}/${type}`, {
      items: values.map(v => ({ domain: fqdn, rtype: type, ttl: TTL, rdata: type === 'TXT' ? `"${v}"` : v })),
    });
  }
}

export function createDnsDriver(provider: DnsProviderType, creds: any): DnsDriver {
  switch (provider) {
    case 'ROUTE53': return new Route53Driver(creds);
    case 'CLOUDFLARE': return new CloudflareDriver(creds);
    case 'GODADDY': return new GoDaddyDriver(creds);
    case 'NAMECHEAP': return new NamecheapDriver(creds);
    case 'AZURE_DNS': return new AzureDnsDriver(creds);
    case 'GCP_DNS': return new GcpDnsDriver(creds);
    case 'OCI_DNS': return new OciDnsDriver(creds);
    default: throw new Error(`Unsupported DNS provider ${provider}`);
  }
}

/** Credential fields each provider needs (for validation and the portal form). */
export const DNS_PROVIDER_FIELDS: Record<DnsProviderType, string[]> = {
  ROUTE53: ['accessKeyId', 'secretAccessKey', 'roleArn', 'externalId'],
  CLOUDFLARE: ['apiToken'],
  GODADDY: ['apiKey', 'apiSecret', 'ote'],
  NAMECHEAP: ['apiUser', 'apiKey', 'userName', 'clientIp', 'sandbox'],
  AZURE_DNS: ['tenantId', 'clientId', 'clientSecret', 'subscriptionId', 'resourceGroup'],
  GCP_DNS: ['projectId', 'clientEmail', 'privateKey'],
  OCI_DNS: ['tenancyOcid', 'userOcid', 'fingerprint', 'privateKey', 'region', 'compartmentOcid'],
};
