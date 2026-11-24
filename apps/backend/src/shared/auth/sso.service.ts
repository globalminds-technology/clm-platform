import { Injectable, UnauthorizedException, BadRequestException, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import {
  KeycloakConfigResponse,
  GatewayJumpTokenRequest,
  GatewayJumpTokenResponse,
  GatewayJumpTokenPayload,
  VerifyGatewayJumpTokenRequest,
  VerifyGatewayJumpTokenResponse,
  Role,
} from '@clm/shared-types';

@Injectable()
export class SsoService {
  private readonly logger = new Logger(SsoService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  getKeycloakConfig(): KeycloakConfigResponse {
    return {
      realm: this.configService.get<string>('KEYCLOAK_REALM', 'clm-realm'),
      authServerUrl: this.configService.get<string>('KEYCLOAK_URL', 'http://localhost:8085'),
      clientIds: {
        superAdmin: 'clm-super-admin',
        saasController: 'clm-saas-controller',
        tenantPortal: 'clm-tenant-portal',
        gatewayPortal: 'clm-gateway-portal',
      },
    };
  }

  async generateGatewayJumpToken(
    user: { id: string; email: string; tenantId: string; role: Role },
    dto: GatewayJumpTokenRequest,
  ): Promise<GatewayJumpTokenResponse> {
    if (!dto.gatewayId) {
      throw new BadRequestException('gatewayId is required for SSO jump');
    }

    const payload: Omit<GatewayJumpTokenPayload, 'exp' | 'iat'> = {
      sub: user.id,
      email: user.email,
      tenantId: user.tenantId,
      gatewayId: dto.gatewayId,
      role: user.role,
      type: 'GATEWAY_SSO_JUMP',
    };

    const ssoSecret = this.configService.get<string>(
      'GATEWAY_SSO_SECRET',
      this.configService.get<string>(
        'JWT_SECRET',
        'clm-super-secure-jwt-secret-key-change-in-production-32bytes!',
      ),
    );

    const expiresInSeconds = 300; // 5-minute ephemeral jump window
    const jumpToken = this.jwtService.sign(payload, {
      secret: ssoSecret,
      expiresIn: `${expiresInSeconds}s`,
    });

    const host = dto.gatewayHost || 'localhost';
    const port = dto.gatewayPort || 8080;
    const protocol = host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https';
    const jumpUrl = `${protocol}://${host}:${port}/auth/sso?token=${encodeURIComponent(jumpToken)}`;

    this.logger.log(
      `Generated 1-click Gateway SSO Jump Token for user ${user.email} -> Gateway ${dto.gatewayId}`,
    );

    return {
      jumpToken,
      jumpUrl,
      gatewayId: dto.gatewayId,
      expiresInSeconds,
    };
  }

  async verifyGatewayJumpToken(
    dto: VerifyGatewayJumpTokenRequest,
  ): Promise<VerifyGatewayJumpTokenResponse> {
    if (!dto.token) {
      throw new BadRequestException('token is required');
    }

    const ssoSecret = this.configService.get<string>(
      'GATEWAY_SSO_SECRET',
      this.configService.get<string>(
        'JWT_SECRET',
        'clm-super-secure-jwt-secret-key-change-in-production-32bytes!',
      ),
    );

    try {
      const decoded = this.jwtService.verify<GatewayJumpTokenPayload>(dto.token, {
        secret: ssoSecret,
      });

      if (decoded.type !== 'GATEWAY_SSO_JUMP') {
        throw new UnauthorizedException('Invalid token type for gateway jump');
      }

      if (dto.gatewayId && decoded.gatewayId !== dto.gatewayId) {
        throw new UnauthorizedException('Token was not issued for this gateway');
      }

      // Generate edge console session token (valid 8 hours)
      const sessionToken = this.jwtService.sign(
        {
          sub: decoded.sub,
          email: decoded.email,
          tenantId: decoded.tenantId,
          gatewayId: decoded.gatewayId,
          role: decoded.role,
          scope: 'GATEWAY_EDGE_CONSOLE',
        },
        {
          secret: ssoSecret,
          expiresIn: '8h',
        },
      );

      this.logger.log(
        `Verified Gateway SSO Jump Token for ${decoded.email} on Gateway ${decoded.gatewayId}`,
      );

      return {
        valid: true,
        user: {
          id: decoded.sub,
          email: decoded.email,
          tenantId: decoded.tenantId,
          role: decoded.role,
        },
        gatewayId: decoded.gatewayId,
        sessionToken,
      };
    } catch (err: any) {
      this.logger.warn(`Gateway jump token verification failed: ${err.message}`);
      throw new UnauthorizedException(`Invalid or expired gateway jump token: ${err.message}`);
    }
  }
}
