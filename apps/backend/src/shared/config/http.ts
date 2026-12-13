/** HTTP edge settings read at startup (CORS and proxy trust). */

const DEV_ORIGINS = [3000, 3001, 3002, 3010, 3011, 3012].flatMap(p => [`http://localhost:${p}`, `http://127.0.0.1:${p}`]);

/** Settings that must never reach production. */
export function assertProductionSafe(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV === 'production' && env.RATE_LIMIT_DISABLED === 'true') {
    throw new Error('Refusing to start: RATE_LIMIT_DISABLED=true is not allowed in production');
  }
}

export function corsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const listed = (env.CORS_ORIGINS || '').split(',').map(o => o.trim().replace(/\/$/, '')).filter(Boolean);
  if (listed.some(o => o === '*' || o === 'true')) {
    throw new Error('Refusing to start: CORS_ORIGINS must list exact portal URLs, not a wildcard');
  }
  if (listed.length) return listed;
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to start: set CORS_ORIGINS to the portal URLs (comma-separated) in production');
  }
  return DEV_ORIGINS;
}

export function trustProxySetting(v: string | undefined): boolean | number | string {
  if (!v || v === 'false') return false;
  if (v === 'true') return true;
  return /^\d+$/.test(v) ? Number(v) : v; // hop count, or IP/CIDR list such as "10.0.0.0/8"
}
