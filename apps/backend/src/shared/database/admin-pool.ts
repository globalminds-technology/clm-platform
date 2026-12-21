import { Logger } from '@nestjs/common';
import { Pool } from 'pg';
import { poolTarget } from './ssl';

type Get = (key: string) => string | undefined;

const logger = new Logger('AdminPool');

/**
 * A database that drops a connection (Neon does, when idle or restarting) makes pg emit 'error' on
 * the pool or on the client. Unhandled, that kills the whole process, so log it and carry on: the
 * pool discards the broken connection and the next query opens a new one.
 */
function guard(pool: Pool): Pool {
  pool.on('error', err => logger.warn(`Idle PostgreSQL client error (handled): ${err.message}`));
  pool.on('connect', client => {
    client.on('error', err => logger.warn(`PostgreSQL client socket error (handled): ${err.message}`));
  });
  return pool;
}

const keepAlive = { keepAlive: true, keepAliveInitialDelayMillis: 10_000 };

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
    return guard(new Pool({ ...poolTarget(url, get), max, ...keepAlive }));
  }
  const user = get('POSTGRES_USER');
  const password = get('POSTGRES_PASSWORD');
  if (!user || !password) {
    throw new Error('POSTGRES_USER and POSTGRES_PASSWORD (schema owner) are required when DATABASE_URL is not set');
  }
  return guard(new Pool({
    host: get('POSTGRES_HOST') || '127.0.0.1',
    port: Number(get('POSTGRES_PORT') || 5432),
    database: get('POSTGRES_DB') || 'clm_db',
    user,
    password,
    max,
    ...keepAlive,
  }));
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
