/**
 * Apply pending database migrations.
 *   dev:  npm run db:migrate
 *   prod: node dist/cli/migrate.js   (env provides DATABASE_URL / MIGRATION_DATABASE_URL)
 */
import { createAdminPool, describeTarget } from '../shared/database/admin-pool';
import { runMigrations } from '../shared/database/migrator';

(async () => {
  const pool = createAdminPool();
  try {
    console.log(`Migrating ${describeTarget()}`);
    const r = await runMigrations(pool, console, { appRole: process.env.POSTGRES_APP_USER || 'clm_app' });
    console.log(`Done: ${r.applied.length} applied, ${r.alreadyApplied} already applied.`);
  } finally {
    await pool.end();
  }
})().catch(err => {
  console.error(err.message);
  process.exit(1);
});
