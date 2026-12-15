import { getSecret } from '../config/secrets';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { Role } from '@clm/shared-types';
import { SessionsService } from './sessions.service';

export interface JwtPayload {
  sub: string;
  email: string;
  tenantId: string;
  role: Role;
  sid?: string;
  iat?: number;
  exp?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  // ConfigService is injected so env files are loaded (and validated) before this runs.
  constructor(_configService: ConfigService, private readonly sessions: SessionsService) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        // 1. Extract from standard Authorization: Bearer <token> header
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        // 2. Extract from httpOnly cookie 'clm_access_token'
        (req: Request) => {
          if (req && req.cookies) {
            return req.cookies['clm_access_token'] || null;
          }
          return null;
        },
      ]),
      ignoreExpiration: false,
      secretOrKey: getSecret('JWT_SECRET'),
    });
  }

  /**
   * Runs on every authenticated request: the session must still be live and the
   * user and tenant still active. The role is read from the database, so role
   * changes apply at once.
   */
  async validate(payload: JwtPayload) {
    if (!payload.sub || !payload.tenantId) {
      throw new UnauthorizedException('Malformed token payload');
    }
    const p = await this.sessions.principal(payload);
    return { id: p.id, email: p.email, tenantId: p.tenantId, role: p.role as Role, sessionId: payload.sid };
  }
}
