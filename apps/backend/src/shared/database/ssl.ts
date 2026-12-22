import * as fs from 'fs';
import type { ConnectionOptions } from 'tls';

type Get = (key: string) => string | undefined;

const SSL_URL_PARAMS = ['sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat'];

export function isLocalDatabase(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
  } catch {
    return url.includes('127.0.0.1') || url.includes('localhost');
  }
}

/**
 * TLS settings for a remote PostgreSQL connection. The server certificate is
 * always verified (public CAs by default, or DATABASE_SSL_CA_FILE / DATABASE_SSL_CA
 * for a private CA such as AWS RDS). DATABASE_SSL_REJECT_UNAUTHORIZED=false turns
 * verification off and is refused in production.
 */
export function databaseSsl(get: Get = k => process.env[k]): ConnectionOptions {
  if (get('DATABASE_SSL_REJECT_UNAUTHORIZED') === 'false') {
    if (get('NODE_ENV') === 'production') {
      throw new Error('Refusing to start: DATABASE_SSL_REJECT_UNAUTHORIZED=false is not allowed in production');
    }
    // eslint-disable-next-line no-console
    console.warn('[database] WARNING: TLS certificate verification for PostgreSQL is OFF (DATABASE_SSL_REJECT_UNAUTHORIZED=false)');
    return { rejectUnauthorized: false };
  }
  const file = get('DATABASE_SSL_CA_FILE');
  const inline = get('DATABASE_SSL_CA');
  const ca = file ? fs.readFileSync(file, 'utf8') : inline ? inline.replace(/\\n/g, '\n') : undefined;
  return { rejectUnauthorized: true, ...(ca ? { ca } : {}) };
}

/**
 * pg lets ssl parameters in the URL override the ssl option, so they are
 * removed and the verified settings above are applied instead.
 */
export function stripSslParams(url: string): string {
  try {
    const u = new URL(url);
    SSL_URL_PARAMS.forEach(p => u.searchParams.delete(p));
    return u.toString();
  } catch {
    return url;
  }
}

/** pg Pool options for a connection URL: verified TLS unless the database is local. */
export function poolTarget(url: string, get: Get = k => process.env[k]): { connectionString: string; ssl?: ConnectionOptions } {
  if (isLocalDatabase(url) && get('DATABASE_SSL') !== 'true') return { connectionString: url };
  return { connectionString: stripSslParams(url), ssl: databaseSsl(get) };
}
