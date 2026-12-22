import * as fs from 'fs';
import * as path from 'path';
import { parseEnv } from 'util';
import { isLocalDatabase } from '../../src/shared/database/ssl';

/**
 * Settings for integration tests: the real environment first, then
 * apps/backend/.env (what the app's ConfigModule would read). Tests create
 * tenants and users, so they refuse to run against anything but a local
 * database unless ALLOW_REMOTE_TEST_DB=true (CI uses a throwaway service DB).
 */
const fileEnv: Record<string, string> = (() => {
  const file = path.resolve(__dirname, '../../.env');
  return fs.existsSync(file) ? (parseEnv(fs.readFileSync(file, 'utf8')) as Record<string, string>) : {};
})();

export const env = (key: string): string | undefined => (key in process.env ? process.env[key] : fileEnv[key]);

export function assertLocalTestDatabase(): void {
  if (process.env.ALLOW_REMOTE_TEST_DB === 'true') return;
  const urls = ['DATABASE_URL', 'MIGRATION_DATABASE_URL'].map(k => [k, env(k)] as const).filter(([, v]) => v);
  for (const [key, url] of urls) {
    if (!isLocalDatabase(url as string)) {
      throw new Error(
        `Integration tests refuse to run against a non-local database (${key}). ` +
          `Run with ${key}= (empty) to use the local POSTGRES_* settings, or set ALLOW_REMOTE_TEST_DB=true for a throwaway database.`,
      );
    }
  }
  const host = env('POSTGRES_HOST') || '127.0.0.1';
  if (!urls.length && !isLocalDatabase(`postgres://${host}/x`)) {
    throw new Error(`Integration tests refuse to run against POSTGRES_HOST=${host} (not local). Set ALLOW_REMOTE_TEST_DB=true for a throwaway database.`);
  }
}
