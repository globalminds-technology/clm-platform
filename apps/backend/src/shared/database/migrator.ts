import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { Pool } from 'pg';

/**
 * Minimal versioned SQL migration runner.
 *
 * - Migrations are `migrations/NNNN_name.sql` files, applied in order, each in its
 *   own transaction, and recorded in `schema_migrations` with a SHA-256 checksum.
 * - An applied migration must never be edited: a checksum mismatch stops the run.
 * - A Postgres advisory lock prevents two instances migrating at the same time.
 * - Must run with the schema owner (not the unprivileged app role).
 */

export interface MigrationLogger {
  log(message: string): void;
}

export interface MigrationResult {
  applied: string[];
  alreadyApplied: number;
}

const LOCK_KEY = 728_411_903; // arbitrary constant shared by all instances

export function resolveMigrationsDir(): string {
  const candidates = [
    process.env.MIGRATIONS_DIR,
    path.resolve(__dirname, '../../../migrations'), // src/shared/database or dist/shared/database
    path.resolve(__dirname, '../../../../migrations'),
    path.resolve(process.cwd(), 'migrations'),
    path.resolve(process.cwd(), 'apps/backend/migrations'),
  ].filter((p): p is string => !!p);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, '0001_baseline.sql'))) return dir;
  }
  throw new Error(`Migrations directory not found (looked in: ${candidates.join(', ')})`);
}

export function listMigrations(dir: string): { version: string; name: string; sql: string; checksum: string }[] {
  return fs
    .readdirSync(dir)
    .filter(f => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map(file => {
      // Normalise line endings so checksums match across Windows/Linux checkouts.
      const sql = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
      return {
        version: file.slice(0, 4),
        name: file.replace(/\.sql$/, ''),
        sql,
        checksum: crypto.createHash('sha256').update(sql).digest('hex'),
      };
    });
}

export async function runMigrations(
  pool: Pool,
  logger: MigrationLogger,
  options: { appRole?: string; dir?: string } = {},
): Promise<MigrationResult> {
  const dir = options.dir ?? resolveMigrationsDir();
  const migrations = listMigrations(dir);
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(4) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        checksum VARCHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
    const done = new Map<string, { name: string; checksum: string }>(
      (await client.query('SELECT version, name, checksum FROM schema_migrations')).rows.map(r => [r.version, r]),
    );

    for (const m of migrations) {
      const prior = done.get(m.version);
      if (prior) {
        if (prior.checksum !== m.checksum) {
          throw new Error(
            `Migration ${m.name} was modified after it was applied (checksum mismatch). ` +
              'Never edit an applied migration; add a new one instead.',
          );
        }
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [
          m.version,
          m.name,
          m.checksum,
        ]);
        await client.query('COMMIT');
      } catch (err: any) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`Migration ${m.name} failed: ${err.message}`);
      }
      applied.push(m.name);
      logger.log(`Applied migration ${m.name}`);
    }

    // The app role needs DML on every table, including ones created just now.
    const appRole = options.appRole;
    if (appRole) {
      const role = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [appRole]);
      if (role.rowCount) {
        const r = `"${appRole.replace(/"/g, '""')}"`;
        await client.query(`GRANT USAGE ON SCHEMA public TO ${r}`);
        await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${r}`);
        await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${r}`);
        // The app role must not alter migration history.
        await client.query(`REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM ${r}`);
      }
    }
    return { applied, alreadyApplied: migrations.length - applied.length };
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    client.release();
  }
}
