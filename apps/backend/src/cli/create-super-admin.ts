/**
 * Create the first platform super admin (or reset one that is locked out).
 *   npm run admin:create -- --email you@company.com --first Jane --last Doe
 *   prod: node dist/cli/create-super-admin.js --email ...
 *
 * A strong random password is generated and printed once. Change it after first login.
 * With --reset, an existing user's password is replaced (explicit only; never automatic).
 */
import * as crypto from 'crypto';
import * as argon2 from 'argon2';
import { createAdminPool, describeTarget } from '../shared/database/admin-pool';

const PLATFORM_TENANT_ID = '00000000-0000-0000-0000-000000000000';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

(async () => {
  const email = arg('email');
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error('Usage: create-super-admin --email <email> [--first <name>] [--last <name>] [--reset]');
  }
  const reset = process.argv.includes('--reset');
  const password = crypto.randomBytes(18).toString('base64url');
  const hash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 4 });

  const pool = createAdminPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.is_system', 'true', true)");
    const existing = await client.query('SELECT id FROM users WHERE tenant_id = $1 AND email = $2', [PLATFORM_TENANT_ID, email]);
    if (existing.rowCount && !reset) {
      throw new Error(`User ${email} already exists. Use --reset to issue a new password.`);
    }
    if (existing.rowCount) {
      await client.query("UPDATE users SET password_hash = $1, role = 'SUPER_ADMIN', status = 'ACTIVE', updated_at = NOW() WHERE id = $2", [
        hash,
        existing.rows[0].id,
      ]);
    } else {
      await client.query(
        `INSERT INTO users (tenant_id, email, password_hash, first_name, last_name, role, status)
         VALUES ($1, $2, $3, $4, $5, 'SUPER_ADMIN', 'ACTIVE')`,
        [PLATFORM_TENANT_ID, email, hash, arg('first') || 'Platform', arg('last') || 'Admin'],
      );
    }
    await client.query('COMMIT');
    console.log(`${existing.rowCount ? 'Reset' : 'Created'} super admin ${email} on ${describeTarget()}`);
    console.log(`Temporary password (shown once): ${password}`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
})().catch(err => {
  console.error(err.message);
  process.exit(1);
});
