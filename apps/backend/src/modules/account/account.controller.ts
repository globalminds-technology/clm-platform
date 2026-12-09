import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Permission, type PlatformProductCode, type AccountOverview } from '@clm/shared-types';
import { CreateIdentityProviderDto, EnabledDto, GroupMappingDto, SsoCallbackDto, SubstationProductsDto, UpdateIdentityProviderDto } from './account.dto';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { RequirePermission } from '../../shared/auth/permissions.decorator';
import { Public } from '../../shared/auth/public.decorator';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { AuthService } from '../../shared/auth/auth.service';
import { IdentityService } from '../identity/identity.service';
import { PlatformProductsService } from './platform-products.service';

/** Tenant account console: products, identity (SSO), overview. Used by the SaaS Controller's tenant area. */
@ApiTags('Account')
@ApiBearerAuth()
@Controller('account')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AccountController {
  constructor(
    private readonly products: PlatformProductsService,
    private readonly identity: IdentityService,
    private readonly tenantContext: TenantContextService,
  ) {}

  @Get('overview')
  @RequirePermission(Permission.BILLING_READ, Permission.ACCOUNT_MANAGE)
  async overview(@CurrentTenant() t: string): Promise<AccountOverview> {
    const [tenant, counts] = await Promise.all([
      this.tenantContext.withSystemContext(async c => (await c.query(`SELECT * FROM tenants WHERE id = $1`, [t])).rows[0]),
      this.tenantContext.withTenantContext(t, async c =>
        (
          await c.query(`SELECT (SELECT count(*) FROM users)::int AS users, (SELECT count(*) FROM users WHERE auth_source = 'SSO')::int AS sso_users,
                                (SELECT count(*) FROM gateways)::int AS substations, (SELECT count(*) FROM certificates)::int AS certificates,
                                (SELECT count(*) FROM tenant_identity_providers)::int AS idps`)
        ).rows[0],
      ),
    ]);
    return {
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, status: tenant.status, tier: tenant.subscription_tier || tenant.tier || 'FREE', createdAt: new Date(tenant.created_at).toISOString() },
      products: await this.products.forTenant(t),
      counts: { users: counts.users, ssoUsers: counts.sso_users, substations: counts.substations, certificates: counts.certificates, identityProviders: counts.idps },
      passwordLoginEnabled: tenant.password_login_enabled !== false,
      keycloakOrganization: tenant.keycloak_org_alias,
    };
  }

  // ------------------------------------------------------------ products
  @Get('products')
  products_(@CurrentTenant() t: string) {
    return this.products.forTenant(t);
  }

  @Put('products/:code')
  @RequirePermission(Permission.ACCOUNT_MANAGE)
  setProduct(@CurrentTenant() t: string, @Param('code') code: PlatformProductCode, @Body() b: EnabledDto, @CurrentUser() u: any) {
    return this.products.setTenantProduct(t, code, !!b.enabled, u);
  }

  @Get('substations')
  @RequirePermission(Permission.GATEWAY_READ, Permission.ACCOUNT_MANAGE)
  substations(@CurrentTenant() t: string) {
    return this.products.substations(t);
  }

  @Put('substations/:gatewayId/products')
  @RequirePermission(Permission.ACCOUNT_MANAGE)
  setSubstation(@CurrentTenant() t: string, @Param('gatewayId', ParseUUIDPipe) g: string, @Body() b: SubstationProductsDto, @CurrentUser() u: any) {
    return this.products.setSubstationProducts(t, g, b.products || [], u);
  }

  // ------------------------------------------------------------ identity
  @Get('identity')
  @RequirePermission(Permission.SSO_MANAGE)
  async identityState(@CurrentTenant() t: string) {
    const [providers, mappings, tenant] = await Promise.all([
      this.identity.listProviders(t),
      this.identity.listMappings(t),
      this.tenantContext.withSystemContext(async c => (await c.query(`SELECT password_login_enabled, keycloak_org_alias FROM tenants WHERE id = $1`, [t])).rows[0]),
    ]);
    return { ...this.identity.status(), providers, mappings, passwordLoginEnabled: tenant?.password_login_enabled !== false, organization: tenant?.keycloak_org_alias ?? null };
  }

  @Post('identity/providers')
  @RequirePermission(Permission.SSO_MANAGE)
  createIdp(@CurrentTenant() t: string, @Body() b: CreateIdentityProviderDto, @CurrentUser() u: any) {
    return this.identity.createProvider(t, b, u);
  }

  @Patch('identity/providers/:id')
  @RequirePermission(Permission.SSO_MANAGE)
  updateIdp(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @Body() b: UpdateIdentityProviderDto, @CurrentUser() u: any) {
    return this.identity.updateProvider(t, id, b, u);
  }

  @Post('identity/providers/:id/sync')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(Permission.SSO_MANAGE)
  syncIdp(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.identity.sync(t, id);
  }

  @Delete('identity/providers/:id')
  @RequirePermission(Permission.SSO_MANAGE)
  deleteIdp(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: any) {
    return this.identity.deleteProvider(t, id, u);
  }

  @Post('identity/mappings')
  @RequirePermission(Permission.SSO_MANAGE)
  addMapping(@CurrentTenant() t: string, @Body() b: GroupMappingDto, @CurrentUser() u: any) {
    return this.identity.addMapping(t, b, u);
  }

  @Delete('identity/mappings/:id')
  @RequirePermission(Permission.SSO_MANAGE)
  removeMapping(@CurrentTenant() t: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: any) {
    return this.identity.removeMapping(t, id, u);
  }

  @Put('identity/password-login')
  @RequirePermission(Permission.SSO_MANAGE)
  passwordLogin(@CurrentTenant() t: string, @Body() b: EnabledDto, @CurrentUser() u: any) {
    return this.identity.setPasswordLogin(t, !!b.enabled, u);
  }
}

/** Owner area: products per tenant. */
@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin/tenants/:tenantId/products')
@UseGuards(JwtAuthGuard, RolesGuard)
export class OwnerProductsController {
  constructor(private readonly products: PlatformProductsService) {}

  @Get()
  @RequirePermission(Permission.TENANT_MANAGE)
  list(@Param('tenantId', ParseUUIDPipe) t: string) {
    return this.products.forTenant(t);
  }

  @Put(':code')
  @RequirePermission(Permission.TENANT_MANAGE)
  set(@Param('tenantId', ParseUUIDPipe) t: string, @Param('code') code: PlatformProductCode, @Body() b: EnabledDto, @CurrentUser() u: any) {
    return this.products.setTenantProduct(t, code, !!b.enabled, u);
  }
}

/** SSO login: home-IdP discovery and the code exchange. Issues the normal CertFlow session. */
@ApiTags('Auth')
@Controller('auth/sso')
export class SsoLoginController {
  constructor(private readonly identity: IdentityService, private readonly auth: AuthService) {}

  @Public()
  @Get('discover')
  @ApiOperation({ summary: 'Home-IdP discovery by email domain' })
  discover(@Query('email') email: string, @Query('client') client?: string, @Query('redirectUri') redirectUri?: string, @Query('codeChallenge') codeChallenge?: string, @Query('state') state?: string) {
    return this.identity.discover({ email, client, redirectUri, codeChallenge, state });
  }

  @Public()
  @Post('callback')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Complete company SSO: exchange the Keycloak code and start a session' })
  async callback(@Body() b: SsoCallbackDto, @Res({ passthrough: true }) res: Response) {
    const user = await this.identity.completeLogin(b);
    const tokens = this.auth.createTokensForUser(user);
    res.cookie('clm_refresh_token', tokens.refreshToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', maxAge: 7 * 86400_000, path: '/api/v1/auth' });
    res.cookie('clm_access_token', tokens.accessToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 7 * 86400_000, path: '/' });
    return { tokens, user };
  }
}
