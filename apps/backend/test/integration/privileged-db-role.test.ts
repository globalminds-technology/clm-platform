import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { env } from '../support/env';
import { startApp, type TestApi } from '../support/app';
import { dropTenants, registerTenant, type TestTenant } from '../support/fixtures';
import { ConfigService } from '@nestjs/config';
import { DATABASE_POOL, beginAsAppRole } from '../../src/shared/database/database.module';
import { runMigrations } from '../../src/shared/database/migrator';
import { TenantContextService } from '../../src/shared/tenancy/tenant-context.service';

/**
 * Managed databases (Neon, RDS) often hand out an owner role that bypasses
 * Row-Level Security. Here DATABASE_URL names the local superuser, which
 * bypasses RLS too: the app must drop to the app role and still isolate tenants.
 */
describe('runtime role when DATABASE_URL names a role that bypasses RLS', () => {
  let api: TestApi;
  let other: TestTenant;
  let fresh: TestTenant;

  before(async () => {
    const user = env('POSTGRES_USER') || 'postgres';
    const pass = env('POSTGRES_PASSWORD') || '';
    const host = env('POSTGRES_HOST') || '127.0.0.1';
    const port = env('POSTGRES_PORT') || '5432';
    const db = env('POSTGRES_DB') || 'clm_db';
    process.env.DATABASE_URL = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}/${db}`;
    api = await startApp();
    other = await registerTenant(api, 'role-other');
    fresh = await registerTenant(api, 'role-fresh');
  });
  after(async () => {
    await dropTenants(api, [other?.id, fresh?.id].filter(Boolean) as string[]);
    await api?.close();
  });

  test('app transactions run as the app role; sessions are never switched (no leak behind a pooler)', async () => {
    const appRole = env('POSTGRES_APP_USER') || 'clm_app';
    const ctx = api.app.get(TenantContextService);
    const inTx = await ctx.withSystemContext(async c =>
      (await c.query(`SELECT current_user AS role, r.rolsuper OR r.rolbypassrls AS bypasses FROM pg_roles r WHERE r.rolname = current_user`)).rows[0],
    );
    assert.equal(inTx.role, appRole);
    assert.equal(inTx.bypasses, false);
    // A session-level SET ROLE would stay on the connection; behind PgBouncer that connection
    // is then handed to migrations or the job queue, which must not run as the app role.
    const pool = api.app.get<Pool>(DATABASE_POOL);
    const after = await pool.query('SELECT current_user AS role, session_user AS login');
    assert.equal(after.rows[0].role, after.rows[0].login);
  });

  test('a new tenant sees only its own users, substations and certificates', async () => {
    const res = await api.call('/account/overview', { token: fresh.token });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual(res.json.counts, { users: 1, ssoUsers: 0, substations: 0, certificates: 0, identityProviders: 0 });
  });

  test('behind a transaction pooler (no per-connection switch) transactions still run as the app role', async () => {
    // A pool with no connect handler stands in for a PgBouncer server connection that
    // never saw the session-level SET ROLE.
    const raw = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
    try {
      const appRole = env('POSTGRES_APP_USER') || 'clm_app';
      assert.notEqual((await raw.query('SELECT current_user AS r')).rows[0].r, appRole);
      const ctx = new TenantContextService(raw, new ConfigService({ POSTGRES_APP_USER: appRole }));
      assert.equal(await ctx.withTenantContext(fresh.id, async c => (await c.query('SELECT current_user AS r')).rows[0].r), appRole);
      assert.equal(await ctx.withSystemContext(async c => (await c.query('SELECT current_user AS r')).rows[0].r), appRole);
      const users = await ctx.withTenantContext(fresh.id, async c => (await c.query('SELECT count(*)::int AS n FROM users')).rows[0].n);
      assert.equal(users, 1);
      assert.equal((await raw.query('SELECT current_user AS r')).rows[0].r !== appRole, true, 'SET LOCAL ROLE ends with the transaction');
    } finally {
      await raw.end();
    }
  });

  test('the role switch rejects unsafe role names', () => {
    assert.throws(() => beginAsAppRole('clm_app; RESET ROLE'));
    assert.match(beginAsAppRole('clm_app'), /SET LOCAL ROLE clm_app/);
  });

  test('migrations run as the login role even if a pooled connection was left switched to the app role', async () => {
    // Behind PgBouncer a server connection can arrive with a role still set by its previous
    // user. Simulate that with a pool whose connections start as the app role.
    const appRole = env('POSTGRES_APP_USER') || 'clm_app';
    const dirty = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
    dirty.on('connect', c => {
      c.query(`SET ROLE ${appRole}`).catch(() => undefined);
    });
    try {
      assert.equal((await dirty.query('SELECT current_user AS r')).rows[0].r, appRole);
      const result = await runMigrations(dirty, { log: () => undefined }, { appRole });
      assert.equal(result.applied.length, 0);
    } finally {
      await dirty.end();
    }
  });
});
