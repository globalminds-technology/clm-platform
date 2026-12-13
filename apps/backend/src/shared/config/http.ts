/** HTTP edge settings read at startup (CORS and proxy trust). */

const DEV_ORIGINS = [3000, 3001, 3002, 3010, 3011, 3012].flatMap(p => [`http://localhost:${p}`, `http://127.0.0.1:${p}`]);

/** Settings that must never reach production. */
export function assertProductionSafe(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== 'production') return;
  if (env.RATE_LIMIT_DISABLED === 'true') {
    throw new Error('Refusing to start: RATE_LIMIT_DISABLED=true is not allowed in production');
  }
  const problems = productionUrlProblems(env);
  if (problems.length) throw new Error(`Refusing to start: ${problems.join('; ')}`);
}

const isLocalHost = (h: string) => h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || h.endsWith('.localhost');

/** Public URL check: set, https, and not a local address (they end up in emails, certificates and installers). */
function publicUrlProblem(name: string, value: string | undefined): string | null {
  if (!value) return `${name} must be set in production`;
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return `${name} is not a valid URL`;
  }
  if (u.protocol !== 'https:') return `${name} must use https:// in production`;
  if (isLocalHost(u.hostname)) return `${name} must not point at localhost in production`;
  return null;
}

/**
 * Production must not fall back to the localhost defaults used in development.
 * Company SSO is optional; once its client is configured, Keycloak's addresses
 * and secret must be complete too.
 */
export function productionUrlProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems = [publicUrlProblem('API_URL', env.API_URL), publicUrlProblem('PORTAL_URL', env.PORTAL_URL)];
  const id = env.KEYCLOAK_ADMIN_CLIENT_ID;
  const secret = env.KEYCLOAK_ADMIN_CLIENT_SECRET;
  if (id || secret) {
    if (!id || !secret) problems.push('KEYCLOAK_ADMIN_CLIENT_ID and KEYCLOAK_ADMIN_CLIENT_SECRET must be set together');
    else if (secret.length < 32) problems.push('KEYCLOAK_ADMIN_CLIENT_SECRET must be at least 32 characters');
    // Backend -> Keycloak may use a private network address over http, but not this machine's loopback.
    if (!env.KEYCLOAK_URL) problems.push('KEYCLOAK_URL must be set when company SSO is configured');
    else {
      try {
        if (isLocalHost(new URL(env.KEYCLOAK_URL).hostname)) problems.push('KEYCLOAK_URL must not point at localhost in production');
      } catch {
        problems.push('KEYCLOAK_URL is not a valid URL');
      }
    }
    // Browsers are sent here to sign in, and ID tokens are issued for it.
    problems.push(publicUrlProblem('KEYCLOAK_PUBLIC_URL', env.KEYCLOAK_PUBLIC_URL || env.KEYCLOAK_URL));
  }
  return problems.filter((p): p is string => !!p);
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
