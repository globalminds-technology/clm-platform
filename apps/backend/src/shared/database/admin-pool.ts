import { Pool } from 'pg';
import { poolTarget } from './ssl';

type Get = (key: string) => string | undefined;

/**
 * Connection pool for the schema owner (migrations, seeding, admin CLIs).
 * Never used for request handling: the app pool uses the unprivileged role.
 *
 * Uses MIGRATION_DATABASE_URL, else DATABASE_URL, else POSTGRES_USER/POSTGRES_PASSWORD.
 * The address is used exactly as configured (it may be a transaction pooler): callers must
 * not rely on session state, so they work in transactions (see runMigrations, JobsService).
 */
export function createAdminPool(get: Get = key => process.env[key], opts: { max?: number } = {}): Pool {
  const max = opts.max ?? 2;
  const url = get('MIGRATION_DATABASE_URL') || get('DATABASE_URL');
  if (url) {
    return new Pool({ ...poolTarget(url, get), max });
  }
  const user = get('POSTGRES_USER');
  const password = get('POSTGRES_PASSWORD');
  if (!user || !password) {
    throw new Error('POSTGRES_USER and POSTGRES_PASSWORD (schema owner) are required when DATABASE_URL is not set');
  }
  return new Pool({
    host: get('POSTGRES_HOST') || '127.0.0.1',
    port: Number(get('POSTGRES_PORT') || 5432),
    database: get('POSTGRES_DB') || 'clm_db',
    user,
    password,
    max,
  });
}

/** Human-readable target for CLI output, without credentials. */
export function describeTarget(get: Get = key => process.env[key]): string {
  const url = get('MIGRATION_DATABASE_URL') || get('DATABASE_URL');
  if (url) {
    try {
      const u = new URL(url);
      return `${u.hostname}${u.pathname}`;
    } catch {
      return 'DATABASE_URL';
    }
  }
  return `${get('POSTGRES_HOST') || '127.0.0.1'}:${get('POSTGRES_PORT') || 5432}/${get('POSTGRES_DB') || 'clm_db'}`;
}
