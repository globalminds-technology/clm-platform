import { TenantContextService } from '../tenancy/tenant-context.service';
import { ROLE_PERMISSIONS, Role as RoleEnum } from '@clm/shared-types';
import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  Res,
  Req,
  HttpCode,
  HttpStatus,
  UseGuards,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Response, Request } from 'express';
import { AuthService, AuthResult } from './auth.service';
import { clientIp } from '../../modules/security/security-events.service';
import { SsoService } from './sso.service';
import { SessionsService } from './sessions.service';
import { authAppOf, bearerFrom, clearAuthCookies, refreshTokenFrom, setAuthCookies } from './auth-cookies';
import { Throttle } from '@nestjs/throttler';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { Public } from './public.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';
import { CurrentUser } from './current-user.decorator';
import { TenantsService } from '../../modules/tenants/tenants.service';
import { UsersService } from '../../modules/users/users.service';
import {
  type RegisterTenantRequest,
} from '@clm/shared-types';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly ssoService: SsoService,
    private readonly sessions: SessionsService,
    private readonly tenantsService: TenantsService,
    private readonly usersService: UsersService,
    private readonly tenantContext: TenantContextService,
  ) { }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post('register-tenant')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Self-serve tenant signup with immediate ACTIVE workspace access' })
  @ApiResponse({ status: 201, description: 'Organization created and authenticated' })
  async registerTenant(
    @Body() dto: RegisterTenantRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { tenant, adminUser } = await this.tenantsService.register(dto);
    const app = authAppOf(req);
    const tokens = await this.authService.createTokensForUser(adminUser, { app, ip: clientIp(req), userAgent: String(req.headers['user-agent'] || '') });
    setAuthCookies(res, tokens, app);
    return { tenant, user: adminUser, tokens };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate user with email and Argon2 password' })
  @ApiResponse({ status: 200, description: 'Authentication successful with JWT' })
  @ApiResponse({ status: 401, description: 'Invalid email or password' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResult> {
    const app = authAppOf(req);
    const result = await this.authService.login(dto, { app, ip: clientIp(req), userAgent: String(req.headers['user-agent'] || '') });
    setAuthCookies(res, result.tokens, app);

    let tenant: any = null;
    if (result.user.tenantId) {
      try {
        tenant = await this.tenantsService.findById(result.user.tenantId);
      } catch {
        // ignore
      }
    }

    return {
      ...result,
      tenant,
    };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 900_000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request password reset verification code' })
  @ApiResponse({ status: 200, description: 'Verification code dispatched' })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset account password with verification code' })
  @ApiResponse({ status: 200, description: 'Password reset successfully' })
  @ApiResponse({ status: 400, description: 'Invalid or expired code' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh token and issue new access token' })
  @ApiResponse({ status: 200, description: 'Tokens renewed' })
  @ApiResponse({ status: 401, description: 'Invalid or expired token' })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const app = authAppOf(req);
    const token = refreshTokenFrom(req, app);
    if (!token) {
      throw new UnauthorizedException('Refresh token is required');
    }
    let tokens;
    try {
      tokens = await this.sessions.refresh(token, app);
    } catch (e) {
      clearAuthCookies(res, app);
      throw e;
    }
    setAuthCookies(res, tokens, app);
    return {
      accessToken: tokens.accessToken,
      expiresIn: tokens.expiresIn,
      user: { id: tokens.user.id, email: tokens.user.email, tenantId: tokens.user.tenantId, role: tokens.user.role },
    };
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logout and clear authentication cookies' })
  @ApiResponse({ status: 200, description: 'Logged out successfully' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const app = authAppOf(req);
    // End the session on the server, not just the cookies in this browser.
    await this.sessions.revokeByToken(refreshTokenFrom(req, app) || bearerFrom(req), 'LOGOUT').catch(() => undefined);
    clearAuthCookies(res, app);
    return { success: true, message: 'Logged out successfully' };
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('check-email')
  @ApiOperation({ summary: 'Check if email is already registered across any organization' })
  @ApiResponse({ status: 200, description: 'Email availability status' })
  async checkEmail(@Query('email') email: string) {
    if (!email || !email.trim()) {
      return { exists: false };
    }
    const user = await this.usersService.findByEmailGlobal(email.trim());
    return {
      exists: !!user,
      message: user
        ? 'This email is already registered with an existing organization. Please sign in instead.'
        : 'Email is available.',
    };
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current authenticated user profile' })
  @ApiResponse({ status: 200, description: 'Current user profile' })
  async me(@CurrentUser() user: any) {
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }
    let fullUser = user;
    let tenant: any = null;
    if (user.tenantId) {
      try {
        const dbUser = await this.usersService.findById(user.tenantId, user.id);
        if (dbUser) fullUser = dbUser;
        tenant = await this.tenantsService.findById(user.tenantId);
      } catch {
        // ignore
      }
    }
    let enabledProducts: string[] = [];
    if (user.tenantId) {
      enabledProducts = await this.tenantContext
        .withTenantContext(user.tenantId, async c => (await c.query(`SELECT product_code FROM tenant_products WHERE enabled ORDER BY product_code`)).rows.map(r => r.product_code))
        .catch(() => []);
    }
    return {
      user: fullUser,
      tenant,
      enabledProducts,
      permissions: ROLE_PERMISSIONS[(fullUser.role as RoleEnum)] ?? [],
    };
  }

  @Public()
  @Get('sso/config')
  @ApiOperation({ summary: 'Get Keycloak OIDC Realm and Client Configuration' })
  @ApiResponse({ status: 200, description: 'Keycloak SSO configuration' })
  getKeycloakConfig() {
    return this.ssoService.getKeycloakConfig();
  }
}

