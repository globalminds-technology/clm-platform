import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { startApp, type TestApi } from '../support/app';
import { dropTenants, registerTenant, uniq, type TestTenant } from '../support/fixtures';
import { DATABASE_POOL } from '../../src/shared/database/database.module';

describe('tenant isolation (Row-Level Security)', () => {
  let api: TestApi;
  let a: TestTenant;
  let b: TestTenant;
  let certA = '';
  let appPool: Pool;

  before(async () => {
    api = await startApp();
    a = await registerTenant(api, 'rls-a');
    b = await registerTenant(api, 'rls-b');
    const created = await api.call('/certificates', {
      token: a.token,
      body: { domain: `rls-${uniq()}.corp.internal`, keyAlgorithm: 'RSA_2048', validationMethod: 'MANUAL' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    certA = created.json.id;
    appPool = api.app.get<Pool>(DATABASE_POOL);
  });
  after(async () => {
    await dropTenants(api, [a?.id, b?.id].filter(Boolean));
    await api?.close();
  });

  test('API: another tenant cannot list, read, change or delete the certificate', async () => {
    const list = await api.call('/certificates', { token: b.token });
    assert.equal(list.status, 200);
    const rows = list.json.data || list.json.items || list.json;
    assert.ok(Array.isArray(rows));
    assert.ok(!rows.some((c: any) => c.id === certA));
    assert.equal((await api.call(`/certificates/${certA}`, { token: b.token })).status, 404);
    assert.equal((await api.call(`/certificates/${certA}/revoke`, { token: b.token, body: { reason: 'SUPERSEDED' } })).status, 404);
    assert.equal((await api.call(`/certificates/${certA}`, { method: 'DELETE', token: b.token })).status, 404);
    assert.equal((await api.call(`/certificates/${certA}`, { token: a.token })).status, 200, 'the owner still sees it');
  });

  test('database: the app role sees only the tenant set in app.tenant_id', async () => {
    const as = async (tenantId: string | null, sql: string, params: unknown[] = []) => {
      const client = await appPool.connect();
      try {
        await client.query('BEGIN');
        if (tenantId) await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
        return (await client.query(sql, params)).rows;
      } finally {
        await client.query('ROLLBACK').catch(() => undefined);
        client.release();
      }
    };
    assert.equal((await as(a.id, 'SELECT id FROM certificates WHERE id = $1', [certA])).length, 1);
    assert.equal((await as(b.id, 'SELECT id FROM certificates WHERE id = $1', [certA])).length, 0);
    assert.equal((await as(null, 'SELECT id FROM certificates WHERE id = $1', [certA])).length, 0, 'no tenant set: nothing visible');
    const users = await as(b.id, 'SELECT DISTINCT tenant_id FROM users');
    assert.deepEqual(users.map(r => r.tenant_id), [b.id]);
  });

  test('database: the app role cannot write rows into another tenant', async () => {
    const client = await appPool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [b.id]);
      const upd = await client.query(`UPDATE certificates SET domain = 'hijacked.example' WHERE id = $1`, [certA]);
      assert.equal(upd.rowCount, 0);
      // Moving this tenant's own rows into another tenant violates the policy.
      await assert.rejects(client.query('UPDATE users SET tenant_id = $1 WHERE tenant_id = $2', [a.id, b.id]), /row-level security/);
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
  });

  test('database: the app role is not a superuser and cannot bypass RLS', async () => {
    const r = await appPool.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user');
    assert.deepEqual(r.rows[0], { rolsuper: false, rolbypassrls: false });
  });
});
