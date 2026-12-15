#!/usr/bin/env node
/**
 * Verifies tenant isolation in the database. Exits non-zero on any problem.
 *
 *   node --env-file=.env scripts/check-rls.js
 *
 * 1. Every table with a tenant_id column has RLS enabled + forced and a policy.
 * 2. As the unprivileged app role, a tenant context only sees its own rows,
 *    no context sees nothing, and inserting a row for another tenant is refused.
 *
 * Uses POSTGRES_USER/PASSWORD (owner) for the catalog check and
 * POSTGRES_APP_USER/PASSWORD for the behaviour check.
 */
const { Client } = require('pg');

const base = {
  host: process.env.POSTGRES_HOST || '127.0.0.1',
  port: Number(process.env.POSTGRES_PORT || 5432),
  database: process.env.POSTGRES_DB || 'clm_db',
};
const problems = [];

async function catalogCheck() {
  const c = new Client({ ...base, user: process.env.POSTGRES_USER, password: process.env.POSTGRES_PASSWORD });
  await c.connect();
  const rows = (await c.query(`
    SELECT c.relname AS table, c.relrowsecurity AS rls, c.relforcerowsecurity AS force,
           (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname)::int AS policies
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND EXISTS (SELECT 1 FROM information_schema.columns k
                  WHERE k.table_schema = 'public' AND k.table_name = c.relname AND k.column_name = 'tenant_id')
    ORDER BY 1`)).rows;
  for (const r of rows) {
    const ok = r.rls && r.force && r.policies > 0;
    if (!ok) problems.push(`${r.table}: rls=${r.rls} force=${r.force} policies=${r.policies}`);
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${r.table}`);
  }
  const tenants = (await c.query('SELECT id FROM tenants ORDER BY created_at LIMIT 2')).rows.map(r => r.id);
  await c.end();
  return { tables: rows.map(r => r.table), tenants };
}

async function behaviourCheck(tables, tenants) {
  const c = new Client({
    ...base,
    user: process.env.POSTGRES_APP_USER || 'clm_app',
    password: process.env.POSTGRES_APP_PASSWORD,
  });
  await c.connect();
  const su = (await c.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user')).rows[0];
  if (su.rolsuper || su.rolbypassrls) problems.push('app role is superuser or BYPASSRLS: isolation cannot work');

  const [tenantA] = tenants;
  // A second tenant id: a real one if present, else a random uuid (RLS is checked before the FK).
  const tenantB = tenants[1] || require('crypto').randomUUID();
  for (const table of tables) {
    await c.query('BEGIN');
    try {
      const none = await c.query(`SELECT count(*)::int n FROM ${table}`);
      if (none.rows[0].n !== 0) problems.push(`${table}: ${none.rows[0].n} rows visible with no tenant context`);

      if (tenantA) {
        await c.query("SELECT set_config('app.tenant_id', $1, true)", [tenantA]);
        const foreign = await c.query(`SELECT count(*)::int n FROM ${table} WHERE tenant_id <> $1`, [tenantA]);
        if (foreign.rows[0].n !== 0) problems.push(`${table}: tenant A sees ${foreign.rows[0].n} rows of other tenants`);
      }
    } catch (err) {
      problems.push(`${table}: ${err.message}`);
    } finally {
      await c.query('ROLLBACK');
    }
  }

  // Writing a row for another tenant must be refused (WITH CHECK).
  if (tenantA) {
    await c.query('BEGIN');
    try {
      await c.query("SELECT set_config('app.tenant_id', $1, true)", [tenantA]);
      await c.query(
        `INSERT INTO verified_domains (tenant_id, domain, verification_token) VALUES ($1, 'rls-check.invalid', 'x')`,
        [tenantB],
      );
      problems.push('verified_domains: tenant A could insert a row for tenant B');
    } catch (err) {
      if (!/row-level security/i.test(err.message)) problems.push(`cross-tenant insert failed unexpectedly: ${err.message}`);
    } finally {
      await c.query('ROLLBACK');
    }
  }
  await c.end();
}

(async () => {
  const { tables, tenants } = await catalogCheck();
  await behaviourCheck(tables, tenants);
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):\n - ${problems.join('\n - ')}`);
    process.exit(1);
  }
  console.log(`\nTenant isolation OK on ${tables.length} tables.`);
})().catch(err => { console.error(err.message); process.exit(1); });
