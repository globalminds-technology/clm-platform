import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'crypto';
import { startApp, type TestApi } from '../support/app';
import { dropTenants, registerTenant, testPassword, uniq, type TestTenant } from '../support/fixtures';
import { CryptoService } from '../../src/shared/crypto/crypto.service';

/**
 * Company SSO against a real Keycloak (the `clm` realm imported from
 * infra/docker/keycloak/realm-export.json). A second realm in the same
 * Keycloak plays the customer's identity provider, so the whole broker path
 * runs: home-IdP discovery -> Keycloak -> customer IdP login -> broker ->
 * code + PKCE exchange -> ID token checks -> CertFlow session.
 *
 * Runs only when Keycloak is configured (KEYCLOAK_ADMIN_CLIENT_ID/SECRET) and
 * a master admin is given for creating the customer realm
 * (KEYCLOAK_TEST_ADMIN_USER / KEYCLOAK_TEST_ADMIN_PASSWORD). CI sets these.
 */
const KC = (process.env.KEYCLOAK_URL || '').replace(/\/$/, '');
const enabled = !!(KC && process.env.KEYCLOAK_ADMIN_CLIENT_ID && process.env.KEYCLOAK_ADMIN_CLIENT_SECRET && process.env.KEYCLOAK_TEST_ADMIN_PASSWORD);
const PORTAL = (process.env.PORTAL_URL || 'http://localhost:3000').replace(/\/$/, '');
const REDIRECT = `${PORTAL}/sso/callback`;

/** Minimal browser: follows redirects, keeps cookies, submits Keycloak's HTML forms. */
class Browser {
  /** Cookies keyed by path + name: Keycloak scopes its session cookies to /realms/<realm>/. */
  private cookies = new Map<string, { path: string; name: string; value: string }>();

  private store(res: Response, url: string) {
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const i = pair!.indexOf('=');
      const name = pair!.slice(0, i).trim();
      const value = pair!.slice(i + 1).trim();
      const pathAttr = attrs.map(x => x.trim()).find(x => /^path=/i.test(x));
      const path = pathAttr ? pathAttr.slice(5) : new URL(url).pathname.replace(/\/[^/]*$/, '') || '/';
      const key = `${path}|${name}`;
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(c) || value === '') this.cookies.delete(key);
      else this.cookies.set(key, { path, name, value });
    }
  }

  private cookieHeader(url: string) {
    const path = new URL(url).pathname;
    return [...this.cookies.values()]
      .filter(c => path === c.path || path.startsWith(c.path.endsWith('/') ? c.path : `${c.path}/`))
      .sort((x, y) => y.path.length - x.path.length)
      .map(c => `${c.name}=${c.value}`)
      .join('; ');
  }

  async request(url: string, init: RequestInit = {}) {
    const res = await fetch(url, {
      ...init,
      redirect: 'manual',
      headers: { ...(init.headers as Record<string, string>), Cookie: this.cookieHeader(url) },
    });
    this.store(res, url);
    return res;
  }

  /** Walks the login until Keycloak redirects to `stopAt`; fills username/password on login forms. */
  async signIn(start: string, stopAt: string, creds: { username: string; password: string }): Promise<URL> {
    let url = start;
    let init: RequestInit = {};
    const visited: string[] = [];
    for (let step = 0; step < 20; step++) {
      if (url.startsWith(stopAt)) return new URL(url);
      visited.push(url.split('?')[0]!);
      const res = await this.request(url, init);
      init = {};
      if (res.status >= 300 && res.status < 400) {
        url = new URL(res.headers.get('location')!, url).toString();
        continue;
      }
      const html = await res.text();
      const form = /<form[^>]*action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/i.exec(html);
      if (res.status !== 200 || !form) {
        const msg = /<span[^>]*(?:kc-feedback-text|input-error)[^>]*>([\s\S]*?)<\/span>/i.exec(html)?.[1]?.trim();
        throw new Error(`Login stopped at ${url.split('?')[0]} (HTTP ${res.status})${msg ? `: ${msg}` : ''}; path: ${visited.join(' -> ')}`);
      }
      const fields = new URLSearchParams();
      for (const m of form[2]!.matchAll(/<input[^>]*>/gi)) {
        const name = /name="([^"]+)"/.exec(m[0])?.[1];
        if (!name) continue;
        const value = /value="([^"]*)"/.exec(m[0])?.[1] ?? '';
        fields.set(name, decode(value));
      }
      if (fields.has('username') || /name="username"/.test(form[2]!)) fields.set('username', creds.username);
      if (/name="password"/.test(form[2]!)) fields.set('password', creds.password);
      url = new URL(decode(form[1]!), url).toString();
      init = { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: fields.toString() };
    }
    throw new Error(`Login did not finish: ${visited.join(' -> ')}`);
  }
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&#x3D;/gi, '=').replace(/&quot;/g, '"');

async function masterToken(): Promise<string> {
  const res = await fetch(`${KC}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: process.env.KEYCLOAK_TEST_ADMIN_USER || 'admin',
      password: process.env.KEYCLOAK_TEST_ADMIN_PASSWORD!,
    }),
  });
  const j: any = await res.json();
  if (!j.access_token) throw new Error(`master admin login failed: ${j.error_description || res.status}`);
  return j.access_token;
}

async function kcAdmin(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${KC}/admin/realms${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status >= 300 && res.status !== 404) throw new Error(`Keycloak ${method} ${path}: ${res.status} ${await res.text()}`);
  return res;
}

describe('company SSO through Keycloak', { skip: !enabled && 'Keycloak not configured (set KEYCLOAK_* and KEYCLOAK_TEST_ADMIN_PASSWORD)' }, () => {
  let api: TestApi;
  let t: TestTenant;
  let admin = '';
  const id = uniq();
  const customerRealm = `cust-${id}`;
  const domain = `sso-${id}.example.com`;
  const employee = { username: `alice-${id}`, email: `alice@${domain}`, password: testPassword() };
  const brokerSecret = randomBytes(24).toString('base64url');
  let providerId = '';

  before(async () => {
    process.env.PORTAL_URL = PORTAL;
    api = await startApp();
    t = await registerTenant(api, 'sso');
    admin = await masterToken();

    // The customer's own identity provider: a realm with one employee.
    await kcAdmin(admin, 'POST', '', {
      realm: customerRealm,
      enabled: true,
      sslRequired: 'none',
      clients: [{
        clientId: 'certflow',
        enabled: true,
        protocol: 'openid-connect',
        publicClient: false,
        secret: brokerSecret,
        standardFlowEnabled: true,
        directAccessGrantsEnabled: false,
        redirectUris: [`${KC}/realms/clm/broker/*`],
      }],
      users: [{
        username: employee.username,
        email: employee.email,
        emailVerified: true,
        firstName: 'Alice',
        lastName: 'Example',
        enabled: true,
        credentials: [{ type: 'password', value: employee.password, temporary: false }],
      }],
    });

    // The tenant owns the domain (DNS verification itself is covered elsewhere).
    await api.admin.query(
      `INSERT INTO verified_domains (tenant_id, domain, verification_token, status, verified_at) VALUES ($1, $2, $3, 'VERIFIED', NOW())`,
      [t.id, domain, randomBytes(8).toString('hex')],
    );
    // The provider is inserted directly because the API (rightly) demands an https issuer
    // and this test Keycloak runs on http.
    const crypto = api.app.get(CryptoService, { strict: false });
    const slug = (await api.admin.query('SELECT slug FROM tenants WHERE id = $1', [t.id])).rows[0].slug;
    providerId = (
      await api.admin.query(
        `INSERT INTO tenant_identity_providers (tenant_id, alias, kind, protocol, display_name, domains, config, encrypted_secret, default_role)
         VALUES ($1, $2, 'OIDC', 'OIDC', 'Customer IdP', $3, $4, $5, 'AUDITOR') RETURNING id`,
        [t.id, `${slug}-oidc-${id.slice(-6)}`, [domain], JSON.stringify({ clientId: 'certflow', issuer: `${KC}/realms/${customerRealm}` }),
         JSON.stringify(crypto.encryptAes256Gcm(brokerSecret))],
      )
    ).rows[0].id;
  });

  after(async () => {
    if (providerId && t) await api.call(`/account/identity/providers/${providerId}`, { method: 'DELETE', token: t.token }).catch(() => undefined);
    if (admin) {
      await kcAdmin(admin, 'DELETE', `/${customerRealm}`).catch(() => undefined);
      const org = t && (await api.admin.query('SELECT keycloak_org_id FROM tenants WHERE id = $1', [t.id])).rows[0]?.keycloak_org_id;
      if (org) await kcAdmin(await masterToken(), 'DELETE', `/clm/organizations/${org}`).catch(() => undefined);
    }
    await dropTenants(api, [t?.id].filter(Boolean));
    await api?.close();
  });

  test('readiness reports Keycloak up (service account signs in)', async () => {
    const r = await api.call('/health/readiness');
    assert.equal(r.json.sso, 'UP');
  });

  test('the portals are pointed at the public Keycloak address', async () => {
    const r = await api.call('/auth/sso/config');
    assert.equal(r.status, 200);
    assert.equal(r.json.authServerUrl, (process.env.KEYCLOAK_PUBLIC_URL || KC).replace(/\/$/, ''));
    assert.equal(r.json.realm, 'clm');
  });

  test('syncing the provider creates the organization and broker in Keycloak', async () => {
    const r = await api.call(`/account/identity/providers/${providerId}/sync`, { method: 'POST', token: t.token });
    assert.ok([200, 201].includes(r.status), JSON.stringify(r.json));
    assert.equal(r.json.status, 'ACTIVE', r.json.lastError);
  });

  test('an employee signs in with the company IdP and gets a CertFlow session', async () => {
    const verifier = randomBytes(48).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const state = randomBytes(12).toString('hex');
    const disc = await api.call(
      `/auth/sso/discover?${new URLSearchParams({ email: employee.email, client: 'tenant-portal', redirectUri: REDIRECT, codeChallenge: challenge, state })}`,
    );
    assert.equal(disc.status, 200);
    assert.equal(disc.json.sso, true);
    assert.ok(disc.json.authorizationUrl, 'authorization URL for the company IdP');

    const back = await new Browser().signIn(disc.json.authorizationUrl, REDIRECT, { username: employee.username, password: employee.password });
    assert.equal(back.searchParams.get('state'), state);
    const code = back.searchParams.get('code');
    assert.ok(code, `no code in ${back}`);

    const done = await api.call('/auth/sso/callback', { body: { code, codeVerifier: verifier, redirectUri: REDIRECT, client: 'tenant-portal' } });
    assert.equal(done.status, 200, JSON.stringify(done.json));
    assert.equal(done.json.user.email, employee.email);
    assert.equal(done.json.user.tenantId, t.id);
    assert.equal(done.json.user.role, 'AUDITOR', 'default role of the provider');
    const me = await api.call('/auth/me', { token: done.json.tokens.accessToken });
    assert.equal(me.status, 200);

    const replay = await api.call('/auth/sso/callback', { body: { code, codeVerifier: verifier, redirectUri: REDIRECT, client: 'tenant-portal' } });
    assert.equal(replay.status, 401, 'a code works once');
  });

  test('a wrong PKCE verifier or a foreign redirect is refused', async () => {
    const bad = await api.call('/auth/sso/callback', { body: { code: 'x', codeVerifier: 'v'.repeat(43), redirectUri: 'https://evil.example/cb', client: 'tenant-portal' } });
    assert.equal(bad.status, 400);
    const disc = await api.call(`/auth/sso/discover?${new URLSearchParams({ email: `bob@unverified-${id}.example.com` })}`);
    assert.equal(disc.json.sso, false, 'unverified domains never route to SSO');
  });
});
