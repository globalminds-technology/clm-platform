/**
 * Add demo users to a company, or remove users and their companies, on the database this
 * process is configured for (MIGRATION_DATABASE_URL, else DATABASE_URL). Run it where the
 * app runs (Render Shell), so it always touches the same database as the live site.
 *
 *   node dist/cli/manage-users.js demo --admin-email kumar@company.com --password 'Password@123'
 *   node dist/cli/manage-users.js remove --emails a@x.com,b@y.com            (shows what would go)
 *   node dist/cli/manage-users.js remove --emails a@x.com,b@y.com --yes      (does it)
 *
 * demo:   adds one user per tenant role to the company of --admin-email. Safe to repeat.
 * remove: deletes a company when every user in it is listed (all its data goes with it),
 *         otherwise only the listed users. Audit logs of a deleted company go too: the
 *         audit-log protection rules are lifted inside the transaction and put back.
 * Both print the database host first, so you can check it is the right one.
 */
import * as argon2 from 'argon2';
import { createAdminPool, describeTarget } from '../shared/database/admin-pool';

const DEMO_USERS: Array<[string, string, string]> = [
  ['admin2', 'Admin', 'TENANT_ADMIN'],
  ['manager', 'Manager', 'CERT_MANAGER'],
  ['creator1', 'Creator1', 'CERT_CREATOR'],
  ['creator2', 'Creator2', 'CERT_CREATOR'],
  ['approver1', 'Approver1', 'APPROVER'],
  ['approver2', 'Approver2', 'APPROVER'],
  ['auditor', 'Auditor', 'AUDITOR'],
];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function inTransaction<T>(fn: (c: any) => Promise<T>): Promise<T> {
  const pool = createAdminPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.is_system', 'true', true)");
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

async function demo() {
  const adminEmail = (arg('admin-email') || '').toLowerCase().trim();
  const password = arg('password');
  const domain = (arg('domain') || 'globalminds-tech.test').toLowerCase();
  if (!adminEmail || !password) throw new Error('Usage: demo --admin-email <existing admin email> --password <password> [--domain <fake email domain>]');
  if (password.length < 8) throw new Error('The password must have at least 8 characters.');
  const hash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 4 });
  console.log(`Database: ${describeTarget()}`);
  await inTransaction(async c => {
    const admin = (await c.query('SELECT tenant_id FROM users WHERE LOWER(email) = $1 LIMIT 1', [adminEmail])).rows[0];
    if (!admin) throw new Error(`No user ${adminEmail} on this database. This is not the database that holds your company: nothing was changed.`);
    let added = 0;
    for (const [local, first, role] of DEMO_USERS) {
      const r = await c.query(
        `INSERT INTO users (tenant_id, email, password_hash, first_name, last_name, role, status)
         VALUES ($1, $2, $3, $4, 'Test', $5, 'ACTIVE') ON CONFLICT (tenant_id, email) DO NOTHING`,
        [admin.tenant_id, `${local}@${domain}`, hash, first, role],
      );
      added += r.rowCount ?? 0;
    }
    const company = (await c.query('SELECT name FROM tenants WHERE id = $1', [admin.tenant_id])).rows[0]?.name;
    console.log(`Company: ${company}. Added ${added} user(s); ${DEMO_USERS.length - added} already existed.`);
    const list = (await c.query(`SELECT email, role, status FROM users WHERE tenant_id = $1 AND email LIKE $2 ORDER BY role, email`, [admin.tenant_id, `%@${domain}`])).rows;
    for (const u of list) console.log(`  ${u.email}  ${u.role}  ${u.status}`);
  });
}

async function remove() {
  const emails = (arg('emails') || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
  const yes = process.argv.includes('--yes');
  if (!emails.length) throw new Error('Usage: remove --emails a@x.com,b@y.com [--yes]');
  console.log(`Database: ${describeTarget()}`);
  await inTransaction(async c => {
    const found = (
      await c.query(
        `SELECT u.email, u.role, u.tenant_id, t.name,
                NOT EXISTS (SELECT 1 FROM users o WHERE o.tenant_id = u.tenant_id AND LOWER(o.email) <> ALL($1::text[])) AS whole_company
           FROM users u JOIN tenants t ON t.id = u.tenant_id
          WHERE LOWER(u.email) = ANY($1::text[]) ORDER BY t.name, u.email`,
        [emails],
      )
    ).rows;
    if (!found.length) {
      console.log('None of these emails exist on this database. Nothing to do.');
      return;
    }
    for (const f of found) console.log(`  ${f.email}  ${f.role}  company "${f.name}"  ->  ${f.whole_company ? 'the whole company is deleted' : 'only this user is deleted'}`);
    if (!yes) {
      console.log('\nDry run only. Add --yes to delete.');
      return;
    }
    const tenantIds = [...new Set(found.filter((f: any) => f.whole_company).map((f: any) => f.tenant_id))];
    // The audit log refuses deletes by rule; lift the rules for this transaction only (DDL is transactional).
    await c.query('DROP RULE IF EXISTS no_delete_audit_logs ON audit_logs');
    await c.query('DROP RULE IF EXISTS no_update_audit_logs ON audit_logs');
    if (tenantIds.length) await c.query('DELETE FROM tenants WHERE id = ANY($1::uuid[])', [tenantIds]);
    await c.query('DELETE FROM users WHERE LOWER(email) = ANY($1::text[])', [emails]);
    await c.query('DELETE FROM password_reset_tokens WHERE LOWER(email::text) = ANY($1::text[])', [emails]);
    await c.query('CREATE OR REPLACE RULE no_update_audit_logs AS ON UPDATE TO audit_logs DO INSTEAD NOTHING');
    await c.query('CREATE OR REPLACE RULE no_delete_audit_logs AS ON DELETE TO audit_logs DO INSTEAD NOTHING');
    const rules = (await c.query(`SELECT COUNT(*)::int AS n FROM pg_rules WHERE tablename = 'audit_logs' AND rulename IN ('no_update_audit_logs','no_delete_audit_logs')`)).rows[0].n;
    if (rules !== 2) throw new Error('Audit-log protection was not restored; rolled back.');
    console.log(`\nDeleted ${tenantIds.length} company(ies) and the listed users. Audit-log protection is back on.`);
  });
}

(async () => {
  const cmd = process.argv[2];
  if (cmd === 'demo') return demo();
  if (cmd === 'remove') return remove();
  throw new Error('Usage: manage-users <demo|remove> ... (see the comment at the top of this file)');
})().catch(err => {
  console.error(err.message);
  process.exit(1);
});
