import type { Request, Response, CookieOptions } from 'express';
import { AuthApp, IssuedTokens, parseAuthApp, refreshCookieName } from './sessions.service';

/** Header each portal sends so its session and refresh cookie stay separate. */
export const AUTH_APP_HEADER = 'x-clm-app';

export function authAppOf(req: Request): AuthApp {
  return parseAuthApp(req.headers[AUTH_APP_HEADER]);
}

function base(): CookieOptions {
  const sameSite = (process.env.AUTH_COOKIE_SAMESITE || 'strict').toLowerCase() as 'strict' | 'lax' | 'none';
  const secure = process.env.NODE_ENV === 'production' || sameSite === 'none';
  return {
    httpOnly: true,
    secure,
    sameSite,
    ...(process.env.AUTH_COOKIE_DOMAIN ? { domain: process.env.AUTH_COOKIE_DOMAIN } : {}),
  };
}

const REFRESH_PATH = '/api/v1/auth';

export function setAuthCookies(res: Response, tokens: IssuedTokens, app: AuthApp): void {
  res.cookie(refreshCookieName(app), tokens.refreshToken, { ...base(), maxAge: tokens.refreshExpiresIn * 1000, path: REFRESH_PATH });
  res.cookie('clm_access_token', tokens.accessToken, { ...base(), maxAge: tokens.expiresIn * 1000, path: '/' });
}

export function clearAuthCookies(res: Response, app: AuthApp): void {
  res.clearCookie(refreshCookieName(app), { ...base(), path: REFRESH_PATH });
  res.clearCookie('clm_access_token', { ...base(), path: '/' });
}

export function refreshTokenFrom(req: Request, app: AuthApp): string | undefined {
  return req.cookies?.[refreshCookieName(app)] || (req.body as any)?.refreshToken || undefined;
}

export function bearerFrom(req: Request): string | undefined {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : req.cookies?.['clm_access_token'];
}
