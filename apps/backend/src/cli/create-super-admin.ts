/**
 * Create a platform user: a super admin (default), or with --role a SaaS Controller-only
 * operator (SAAS_OPERATOR) or billing manager (BILLING_MANAGER). Also resets a locked-out one.
 *   npm run admin:create -- --email you@company.com --first Jane --last Doe
 *   npm run admin:create -- --email ops@company.com --role SAAS_OPERATOR
 *   prod: node dist/cli/create-super-admin.js --email ...
 *
 * A strong random password is generated and printed once. Change it after first login.
 * With --ask-password you type your own instead (hidden, asked twice, at least 8 characters).
 * With --reset, an existing user's password is replaced (explicit only; never automatic).
 */
import * as crypto from 'crypto';
import * as argon2 from 'argon2';
import * as readline from 'readline';
import { createAdminPool, describeTarget } from '../shared/database/admin-pool';

const PLATFORM_TENANT_ID = '00000000-0000-0000-0000-000000000000';
const PLATFORM_ROLES = ['SUPER_ADMIN', 'SAAS_OPERATOR', 'BILLING_MANAGER'];

/** Asks for a password twice on the terminal, without showing what is typed. */
async function choosePassword(): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  let echo = true; // show the question itself, then hide the typing
  (rl as any)._writeToOutput = (text: string) => {
    if (echo) process.stdout.write(text);
    else if (text.includes('\n') || text.includes('\r')) process.stdout.write('\n');
  };
  // Lines are queued by the iterator, so none is lost between the two questions.
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (q: string) => {
    echo = true;
    rl.setPrompt(q);
    rl.prompt();
    echo = false;
    const next = await lines.next();
    if (next.done) throw new Error('No password given.');
    return next.value as string;
  };
  try {
    const first = await ask('New password (hidden): ');
    if (first.length < 8) throw new Error('The password must have at least 8 characters.');
    if (!/[a-z]/.test(first) || !/[A-Z]/.test(first) || !/[0-9]/.test(first)) {
      throw new Error('The password must contain a lowercase letter, an uppercase letter and a number.');
    }
    const second = await ask('Repeat the password (hidden): ');
    if (first !== second) throw new Error('The two passwords do not match.');
    return first;
  } finally {
    rl.close();
  }
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

(async () => {
  const email = arg('email');
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error('Usage: create-super-admin --email <email> [--first <name>] [--last <name>] [--role SUPER_ADMIN|SAAS_OPERATOR|BILLING_MANAGER] [--ask-password] [--reset]');
  }
  const role = (arg('role') || 'SUPER_ADMIN').toUpperCase();
  if (!PLATFORM_ROLES.includes(role)) {
    throw new Error(`--role must be one of ${PLATFORM_ROLES.join(', ')}`);
  }
  const reset = process.argv.includes('--reset');
  const own = process.argv.includes('--ask-password');
  const password = own ? await choosePassword() : crypto.randomBytes(18).toString('base64url');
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
      await client.query("UPDATE users SET password_hash = $1, role = $3, status = 'ACTIVE', updated_at = NOW() WHERE id = $2", [
        hash,
        existing.rows[0].id,
        role,
      ]);
    } else {
      await client.query(
        `INSERT INTO users (tenant_id, email, password_hash, first_name, last_name, role, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')`,
        [PLATFORM_TENANT_ID, email, hash, arg('first') || 'Platform', arg('last') || 'Admin', role],
      );
    }
    await client.query('COMMIT');
    console.log(`${existing.rowCount ? 'Reset' : 'Created'} ${role} ${email} on ${describeTarget()}`);
    if (own) console.log('Password set to the one you typed.');
    else console.log(`Temporary password (shown once): ${password}`);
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
