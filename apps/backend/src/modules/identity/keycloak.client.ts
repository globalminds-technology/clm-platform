import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as crypto from 'crypto';

/** Claims we read from a Keycloak ID token. */
export interface KeycloakIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  givenName: string;
  familyName: string;
  /** organization aliases (Keycloak 26 "organization" scope) */
  organizations: string[];
  /** IdP alias the user came through (session note mapper) */
  identityProvider: string | null;
  /** groups passed through from the customer IdP (user attribute idp_groups) */
  groups: string[];
}

export interface IdpDefinition {
  alias: string;
  displayName: string;
  protocol: 'OIDC' | 'SAML';
  /** OIDC: issuer + clientId + clientSecret. SAML: metadataUrl. */
  issuer?: string;
  clientId?: string;
  clientSecret?: string;
  metadataUrl?: string;
  domain: string;
  groupsClaim?: string | null;
}

const TIMEOUT = 15_000;

/**
 * Keycloak 26 (realm with Organizations enabled). The backend uses a confidential client with a
 * service account (realm-management: manage-realm, manage-users, manage-identity-providers, view-realm).
 *   KEYCLOAK_URL               http://localhost:8085      (backend -> Keycloak)
 *   KEYCLOAK_PUBLIC_URL        browser-facing base URL (default KEYCLOAK_URL)
 *   KEYCLOAK_REALM             clm
 *   KEYCLOAK_ADMIN_CLIENT_ID   clm-backend
 *   KEYCLOAK_ADMIN_CLIENT_SECRET
 */
@Injectable()
export class KeycloakClient {
  private readonly logger = new Logger(KeycloakClient.name);
  private adminToken: { token: string; exp: number } | null = null;
  private jwks: { keys: any[]; at: number } | null = null;

  get url() {
    return (process.env.KEYCLOAK_URL || 'http://localhost:8085').replace(/\/$/, '');
  }
  get publicUrl() {
    return (process.env.KEYCLOAK_PUBLIC_URL || this.url).replace(/\/$/, '');
  }
  get realm() {
    return process.env.KEYCLOAK_REALM || 'clm';
  }
  get issuer() {
    return process.env.KEYCLOAK_ISSUER || `${this.publicUrl}/realms/${this.realm}`;
  }
  get configured() {
    return !!(process.env.KEYCLOAK_ADMIN_CLIENT_ID && process.env.KEYCLOAK_ADMIN_CLIENT_SECRET);
  }
  clientIdFor(client?: string) {
    return client === 'saas-controller' ? process.env.KEYCLOAK_SAAS_CLIENT_ID || 'clm-saas-controller' : process.env.KEYCLOAK_PORTAL_CLIENT_ID || 'clm-tenant-portal';
  }
  /** Redirect URI customers register in their IdP (Keycloak broker endpoint). */
  brokerRedirectUri(alias: string) {
    return `${this.publicUrl}/realms/${this.realm}/broker/${alias}/endpoint`;
  }
  spMetadataUrl(alias: string) {
    return `${this.publicUrl}/realms/${this.realm}/broker/${alias}/endpoint/descriptor`;
  }
  spEntityId() {
    return `${this.publicUrl}/realms/${this.realm}`;
  }

  // ------------------------------------------------------------------ HTTP
  private async req<T = any>(method: string, path: string, body?: unknown, expect: number[] = [200, 201, 204]): Promise<{ status: number; body: T; headers: Headers }> {
    if (!this.configured) throw new ServiceUnavailableException('Keycloak is not configured (KEYCLOAK_ADMIN_CLIENT_ID / KEYCLOAK_ADMIN_CLIENT_SECRET)');
    const send = async () =>
      fetch(`${this.url}/admin/realms/${this.realm}${path}`, {
        method,
        headers: { Authorization: `Bearer ${await this.token()}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT),
      });
    let res = await send();
    if (res.status === 401 && !expect.includes(401)) {
      // Cached admin token no longer accepted (Keycloak restarted or keys rotated): get a new one once.
      this.adminToken = null;
      res = await send();
    }
    const text = await res.text();
    let parsed: any = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* text */
    }
    if (!expect.includes(res.status)) {
      const msg = typeof parsed === 'object' && parsed ? parsed.errorMessage || parsed.error_description || parsed.error || JSON.stringify(parsed) : text;
      throw new Error(`Keycloak ${method} ${path}: ${res.status} ${String(msg).slice(0, 300)}`);
    }
    return { status: res.status, body: parsed as T, headers: res.headers };
  }

  private async token(): Promise<string> {
    if (this.adminToken && this.adminToken.exp > Date.now() + 30_000) return this.adminToken.token;
    const res = await fetch(`${this.url}/realms/${this.realm}/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: process.env.KEYCLOAK_ADMIN_CLIENT_ID!, client_secret: process.env.KEYCLOAK_ADMIN_CLIENT_SECRET! }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok || !j.access_token) throw new ServiceUnavailableException(`Keycloak service-account login failed: ${j.error_description || j.error || res.status}`);
    this.adminToken = { token: j.access_token, exp: Date.now() + Number(j.expires_in || 60) * 1000 };
    return j.access_token;
  }

  // ------------------------------------------------------------------ organizations
  async ensureOrganization(alias: string, name: string, domains: string[]): Promise<string> {
    // Keycloak's search matches the organization name (and domains), not the alias: look up by both.
    let existing: any;
    for (const term of [name, alias]) {
      const found = await this.req<any[]>('GET', `/organizations?search=${encodeURIComponent(term)}&briefRepresentation=false&max=100`);
      existing = (found.body || []).find(o => o.alias === alias);
      if (existing) break;
    }
    // Keycloak requires at least one domain per organization; a placeholder keeps the org valid before SSO domains exist.
    const doms = (domains.length ? domains : [`${alias}.org.invalid`]).map(d => ({ name: d, verified: true }));
    if (existing) {
      await this.req('PUT', `/organizations/${existing.id}`, { ...existing, name, domains: doms });
      return existing.id;
    }
    const r = await this.req('POST', '/organizations', { name, alias, enabled: true, domains: doms });
    const id = (r.headers.get('location') || '').split('/').pop();
    if (!id) throw new Error('Keycloak did not return the organization id');
    return id;
  }

  async deleteOrganization(id: string) {
    await this.req('DELETE', `/organizations/${id}`, undefined, [204, 404]);
  }

  // ------------------------------------------------------------------ identity providers
  async upsertIdentityProvider(orgId: string, d: IdpDefinition) {
    let config: Record<string, string>;
    let providerId: string;
    if (d.protocol === 'OIDC') {
      const disc = await this.discover(d.issuer!);
      providerId = 'oidc';
      config = {
        issuer: disc.issuer,
        authorizationUrl: disc.authorization_endpoint,
        tokenUrl: disc.token_endpoint,
        userInfoUrl: disc.userinfo_endpoint || '',
        jwksUrl: disc.jwks_uri,
        logoutUrl: disc.end_session_endpoint || '',
        useJwksUrl: 'true',
        validateSignature: 'true',
        clientId: d.clientId!,
        clientSecret: d.clientSecret || '',
        clientAuthMethod: 'client_secret_post',
        defaultScope: 'openid email profile',
        pkceEnabled: 'true',
        pkceMethod: 'S256',
        syncMode: 'FORCE',
      };
    } else {
      providerId = 'saml';
      const imported = await this.req<Record<string, string>>('POST', '/identity-provider/import-config', { providerId: 'saml', fromUrl: d.metadataUrl });
      config = {
        ...imported.body,
        nameIDPolicyFormat: 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress',
        principalType: 'SUBJECT',
        postBindingResponse: 'true',
        postBindingAuthnRequest: 'true',
        wantAssertionsSigned: 'true',
        syncMode: 'FORCE',
        entityId: this.spEntityId(),
      };
    }
    // Home-IdP discovery: users of this domain are redirected to this IdP.
    config['kc.org.domain'] = d.domain;
    config['kc.org.broker.redirect.mode.email-matches'] = 'true';
    const rep = { alias: d.alias, displayName: d.displayName, providerId, enabled: true, trustEmail: true, storeToken: false, firstBrokerLoginFlowAlias: 'first broker login', config };
    const exists = await this.req('GET', `/identity-provider/instances/${d.alias}`, undefined, [200, 404]);
    if (exists.status === 404) await this.req('POST', '/identity-provider/instances', rep);
    else {
      // keep the stored secret when none was given
      if (d.protocol === 'OIDC' && !d.clientSecret) delete (rep.config as any).clientSecret;
      await this.req('PUT', `/identity-provider/instances/${d.alias}`, { ...(exists.body as any), ...rep, config: { ...((exists.body as any)?.config || {}), ...rep.config } });
    }
    await this.ensureGroupsMapper(d);
    await this.req('POST', `/organizations/${orgId}/identity-providers`, d.alias, [201, 204, 409]);
  }

  private async ensureGroupsMapper(d: IdpDefinition) {
    const name = 'certflow-groups';
    const list = await this.req<any[]>('GET', `/identity-provider/instances/${d.alias}/mappers`);
    for (const m of list.body || []) if (m.name === name) await this.req('DELETE', `/identity-provider/instances/${d.alias}/mappers/${m.id}`, undefined, [204, 404]);
    if (!d.groupsClaim) return;
    await this.req('POST', `/identity-provider/instances/${d.alias}/mappers`, {
      name,
      identityProviderAlias: d.alias,
      identityProviderMapper: d.protocol === 'OIDC' ? 'oidc-user-attribute-idp-mapper' : 'saml-user-attribute-idp-mapper',
      config: d.protocol === 'OIDC'
        ? { claim: d.groupsClaim, 'user.attribute': 'idp_groups', syncMode: 'FORCE' }
        : { 'attribute.name': d.groupsClaim, 'user.attribute': 'idp_groups', syncMode: 'FORCE' },
    });
  }

  async deleteIdentityProvider(orgId: string | null, alias: string) {
    if (orgId) await this.req('DELETE', `/organizations/${orgId}/identity-providers/${alias}`, undefined, [204, 404]);
    await this.req('DELETE', `/identity-provider/instances/${alias}`, undefined, [204, 404]);
  }

  async discover(issuer: string): Promise<any> {
    const u = `${issuer.replace(/\/$/, '').replace(/\/\.well-known\/openid-configuration$/, '')}/.well-known/openid-configuration`;
    const res = await fetch(u, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!res.ok) throw new Error(`OpenID discovery failed for ${u}: HTTP ${res.status}`);
    const j: any = await res.json();
    if (!j.authorization_endpoint || !j.token_endpoint || !j.jwks_uri) throw new Error('Discovery document is missing endpoints');
    return j;
  }

  // ------------------------------------------------------------------ login (authorization code + PKCE)
  authorizationUrl(p: { client?: string; redirectUri: string; codeChallenge: string; state: string; idpAlias?: string; loginHint?: string }) {
    const q = new URLSearchParams({
      client_id: this.clientIdFor(p.client),
      redirect_uri: p.redirectUri,
      response_type: 'code',
      scope: 'openid email profile organization',
      code_challenge: p.codeChallenge,
      code_challenge_method: 'S256',
      state: p.state,
      ...(p.idpAlias ? { kc_idp_hint: p.idpAlias } : {}),
      ...(p.loginHint ? { login_hint: p.loginHint } : {}),
    });
    return `${this.publicUrl}/realms/${this.realm}/protocol/openid-connect/auth?${q}`;
  }

  /** Exchanges the code at Keycloak and verifies the ID token (RS256 via JWKS, issuer, audience, expiry). */
  async exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string; client?: string }): Promise<KeycloakIdentity> {
    const clientId = this.clientIdFor(p.client);
    const res = await fetch(`${this.url}/realms/${this.realm}/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code: p.code, redirect_uri: p.redirectUri, code_verifier: p.codeVerifier }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok || !j.id_token) throw new Error(`Sign-in could not be completed: ${j.error_description || j.error || `HTTP ${res.status}`}`);
    const claims = await this.verifyIdToken(j.id_token, clientId);
    const orgClaim = claims.organization;
    const organizations = Array.isArray(orgClaim) ? orgClaim.map(String) : orgClaim && typeof orgClaim === 'object' ? Object.keys(orgClaim) : orgClaim ? [String(orgClaim)] : [];
    const groups = Array.isArray(claims.idp_groups) ? claims.idp_groups.map(String) : claims.idp_groups ? [String(claims.idp_groups)] : [];
    return {
      sub: String(claims.sub),
      email: String(claims.email || '').toLowerCase(),
      emailVerified: claims.email_verified !== false,
      givenName: String(claims.given_name || ''),
      familyName: String(claims.family_name || ''),
      organizations,
      identityProvider: claims.identity_provider ? String(claims.identity_provider) : null,
      groups,
    };
  }

  private async verifyIdToken(token: string, audience: string): Promise<any> {
    const [h, p, s] = token.split('.');
    if (!h || !p || !s) throw new Error('Malformed ID token');
    const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
    if (header.alg !== 'RS256') throw new Error(`Unexpected ID token algorithm ${header.alg}`);
    const jwk = await this.signingKey(header.kid);
    const ok = crypto.verify('sha256', Buffer.from(`${h}.${p}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'));
    if (!ok) throw new Error('ID token signature is invalid');
    const c = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (c.iss !== this.issuer) throw new Error(`ID token issuer ${c.iss} is not ${this.issuer}`);
    const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (!aud.includes(audience)) throw new Error('ID token audience mismatch');
    if (typeof c.exp !== 'number' || c.exp < now - 30) throw new Error('ID token expired');
    if (c.nbf && c.nbf > now + 30) throw new Error('ID token not yet valid');
    return c;
  }

  private async signingKey(kid: string): Promise<any> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!this.jwks || attempt === 1 || Date.now() - this.jwks.at > 3600_000) {
        const res = await fetch(`${this.url}/realms/${this.realm}/protocol/openid-connect/certs`, { signal: AbortSignal.timeout(TIMEOUT) });
        if (!res.ok) throw new Error(`Keycloak JWKS unavailable: HTTP ${res.status}`);
        this.jwks = { keys: ((await res.json()) as any).keys || [], at: Date.now() };
      }
      const k = this.jwks.keys.find(x => x.kid === kid && (x.use === 'sig' || !x.use));
      if (k) return k;
    }
    throw new Error('Unknown ID token signing key');
  }

  private statusCache: { at: number; state: 'UP' | 'DOWN' } | null = null;

  /**
   * SSO state for the readiness probe: DISABLED when no client is configured,
   * otherwise whether the service account can sign in (cached for 30s so the
   * probe does not hit Keycloak on every call).
   */
  async status(): Promise<'UP' | 'DOWN' | 'DISABLED'> {
    if (!this.configured) return 'DISABLED';
    if (this.statusCache && Date.now() - this.statusCache.at < 30_000) return this.statusCache.state;
    let state: 'UP' | 'DOWN' = 'DOWN';
    try {
      await Promise.race([this.token(), new Promise((_, reject) => setTimeout(() => reject(new Error('Keycloak check timed out')), 2_000))]);
      state = 'UP';
    } catch (e: any) {
      this.logger.warn(`Keycloak unavailable: ${e.message}`);
    }
    this.statusCache = { at: Date.now(), state };
    return state;
  }

  async ping(): Promise<boolean> {
    try {
      await this.token();
      return true;
    } catch (e: any) {
      this.logger.warn(e.message);
      return false;
    }
  }
}
