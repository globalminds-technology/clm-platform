/**
 * Load demo tenants, users and sample data (scripts/seed-dev.sql).
 * Development and test databases only.
 *   npm run db:seed:dev                 (local database)
 *   npm run db:seed:dev -- --non-local  (required for any non-localhost target)
 */
import * as fs from 'fs';
import * as path from 'path';
import { createAdminPool, describeTarget } from '../shared/database/admin-pool';

(async () => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to load demo seed data: NODE_ENV=production');
  }
  const target = describeTarget();
  const isLocal = /^(127\.0\.0\.1|localhost)/.test(target);
  if (!isLocal && !process.argv.includes('--non-local')) {
    throw new Error(`Refusing to seed non-local database ${target} without --non-local`);
  }
  const file = [path.resolve(__dirname, '../../scripts/seed-dev.sql'), path.resolve(process.cwd(), 'scripts/seed-dev.sql')]
    .find(p => fs.existsSync(p));
  if (!file) throw new Error('scripts/seed-dev.sql not found');

  const pool = createAdminPool();
  const client = await pool.connect();
  try {
    console.log(`Seeding demo data into ${target}`);
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.is_system', 'true', true)");
    await client.query(fs.readFileSync(file, 'utf8'));
    await client.query('COMMIT');
    console.log('Demo data loaded (existing rows left unchanged).');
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
