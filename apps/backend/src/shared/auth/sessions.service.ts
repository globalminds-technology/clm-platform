import { Injectable, Logger, OnModuleDestroy, Optional, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';
import { TenantContextService } from '../tenancy/tenant-context.service';
import { getSecret } from '../config/secrets';
import { onSessionsRevoked } from './session-revocations';
import { SecurityEventsService } from '../../modules/security/security-events.service';

/** Which portal a session belongs to; each keeps its own refresh cookie. */
export type AuthApp = 'tenant' | 'saas' | 'admin';
export const AUTH_APPS: readonly AuthApp[] = ['tenant', 'saas', 'admin'];

export function parseAuthApp(v: unknown): AuthApp {
  return AUTH_APPS.includes(v as AuthApp) ? (v as AuthApp) : 'tenant';
}

export function refreshCookieName(app: AuthApp): string {
  return app === 'tenant' ? 'clm_refresh_token' : `clm_refresh_token_${app}`;
}

/** Users who may sign in. Others (SUSPENDED, DEACTIVATED) are refused. */
const SIGN_IN_USER_STATUSES = ['ACTIVE', 'INVITED'];
/** Tenants whose users are refused. */
const BLOCKED_TENANT_STATUSES = ['SUSPENDED', 'DEACTIVATED', 'DECOMMISSIONED', 'REJECTED'];

export interface SessionUser { id: string; email: string; tenantId: string; role: string }
export interface SessionMeta { app?: AuthApp; ip?: string | null; userAgent?: string | null }
export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  /** Access token lifetime in seconds. */
  expiresIn: number;
  /** Refresh token (and cookie) lifetime in seconds. */
  refreshExpiresIn: number;
  sessionId: string;
}

interface CachedCheck { at: number; principal: SessionUser | null }

/** Parses "15m", "1h", "7d", "900" into seconds. */
export function durationSeconds(v: string | undefined, fallback: number): number {
  if (!v) return fallback;
  const m = /^(\d+)\s*([smhd]?)$/.exec(v.trim());
  if (!m) return fallback;
  const n = Number(m[1]);
  const unit: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return n * (unit[m[2] || 's'] ?? 1);
}

@Injectable()
export class SessionsService implements OnModuleDestroy {
  private readonly logger = new Logger(SessionsService.name);
  /** Short per-instance cache of session checks; revocations made here clear it at once. */
  private readonly cache = new Map<string, CachedCheck>();
  private readonly cacheMs: number;
  readonly accessTtl: number;
  readonly idleTtl: number;
  readonly absoluteTtl: number;

  constructor(
    private readonly jwt: JwtService,
    private readonly tenantContext: TenantContextService,
    config: ConfigService,
    @Optional() private readonly security?: SecurityEventsService,
  ) {
    this.accessTtl = durationSeconds(config.get<string>('JWT_EXPIRES_IN'), 15 * 60);
    this.idleTtl = durationSeconds(config.get<string>('SESSION_IDLE_TIMEOUT'), 7 * 86400);
    this.absoluteTtl = durationSeconds(config.get<string>('SESSION_MAX_AGE'), 30 * 86400);
    this.cacheMs = Math.max(0, Number(config.get<string>('SESSION_CHECK_CACHE_SECONDS') ?? 15)) * 1000;
    // Revocations written elsewhere (user/tenant status, role change) end cached sessions here at once.
    this.stopListening = onSessionsRevoked(({ userId, tenantId }) => {
      for (const [sid, hit] of this.cache) {
        if (!hit.principal) continue;
        if ((userId && hit.principal.id === userId) || (tenantId && hit.principal.tenantId === tenantId)) this.cache.delete(sid);
      }
    });
  }

  private readonly stopListening: () => void;

  onModuleDestroy() {
    this.stopListening();
  }

  /** Starts a session and returns its first token pair. */
  async issue(user: SessionUser, meta: SessionMeta = {}): Promise<IssuedTokens> {
    const jti = crypto.randomUUID();
    const sessionId = await this.tenantContext.withSystemContext(async c => {
      const r = await c.query(
        `INSERT INTO auth_sessions (tenant_id, user_id, app, refresh_jti, idle_expires_at, absolute_expires_at, ip, user_agent)
         VALUES ($1, $2, $3, $4, NOW() + make_interval(secs => $5), NOW() + make_interval(secs => $6), $7, $8) RETURNING id`,
        [user.tenantId, user.id, meta.app ?? 'tenant', jti, Math.min(this.idleTtl, this.absoluteTtl), this.absoluteTtl,
          meta.ip ?? null, meta.userAgent ? meta.userAgent.slice(0, 500) : null],
      );
      return r.rows[0].id as string;
    });
    return this.sign(user, sessionId, jti, Math.min(this.idleTtl, this.absoluteTtl));
  }

  /** Rotates a refresh token. Reusing an old refresh token revokes the session. */
  async refresh(refreshToken: string, app: AuthApp): Promise<IssuedTokens & { user: SessionUser }> {
    let decoded: { sub?: string; tenantId?: string; sid?: string; jti?: string };
    try {
      decoded = this.jwt.verify(refreshToken, { secret: getSecret('JWT_REFRESH_SECRET') });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (!decoded.sid || !decoded.jti || !decoded.sub) throw new UnauthorizedException('Session expired, please sign in again');

    const result = await this.tenantContext.withSystemContext(async c => {
      const r = await c.query(
        `SELECT s.id, s.user_id, s.app, s.refresh_jti, s.revoked_at, s.idle_expires_at <= NOW() OR s.absolute_expires_at <= NOW() AS expired,
                GREATEST(0, LEAST(EXTRACT(EPOCH FROM s.absolute_expires_at - NOW()), $2))::int AS next_idle,
                u.email, u.role, u.status AS user_status, u.tenant_id, t.status AS tenant_status
           FROM auth_sessions s JOIN users u ON u.id = s.user_id JOIN tenants t ON t.id = s.tenant_id
          WHERE s.id = $1 FOR UPDATE OF s`,
        [decoded.sid, this.idleTtl],
      );
      const s = r.rows[0];
      if (!s || s.revoked_at || s.expired || s.user_id !== decoded.sub) return { error: 'Session expired, please sign in again' };
      if (s.app !== app) return { error: 'Session belongs to another portal' };
      if (s.refresh_jti !== decoded.jti) {
        await c.query(`UPDATE auth_sessions SET revoked_at = NOW(), revoke_reason = 'REFRESH_TOKEN_REUSE' WHERE id = $1`, [s.id]);
        return { error: 'Session ended for safety: this sign-in was used from two places', reuse: s };
      }
      if (!SIGN_IN_USER_STATUSES.includes(s.user_status) || BLOCKED_TENANT_STATUSES.includes(s.tenant_status)) {
        await c.query(`UPDATE auth_sessions SET revoked_at = NOW(), revoke_reason = 'ACCOUNT_INACTIVE' WHERE id = $1`, [s.id]);
        return { error: 'Your account or organization is not active' };
      }
      const jti = crypto.randomUUID();
      await c.query(
        `UPDATE auth_sessions SET refresh_jti = $2, last_used_at = NOW(),
                idle_expires_at = LEAST(absolute_expires_at, NOW() + make_interval(secs => $3)) WHERE id = $1`,
        [s.id, jti, this.idleTtl],
      );
      return { s, jti };
    });

    if ('error' in result) {
      if (result.reuse) {
        this.cache.delete(decoded.sid);
        void this.security?.record({
          category: 'AUTH', severity: 'HIGH', outcome: 'BLOCKED', eventType: 'SESSION_TOKEN_REUSE',
          tenantId: result.reuse.tenant_id, actorId: result.reuse.user_id, actorEmail: result.reuse.email,
          message: 'An old refresh token was presented; the session was ended', details: { sessionId: decoded.sid },
        } as any);
      }
      throw new UnauthorizedException(result.error);
    }
    const { s, jti } = result as { s: any; jti: string };
    const user: SessionUser = { id: s.user_id, email: s.email, tenantId: s.tenant_id, role: s.role };
    return { ...this.sign(user, s.id, jti, Number(s.next_idle) || this.idleTtl), user };
  }

  /**
   * Checks an access token's session on every request. Returns the current user
   * (with the role as stored now, not as it was at sign-in) or throws.
   */
  async principal(payload: { sub?: string; tenantId?: string; sid?: string }): Promise<SessionUser> {
    if (!payload.sid || !payload.sub) throw new UnauthorizedException('Session expired, please sign in again');
    const hit = this.cache.get(payload.sid);
    if (hit && Date.now() - hit.at < this.cacheMs) {
      if (!hit.principal || hit.principal.id !== payload.sub) throw new UnauthorizedException('Session expired, please sign in again');
      return hit.principal;
    }
    const row = await this.tenantContext.withSystemContext(async c => (await c.query(
      `SELECT u.id, u.email, u.role, u.tenant_id, u.status AS user_status, t.status AS tenant_status,
              s.revoked_at IS NULL AND s.absolute_expires_at > NOW() AS live
         FROM auth_sessions s JOIN users u ON u.id = s.user_id JOIN tenants t ON t.id = s.tenant_id
        WHERE s.id = $1`, [payload.sid])).rows[0]);
    const ok = !!row && row.live && row.id === payload.sub
      && SIGN_IN_USER_STATUSES.includes(row.user_status) && !BLOCKED_TENANT_STATUSES.includes(row.tenant_status);
    const principal = ok ? { id: row.id, email: row.email, tenantId: row.tenant_id, role: row.role } : null;
    this.cache.set(payload.sid, { at: Date.now(), principal });
    if (this.cache.size > 50_000) this.cache.clear();
    if (!principal) throw new UnauthorizedException('Session expired, please sign in again');
    return principal;
  }

  /** Ends one session (logout). Accepts a refresh token or an access token. */
  async revokeByToken(token: string | undefined, reason = 'LOGOUT'): Promise<void> {
    if (!token) return;
    let sid: string | undefined;
    for (const secret of [getSecret('JWT_REFRESH_SECRET'), getSecret('JWT_SECRET')]) {
      try {
        sid = (this.jwt.verify(token, { secret, ignoreExpiration: true }) as any)?.sid;
        if (sid) break;
      } catch { /* try the other secret */ }
    }
    if (sid) await this.revokeSession(sid, reason);
  }

  async revokeSession(sessionId: string, reason: string): Promise<void> {
    this.cache.delete(sessionId);
    await this.tenantContext.withSystemContext(c =>
      c.query(`UPDATE auth_sessions SET revoked_at = NOW(), revoke_reason = $2 WHERE id = $1 AND revoked_at IS NULL`, [sessionId, reason]));
  }

  /** Ends every session of a user (password reset, deactivation, role change). */
  async revokeAllForUser(userId: string, reason: string): Promise<number> {
    const ids = await this.tenantContext.withSystemContext(async c => (await c.query(
      `UPDATE auth_sessions SET revoked_at = NOW(), revoke_reason = $2 WHERE user_id = $1 AND revoked_at IS NULL RETURNING id`,
      [userId, reason])).rows.map(r => r.id as string));
    ids.forEach(id => this.cache.delete(id));
    if (ids.length) this.logger.log(`Ended ${ids.length} session(s) for user ${userId} (${reason})`);
    return ids.length;
  }

  /** Ends every session in a tenant (suspension). */
  async revokeAllForTenant(tenantId: string, reason: string): Promise<number> {
    const ids = await this.tenantContext.withSystemContext(async c => (await c.query(
      `UPDATE auth_sessions SET revoked_at = NOW(), revoke_reason = $2 WHERE tenant_id = $1 AND revoked_at IS NULL RETURNING id`,
      [tenantId, reason])).rows.map(r => r.id as string));
    ids.forEach(id => this.cache.delete(id));
    if (ids.length) this.logger.log(`Ended ${ids.length} session(s) in tenant ${tenantId} (${reason})`);
    return ids.length;
  }

  private sign(user: SessionUser, sessionId: string, jti: string, refreshTtl: number): IssuedTokens {
    const accessToken = this.jwt.sign(
      { sub: user.id, email: user.email, tenantId: user.tenantId, role: user.role, sid: sessionId },
      { secret: getSecret('JWT_SECRET'), expiresIn: this.accessTtl },
    );
    const refreshToken = this.jwt.sign(
      { sub: user.id, tenantId: user.tenantId, sid: sessionId, jti },
      { secret: getSecret('JWT_REFRESH_SECRET'), expiresIn: refreshTtl },
    );
    return { accessToken, refreshToken, expiresIn: this.accessTtl, refreshExpiresIn: refreshTtl, sessionId };
  }
}
