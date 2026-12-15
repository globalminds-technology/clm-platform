import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { env } from '../support/env';
import { startApp, type TestApi } from '../support/app';
import { dropTenants, registerTenant, type TestTenant } from '../support/fixtures';
import { DATABASE_POOL, runtimeRoleStatement } from '../../src/shared/database/database.module';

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

  test('pooled connections run as the app role, not the privileged one', async () => {
    const pool = api.app.get<Pool>(DATABASE_POOL);
    const { rows } = await pool.query(
      `SELECT current_user AS role, session_user AS login, r.rolsuper OR r.rolbypassrls AS bypasses
         FROM pg_roles r WHERE r.rolname = current_user`,
    );
    assert.equal(rows[0].role, env('POSTGRES_APP_USER') || 'clm_app');
    assert.notEqual(rows[0].login, rows[0].role, 'connected as the privileged role, then switched');
    assert.equal(rows[0].bypasses, false);
  });

  test('a new tenant sees only its own users, substations and certificates', async () => {
    const res = await api.call('/account/overview', { token: fresh.token });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual(res.json.counts, { users: 1, ssoUsers: 0, substations: 0, certificates: 0, identityProviders: 0 });
  });

  test('the role switch rejects unsafe role names', () => {
    assert.throws(() => runtimeRoleStatement('clm_app"; DROP TABLE users; --'));
    assert.match(runtimeRoleStatement('clm_app'), /SET ROLE clm_app/);
  });
});
