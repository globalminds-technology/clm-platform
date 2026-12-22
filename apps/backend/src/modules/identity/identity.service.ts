import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import * as crypto from 'crypto';
import {
  ASSIGNABLE_TENANT_ROLES,
  AuditActorType,
  AuditAction,
  Role,
  isOwnerRole,
  type CreateIdentityProviderRequest,
  type IdentityProviderKind,
  type SsoDiscoveryResponse,
  type SsoGroupMapping,
  type TenantIdentityProvider,
} from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { CryptoService } from '../../shared/crypto/crypto.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { KeycloakClient, type KeycloakIdentity } from './keycloak.client';

type Actor = { id?: string; email?: string };

const KINDS: Record<IdentityProviderKind, { protocol: 'OIDC' | 'SAML'; groupsClaim: string | null }> = {
  ENTRA_ID: { protocol: 'OIDC', groupsClaim: 'groups' },
  GOOGLE: { protocol: 'OIDC', groupsClaim: null },
  OKTA: { protocol: 'OIDC', groupsClaim: 'groups' },
  OIDC: { protocol: 'OIDC', groupsClaim: 'groups' },
  AWS_IAM_IDENTITY_CENTER: { protocol: 'SAML', groupsClaim: 'memberOf' },
  AD_FS: { protocol: 'SAML', groupsClaim: 'http://schemas.xmlsoap.org/claims/Group' },
  SAML: { protocol: 'SAML', groupsClaim: 'groups' },
};

/** Higher index = more privilege; used when several group mappings match. */
const ROLE_RANK: Role[] = [Role.AUDITOR, Role.APPROVER, Role.CERT_CREATOR, Role.CERT_MANAGER, Role.TENANT_ADMIN];
const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * Customer SSO through Keycloak 26: one organization per tenant, the tenant's IdPs (Entra ID,
 * Google, Okta, AWS IAM Identity Center, AD FS, generic OIDC/SAML) linked to it, and home-IdP
 * discovery by verified email domain. First login creates the user (JIT); IdP groups map to roles.
 */
@Injectable()
export class IdentityService {
  private readonly logger = new Logger(IdentityService.name);

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly cryptoService: CryptoService,
    private readonly auditLogs: AuditLogsService,
    private readonly keycloak: KeycloakClient,
  ) {}

  status() {
    return { keycloakConfigured: this.keycloak.configured, realm: this.keycloak.realm, issuer: this.keycloak.issuer };
  }

  // ------------------------------------------------------------------ identity providers
  async listProviders(tenantId: string): Promise<TenantIdentityProvider[]> {
    const rows = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT * FROM tenant_identity_providers ORDER BY created_at`)).rows);
    return rows.map(r => this.mapProvider(r));
  }

  private mapProvider(r: any): TenantIdentityProvider {
    return {
      id: r.id, alias: r.alias, kind: r.kind, protocol: r.protocol, displayName: r.display_name, domains: r.domains || [], config: r.config || {},
      hasSecret: !!r.encrypted_secret, groupsClaim: r.groups_claim, defaultRole: r.default_role, status: r.status, lastError: r.last_error,
      lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null, redirectUri: this.keycloak.brokerRedirectUri(r.alias),
      ...(r.protocol === 'SAML' ? { spEntityId: this.keycloak.spEntityId(), spMetadataUrl: this.keycloak.spMetadataUrl(r.alias) } : {}),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async createProvider(tenantId: string, dto: CreateIdentityProviderRequest, actor: Actor): Promise<TenantIdentityProvider> {
    const kind = KINDS[dto.kind];
    if (!kind) throw new BadRequestException(`Unsupported identity provider ${dto.kind}`);
    const domains = this.cleanDomains(dto.domains);
    const config = this.cleanConfig(dto.kind, dto.config || {});
    if (kind.protocol === 'OIDC' && !config.clientId) throw new BadRequestException('Client ID is required');
    if (kind.protocol === 'OIDC' && !dto.clientSecret) throw new BadRequestException('Client secret is required');
    if (kind.protocol === 'SAML' && !config.metadataUrl) throw new BadRequestException('SAML metadata URL is required');
    const defaultRole = this.cleanRole(dto.defaultRole || Role.AUDITOR);
    const slug = await this.tenantSlug(tenantId);
    const alias = `${slug}-${dto.kind.toLowerCase().replace(/_/g, '-')}-${crypto.randomBytes(3).toString('hex')}`.slice(0, 120);
    const enc = dto.clientSecret ? JSON.stringify(this.cryptoService.encryptAes256Gcm(dto.clientSecret)) : null;
    const row = await this.tenantContext.withTenantContext(tenantId, async c =>
      (
        await c.query(
          `INSERT INTO tenant_identity_providers (tenant_id, alias, kind, protocol, display_name, domains, config, encrypted_secret, groups_claim, default_role, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
          [tenantId, alias, dto.kind, kind.protocol, dto.displayName.trim().slice(0, 128), domains, JSON.stringify(config), enc,
           dto.groupsClaim === undefined ? kind.groupsClaim : dto.groupsClaim || null, defaultRole, actor.email || actor.id || null],
        )
      ).rows[0],
    );
    await this.audit(tenantId, actor, AuditAction.IDENTITY_PROVIDER_CREATED, row.id, { kind: dto.kind, alias, domains });
    await this.sync(tenantId, row.id).catch(() => undefined);
    return this.getProvider(tenantId, row.id);
  }

  async updateProvider(tenantId: string, id: string, dto: Partial<CreateIdentityProviderRequest> & { enabled?: boolean }, actor: Actor) {
    const cur = await this.loadProvider(tenantId, id);
    const fields: Record<string, unknown> = {};
    if (dto.displayName) fields.display_name = dto.displayName.trim().slice(0, 128);
    if (dto.domains) fields.domains = this.cleanDomains(dto.domains);
    if (dto.config) fields.config = JSON.stringify({ ...cur.config, ...this.cleanConfig(cur.kind, dto.config) });
    if (dto.clientSecret) fields.encrypted_secret = JSON.stringify(this.cryptoService.encryptAes256Gcm(dto.clientSecret));
    if (dto.groupsClaim !== undefined) fields.groups_claim = dto.groupsClaim || null;
    if (dto.defaultRole) fields.default_role = this.cleanRole(dto.defaultRole);
    if (dto.enabled === false) fields.status = 'DISABLED';
    if (dto.enabled === true && cur.status === 'DISABLED') fields.status = 'PENDING';
    const keys = Object.keys(fields);
    if (keys.length) {
      await this.tenantContext.withTenantContext(tenantId, c =>
        c.query(`UPDATE tenant_identity_providers SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1`, [id, ...keys.map(k => fields[k])]),
      );
    }
    await this.audit(tenantId, actor, AuditAction.IDENTITY_PROVIDER_UPDATED, id, { changed: keys.filter(k => k !== 'encrypted_secret') });
    await this.sync(tenantId, id).catch(() => undefined);
    return this.getProvider(tenantId, id);
  }

  async deleteProvider(tenantId: string, id: string, actor: Actor) {
    const p = await this.loadProvider(tenantId, id);
    const orgId = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT keycloak_org_id FROM tenants WHERE id = $1`, [tenantId])).rows[0]?.keycloak_org_id);
    if (this.keycloak.configured) await this.keycloak.deleteIdentityProvider(orgId ?? null, p.alias).catch(e => this.logger.warn(`Keycloak IdP delete ${p.alias}: ${e.message}`));
    await this.tenantContext.withTenantContext(tenantId, c => c.query(`DELETE FROM tenant_identity_providers WHERE id = $1`, [id]));
    await this.audit(tenantId, actor, AuditAction.IDENTITY_PROVIDER_DELETED, id, { alias: p.alias });
    await this.syncOrganization(tenantId).catch(() => undefined);
    return { success: true };
  }

  async getProvider(tenantId: string, id: string) {
    return this.mapProvider(await this.loadProvider(tenantId, id));
  }

  private async loadProvider(tenantId: string, id: string) {
    const r = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT * FROM tenant_identity_providers WHERE id = $1`, [id])).rows[0]);
    if (!r) throw new NotFoundException('Identity provider not found');
    return r;
  }

  /**
   * Pushes the IdP to Keycloak and links it to the tenant's organization. Only VERIFIED domains are
   * routed, so a tenant can never capture another company's users.
   */
  async sync(tenantId: string, id: string) {
    const p = await this.loadProvider(tenantId, id);
    if (p.status === 'DISABLED') return this.getProvider(tenantId, id);
    const verified = await this.verifiedDomains(tenantId);
    const routed = (p.domains as string[]).filter(d => verified.includes(d));
    const unverified = (p.domains as string[]).filter(d => !verified.includes(d));
    const set = (status: string, err: string | null) =>
      this.tenantContext.withTenantContext(tenantId, c => c.query(`UPDATE tenant_identity_providers SET status = $2, last_error = $3, updated_at = NOW() WHERE id = $1`, [id, status, err]));
    if (!routed.length) {
      await set('PENDING', `Verify ${unverified.join(', ') || 'a domain'} in Domains first (DNS TXT), then sync again`);
      return this.getProvider(tenantId, id);
    }
    try {
      const orgId = await this.syncOrganization(tenantId);
      const secret = p.encrypted_secret ? (() => {
        const e = JSON.parse(p.encrypted_secret);
        return this.cryptoService.decryptAes256Gcm(e.ciphertext, e.iv, e.tag);
      })() : undefined;
      await this.keycloak.upsertIdentityProvider(orgId, {
        alias: p.alias, displayName: p.display_name, protocol: p.protocol, issuer: this.issuerOf(p.kind, p.config), clientId: p.config.clientId,
        clientSecret: secret, metadataUrl: p.config.metadataUrl, domain: routed[0]!, groupsClaim: p.groups_claim,
      });
      await set('ACTIVE', unverified.length ? `Not routed until verified: ${unverified.join(', ')}` : null);
    } catch (e: any) {
      await set('ERROR', e.message);
    }
    return this.getProvider(tenantId, id);
  }

  /** One Keycloak organization per tenant (alias = tenant slug, domains = verified IdP domains). */
  async syncOrganization(tenantId: string): Promise<string> {
    const t = await this.tenantContext.withSystemContext(async c => (await c.query(`SELECT id, name, slug, keycloak_org_id FROM tenants WHERE id = $1`, [tenantId])).rows[0]);
    if (!t) throw new NotFoundException('Tenant not found');
    const verified = await this.verifiedDomains(tenantId);
    const idpDomains = await this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT DISTINCT unnest(domains) AS d FROM tenant_identity_providers WHERE status <> 'DISABLED'`)).rows.map(r => r.d as string),
    );
    const orgId = await this.keycloak.ensureOrganization(t.slug, t.name, idpDomains.filter(d => verified.includes(d)));
    if (orgId !== t.keycloak_org_id) {
      await this.tenantContext.withSystemContext(c => c.query(`UPDATE tenants SET keycloak_org_id = $2, keycloak_org_alias = $3 WHERE id = $1`, [tenantId, orgId, t.slug]));
    }
    return orgId;
  }

  private issuerOf(kind: IdentityProviderKind, cfg: Record<string, string>) {
    if (kind === 'ENTRA_ID') return `https://login.microsoftonline.com/${cfg.tenantId}/v2.0`;
    if (kind === 'GOOGLE') return 'https://accounts.google.com';
    return cfg.issuer;
  }

  private cleanConfig(kind: IdentityProviderKind, cfg: Record<string, string>) {
    const out: Record<string, string> = {};
    const keep = KINDS[kind].protocol === 'OIDC' ? ['clientId', 'issuer', 'tenantId'] : ['metadataUrl'];
    for (const k of keep) if (cfg[k]) out[k] = String(cfg[k]).trim();
    if (kind === 'ENTRA_ID' && out.tenantId && !/^[0-9a-f-]{36}$|^[a-z0-9.-]+\.[a-z]{2,}$/i.test(out.tenantId)) throw new BadRequestException('Entra tenant ID must be a GUID or a verified domain');
    if ((kind === 'OKTA' || kind === 'OIDC') && !/^https:\/\//.test(out.issuer || '')) throw new BadRequestException('Issuer URL (https://...) is required');
    if (kind === 'ENTRA_ID' && !out.tenantId) throw new BadRequestException('Entra tenant ID is required');
    if (out.metadataUrl && !/^https:\/\//.test(out.metadataUrl)) throw new BadRequestException('Metadata URL must be https://');
    return out;
  }

  private cleanDomains(domains: string[] | undefined) {
    const d = [...new Set((domains || []).map(x => String(x).trim().toLowerCase().replace(/^@/, '')).filter(Boolean))];
    if (!d.length) throw new BadRequestException('At least one email domain is required (e.g. example.com)');
    for (const x of d) if (!DOMAIN_RE.test(x)) throw new BadRequestException(`${x} is not a valid domain`);
    return d;
  }

  private cleanRole(role: string): Role {
    if (isOwnerRole(role) || !(ASSIGNABLE_TENANT_ROLES as readonly string[]).includes(role)) {
      throw new BadRequestException(`Role must be one of ${ASSIGNABLE_TENANT_ROLES.join(', ')}`);
    }
    return role as Role;
  }

  private async tenantSlug(tenantId: string) {
    const r = await this.tenantContext.withSystemContext(async c => (await c.query(`SELECT slug FROM tenants WHERE id = $1`, [tenantId])).rows[0]);
    return String(r?.slug || 'tenant').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 60);
  }

  private async verifiedDomains(tenantId: string): Promise<string[]> {
    return this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT lower(domain) AS d FROM verified_domains WHERE status = 'VERIFIED'`)).rows.map(r => r.d as string),
    );
  }

  // ------------------------------------------------------------------ group mappings
  async listMappings(tenantId: string): Promise<SsoGroupMapping[]> {
    return this.tenantContext.withTenantContext(tenantId, async c =>
      (
        await c.query(`SELECT m.*, p.name AS product_name FROM sso_group_mappings m LEFT JOIN products p ON p.id = m.product_id ORDER BY m.idp_group, m.role`)
      ).rows.map(m => ({ id: m.id, idpGroup: m.idp_group, role: m.role, productId: m.product_id, productName: m.product_name, productRole: m.product_role })),
    );
  }

  async addMapping(tenantId: string, dto: { idpGroup: string; role: string; productId?: string; productRole?: string }, actor: Actor) {
    const role = this.cleanRole(dto.role);
    if (!dto.idpGroup?.trim()) throw new BadRequestException('IdP group is required');
    if (dto.productId && !dto.productRole) throw new BadRequestException('Choose the role in the product');
    const row = await this.tenantContext.withTenantContext(tenantId, async c => {
      if (dto.productId && !(await c.query(`SELECT 1 FROM products WHERE id = $1`, [dto.productId])).rows[0]) throw new NotFoundException('Product not found');
      return (
        await c.query(
          `INSERT INTO sso_group_mappings (tenant_id, idp_group, role, product_id, product_role)
           SELECT $1::uuid, $2::varchar, $3::varchar, $4::uuid, $5::varchar
            WHERE NOT EXISTS (SELECT 1 FROM sso_group_mappings WHERE idp_group = $2::varchar AND role = $3::varchar AND product_id IS NOT DISTINCT FROM $4::uuid)
           RETURNING id`,
          [tenantId, dto.idpGroup.trim().slice(0, 512), role, dto.productId || null, dto.productId ? dto.productRole : null],
        )
      ).rows[0];
    });
    if (row) await this.audit(tenantId, actor, AuditAction.SSO_GROUP_MAPPING_CHANGED, row.id, { added: dto });
    return this.listMappings(tenantId);
  }

  async removeMapping(tenantId: string, id: string, actor: Actor) {
    await this.tenantContext.withTenantContext(tenantId, c => c.query(`DELETE FROM sso_group_mappings WHERE id = $1`, [id]));
    await this.audit(tenantId, actor, AuditAction.SSO_GROUP_MAPPING_CHANGED, id, { removed: true });
    return this.listMappings(tenantId);
  }

  async setPasswordLogin(tenantId: string, enabled: boolean, actor: Actor) {
    if (!enabled) {
      const active = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT 1 FROM tenant_identity_providers WHERE status = 'ACTIVE' LIMIT 1`)).rows[0]);
      if (!active) throw new BadRequestException('Turn password sign-in off only after an identity provider is active');
    }
    await this.tenantContext.withSystemContext(c => c.query(`UPDATE tenants SET password_login_enabled = $2 WHERE id = $1`, [tenantId, enabled]));
    await this.audit(tenantId, actor, AuditAction.TENANT_SETTINGS_CHANGED, tenantId, { passwordLoginEnabled: enabled });
    return { passwordLoginEnabled: enabled };
  }

  // ------------------------------------------------------------------ login
  /** Home-IdP discovery by email domain (verified domains of ACTIVE IdPs only). */
  async discover(q: { email: string; client?: string; redirectUri?: string; codeChallenge?: string; state?: string }): Promise<SsoDiscoveryResponse> {
    const email = String(q.email || '').trim().toLowerCase();
    const domain = email.split('@')[1] || '';
    if (!domain) return { sso: false, passwordAllowed: true };
    const hit = await this.tenantContext.withSystemContext(async c =>
      (
        await c.query(
          `SELECT p.alias, p.display_name, t.password_login_enabled FROM tenant_identity_providers p
             JOIN tenants t ON t.id = p.tenant_id
             JOIN verified_domains v ON v.tenant_id = p.tenant_id AND lower(v.domain) = $1 AND v.status = 'VERIFIED'
            WHERE p.status = 'ACTIVE' AND $1 = ANY(p.domains) ORDER BY p.created_at LIMIT 1`,
          [domain],
        )
      ).rows[0],
    );
    if (!hit) return { sso: false, passwordAllowed: true };
    const out: SsoDiscoveryResponse = { sso: true, passwordAllowed: hit.password_login_enabled !== false, idpAlias: hit.alias, idpName: hit.display_name };
    if (q.redirectUri && q.codeChallenge && q.state) {
      if (!this.allowedRedirect(q.redirectUri)) throw new BadRequestException('redirectUri is not an allowed portal URL');
      out.authorizationUrl = this.keycloak.authorizationUrl({ client: q.client, redirectUri: q.redirectUri, codeChallenge: q.codeChallenge, state: q.state, idpAlias: hit.alias, loginHint: email });
    }
    return out;
  }

  private allowedRedirect(uri: string) {
    const allowed = [process.env.PORTAL_URL, process.env.ADMIN_URL, ...(process.env.CORS_ORIGINS || '').split(',')]
      .map(s => (s || '').trim().replace(/\/$/, ''))
      .filter(Boolean);
    try {
      const u = new URL(uri);
      return allowed.some(a => {
        try {
          return new URL(a).origin === u.origin;
        } catch {
          return false;
        }
      });
    } catch {
      return false;
    }
  }

  /** Completes an SSO login: verifies tenant + domain, provisions/links the user, applies group mappings. */
  async completeLogin(p: { code: string; codeVerifier: string; redirectUri: string; client?: string }) {
    if (!this.allowedRedirect(p.redirectUri)) throw new BadRequestException('redirectUri is not an allowed portal URL');
    let id: KeycloakIdentity;
    try {
      id = await this.keycloak.exchangeCode(p);
    } catch (e: any) {
      throw new UnauthorizedException(e.message);
    }
    if (!id.email || !id.emailVerified) throw new UnauthorizedException('Your identity provider did not return a verified email address');
    if (!id.identityProvider) throw new UnauthorizedException('Sign in through your company identity provider');
    const domain = id.email.split('@')[1]!;
    const idp = await this.tenantContext.withSystemContext(async c =>
      (
        await c.query(
          `SELECT p.*, t.status AS tenant_status, t.keycloak_org_alias FROM tenant_identity_providers p JOIN tenants t ON t.id = p.tenant_id
            WHERE p.alias = $1 AND p.status = 'ACTIVE'`,
          [id.identityProvider],
        )
      ).rows[0],
    );
    if (!idp) throw new UnauthorizedException('This identity provider is not enabled');
    const tenantId: string = idp.tenant_id;
    if (idp.tenant_status === 'SUSPENDED') throw new ForbiddenException('Your organization workspace is suspended. Contact support.');
    if (id.organizations.length && idp.keycloak_org_alias && !id.organizations.includes(idp.keycloak_org_alias)) {
      throw new UnauthorizedException('Your account belongs to a different organization');
    }
    const verified = await this.verifiedDomains(tenantId);
    if (!(idp.domains as string[]).includes(domain) || !verified.includes(domain)) {
      throw new UnauthorizedException(`${domain} is not a verified domain of this organization`);
    }

    const mappings = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT * FROM sso_group_mappings`)).rows);
    const groups = new Set(id.groups.map(g => g.toLowerCase()));
    const matched = mappings.filter(m => groups.has(String(m.idp_group).toLowerCase()));
    const mappedRole = matched.reduce<Role | null>((best, m) => {
      const r = m.role as Role;
      return best === null || ROLE_RANK.indexOf(r) > ROLE_RANK.indexOf(best) ? r : best;
    }, null);
    const role = (mappedRole || idp.default_role) as Role;
    if (isOwnerRole(role)) throw new ForbiddenException('Owner roles cannot be granted through SSO');

    const user = await this.tenantContext.withTenantContext(tenantId, async c => {
      let u = (await c.query(`SELECT * FROM users WHERE external_id = $1`, [id.sub])).rows[0] || (await c.query(`SELECT * FROM users WHERE lower(email) = $1`, [id.email])).rows[0];
      if (u && isOwnerRole(u.role)) throw new ForbiddenException('Platform owner accounts cannot sign in through customer SSO');
      if (u && u.status !== 'ACTIVE') throw new ForbiddenException('Your account is not active in this organization');
      if (!u) {
        u = (
          await c.query(
            `INSERT INTO users (tenant_id, email, password_hash, first_name, last_name, role, status, auth_source, external_id, identity_provider, last_login_at)
             VALUES ($1, $2, NULL, $3, $4, $5, 'ACTIVE', 'SSO', $6, $7, NOW()) RETURNING *`,
            [tenantId, id.email, id.givenName || id.email.split('@')[0], id.familyName || '', role, id.sub, idp.alias],
          )
        ).rows[0];
      } else {
        u = (
          await c.query(
            `UPDATE users SET auth_source = 'SSO', external_id = $2, identity_provider = $3, last_login_at = NOW(),
                    first_name = COALESCE(NULLIF($4, ''), first_name), last_name = COALESCE(NULLIF($5, ''), last_name),
                    role = CASE WHEN role_overridden OR $7 THEN role ELSE $6 END, updated_at = NOW()
              WHERE id = $1 RETURNING *`,
            [u.id, id.sub, idp.alias, id.givenName, id.familyName, role, u.role === Role.TENANT_ADMIN && !mappedRole],
          )
        ).rows[0];
      }
      // Product memberships from groups (source SSO); manual memberships are left alone.
      await c.query(`DELETE FROM product_members WHERE user_id = $1 AND source = 'SSO'`, [u.id]);
      for (const m of matched.filter(x => x.product_id && x.product_role)) {
        await c.query(
          `INSERT INTO product_members (tenant_id, product_id, user_id, role, source) VALUES ($1, $2, $3, $4, 'SSO') ON CONFLICT (product_id, user_id) DO NOTHING`,
          [tenantId, m.product_id, u.id, m.product_role],
        );
      }
      await c.query(`UPDATE tenant_identity_providers SET last_login_at = NOW() WHERE id = $1`, [idp.id]);
      return u;
    });
    await this.auditLogs.log(tenantId, {
      actorType: AuditActorType.USER, actorId: user.id, actorEmail: user.email, action: AuditAction.SSO_LOGIN, resourceType: 'USER', resourceId: user.id,
      metadata: { identityProvider: idp.alias, role: user.role, groups: matched.map(m => m.idp_group) },
    });
    return { id: user.id, email: user.email, tenantId, role: user.role as Role };
  }

  private audit(tenantId: string, actor: Actor, action: AuditAction, id: string, metadata: Record<string, unknown>) {
    return this.auditLogs.log(tenantId, { actorType: AuditActorType.USER, actorId: actor.id || 'user', actorEmail: actor.email, action, resourceType: 'IDENTITY', resourceId: id, metadata });
  }
}
