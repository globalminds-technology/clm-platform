import * as crypto from 'crypto';
import { STSClient, AssumeRoleCommand } from '@aws-sdk/client-sts';

/** fetch with a timeout; throws with the provider's message on non-2xx. */
export async function http<T = any>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? 30_000) });
  const text = await res.text();
  let body: any = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg = typeof body === 'object' && body ? body.message || body.error?.message || body.error_description || body.error || JSON.stringify(body) : text;
    throw new Error(`${res.status} ${String(msg).slice(0, 400)}`);
  }
  return body as T;
}

// ------------------------------------------------------------------ AWS
export interface AwsCreds {
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
  roleArn?: string;
  externalId?: string;
  region?: string;
}

/** Static keys, or STS AssumeRole (cross-account) when roleArn is set. */
export async function awsCredentials(c: AwsCreds) {
  if (c.roleArn) {
    const sts = new STSClient({
      region: c.region || 'us-east-1',
      credentials: c.accessKeyId && c.secretAccessKey ? { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, sessionToken: c.sessionToken } : undefined,
    });
    const r = await sts.send(new AssumeRoleCommand({ RoleArn: c.roleArn, RoleSessionName: `certflow-${Date.now()}`, DurationSeconds: 900, ExternalId: c.externalId }));
    if (!r.Credentials?.AccessKeyId) throw new Error(`AssumeRole ${c.roleArn} returned no credentials`);
    return { accessKeyId: r.Credentials.AccessKeyId, secretAccessKey: r.Credentials.SecretAccessKey!, sessionToken: r.Credentials.SessionToken };
  }
  if (!c.accessKeyId || !c.secretAccessKey) throw new Error('AWS credentials need accessKeyId/secretAccessKey or roleArn');
  return { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, sessionToken: c.sessionToken };
}

// ------------------------------------------------------------------ Azure
export interface AzureCreds {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  subscriptionId?: string;
  resourceGroup?: string;
  vaultName?: string;
}
/** Cache keys include the secret, so a wrong one never gets the right one's token. */
const secretHash = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const azureCache = new Map<string, { token: string; exp: number }>();
/** OAuth2 client credentials; scope e.g. https://management.azure.com/.default or https://vault.azure.net/.default */
export async function azureToken(c: AzureCreds, scope: string): Promise<string> {
  if (!c?.tenantId || !c.clientId || !c.clientSecret) throw new Error('Azure credentials need tenantId, clientId and clientSecret');
  const key = `${c.tenantId}|${c.clientId}|${scope}|${secretHash(c.clientSecret)}`;
  const hit = azureCache.get(key);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const r = await http<any>(`https://login.microsoftonline.com/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret, scope }).toString(),
  });
  azureCache.set(key, { token: r.access_token, exp: Date.now() + (r.expires_in || 3600) * 1000 });
  return r.access_token;
}

// ------------------------------------------------------------------ GCP
export interface GcpCreds {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}
export function normalizeGcp(raw: any): GcpCreds {
  if (raw?.serviceAccountJson && typeof raw.serviceAccountJson === 'string') {
    try {
      raw = { ...JSON.parse(raw.serviceAccountJson), ...raw };
    } catch {
      /* not JSON */
    }
  }
  return {
    projectId: raw?.projectId || raw?.gcpProjectId || raw?.project_id,
    clientEmail: raw?.clientEmail || raw?.gcpClientEmail || raw?.client_email,
    privateKey: raw?.privateKey || raw?.gcpPrivateKey || raw?.private_key,
  };
}
const gcpCache = new Map<string, { token: string; exp: number }>();
/** Service-account JWT bearer flow. */
export async function gcpToken(c: GcpCreds, scope = 'https://www.googleapis.com/auth/cloud-platform'): Promise<string> {
  if (!c?.clientEmail || !c.privateKey) throw new Error('GCP credentials need a service account (clientEmail, privateKey)');
  const key = `${c.clientEmail}|${scope}|${secretHash(c.privateKey)}`;
  const hit = gcpCache.get(key);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iss: c.clientEmail, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(c.privateKey, 'base64url');
  const r = await http<any>('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }).toString(),
  });
  gcpCache.set(key, { token: r.access_token, exp: Date.now() + (r.expires_in || 3600) * 1000 });
  return r.access_token;
}

// ------------------------------------------------------------------ OCI
export interface OciCreds {
  tenancyOcid: string;
  userOcid: string;
  fingerprint: string;
  privateKey: string;
  region: string;
  compartmentOcid?: string;
}
/** OCI HTTP Signature (draft-cavage, rsa-sha256) request. */
export async function ociRequest<T = any>(c: OciCreds, method: string, url: string, body?: unknown): Promise<T> {
  if (!c?.tenancyOcid || !c.userOcid || !c.fingerprint || !c.privateKey) throw new Error('OCI credentials need tenancyOcid, userOcid, fingerprint and privateKey');
  const u = new URL(url);
  const payload = body === undefined ? '' : JSON.stringify(body);
  const headers: Record<string, string> = {
    date: new Date().toUTCString(),
    host: u.host,
  };
  const signed = ['(request-target)', 'date', 'host'];
  const m = method.toLowerCase();
  if (['post', 'put', 'patch'].includes(m)) {
    headers['content-type'] = 'application/json';
    headers['content-length'] = String(Buffer.byteLength(payload));
    headers['x-content-sha256'] = crypto.createHash('sha256').update(payload).digest('base64');
    signed.push('x-content-sha256', 'content-type', 'content-length');
  }
  const signingString = signed
    .map(h => (h === '(request-target)' ? `(request-target): ${m} ${u.pathname}${u.search}` : `${h}: ${headers[h]}`))
    .join('\n');
  const signature = crypto.createSign('RSA-SHA256').update(signingString).sign(c.privateKey, 'base64');
  headers.authorization = `Signature version="1",keyId="${c.tenancyOcid}/${c.userOcid}/${c.fingerprint}",algorithm="rsa-sha256",headers="${signed.join(' ')}",signature="${signature}"`;
  return http<T>(url, { method, headers, body: payload || undefined });
}

/** Splits a PEM bundle into its certificates. */
export const pemCerts = (pem: string) => (pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || []).map(s => s.trim());
export const fingerprintOf = (pem: string) => new crypto.X509Certificate(pem).fingerprint256.replace(/:/g, '').toLowerCase();
export const issuerCnOf = (pem: string) => {
  const issuer = new crypto.X509Certificate(pem).issuer;
  return /CN=([^\n,]+)/.exec(issuer)?.[1]?.trim() || /O=([^\n,]+)/.exec(issuer)?.[1]?.trim() || issuer.split('\n')[0] || 'Unknown';
};
