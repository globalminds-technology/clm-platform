import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, type TestApi } from '../support/app';
import { dropTenants, registerTenant, uniq, type TestTenant } from '../support/fixtures';

describe('coverage level on certificates', () => {
  let api: TestApi;
  let t: TestTenant;
  const run = uniq();

  before(async () => {
    api = await startApp();
    t = await registerTenant(api, 'coverage');
  });
  after(async () => {
    await dropTenants(api, [t?.id].filter(Boolean));
    await api?.close();
  });

  const create = async (name: string) => {
    const r = await api.call('/certificates', {
      token: t.token,
      body: { domain: `${name}-${run}.corp.internal`, keyAlgorithm: 'ECDSA_P256', validationMethod: 'MANUAL' },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json;
  };

  test('list, detail and updates all report the level from the real placements and requests', async () => {
    const bare = await create('bare');
    assert.deepEqual(bare.coverage, { level: 'WATCH', attention: 'NEEDS_SETUP', target: 'NONE' });

    const cert = await create('placed');
    const client = await api.admin.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.is_system', 'true', true)");
      const gw = (await client.query(`INSERT INTO gateways (tenant_id, name, hostname, ip_address, version) VALUES ($1, $2, $2, '127.0.0.1', 'test') RETURNING id`, [t.id, `gw-${run}`])).rows[0].id;
      const product = (await client.query(`INSERT INTO products (tenant_id, name) VALUES ($1, $2) RETURNING id`, [t.id, `p-${run}`])).rows[0].id;
      await client.query(`UPDATE certificates SET product_id = $2 WHERE id = $1`, [cert.id, product]);
      await client.query(`INSERT INTO certificate_placements (tenant_id, certificate_id, label, gateway_id) VALUES ($1, $2, 'WEB', $3)`, [t.id, cert.id, gw]);
      const request = `INSERT INTO certificate_requests (tenant_id, certificate_id, request_type, cert_type, common_name, issuer, product_id, status, estimated_cost_cents, apply_mode, created_at)
                       VALUES ($1, $2, $3, 'INTERNAL', $4, 'INTERNAL', $5, $6, $7, $8, NOW() - make_interval(days => $9))`;
      await client.query(request, [t.id, cert.id, 'NEW', cert.domain, product, 'ISSUED', 0, 'AUTO', 5]);
      // Newer, but not issued: the next renewal still copies the issued one.
      await client.query(request, [t.id, cert.id, 'RENEWAL', cert.domain, product, 'PENDING_APPROVAL', 9900, 'MANUAL', 1]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    const expected = { level: 'AUTOMATIC', attention: null, target: 'SUBSTATION' };
    assert.deepEqual((await api.call(`/certificates/${cert.id}`, { token: t.token })).json.coverage, expected);
    const list = await api.call('/certificates', { token: t.token });
    const rows = list.json.data || list.json;
    assert.deepEqual(rows.find((c: any) => c.id === cert.id).coverage, expected);
    assert.equal(rows.find((c: any) => c.id === bare.id).coverage.attention, 'NEEDS_SETUP');

    // The gateway row is a legacy agent, so the placement has no usable substation.
    const list1 = (await api.call(`/certificate-requests/checklist/${cert.id}`, { token: t.token })).json;
    assert.deepEqual([list1.level, ...list1.items.map((i: any) => `${i.id}=${i.state}`)], ['AUTOMATIC', 'issuer=DONE', 'substation:WEB=TODO']);
    const list2 = (await api.call(`/certificate-requests/checklist/${bare.id}`, { token: t.token })).json;
    assert.deepEqual([list2.level, ...list2.items.map((i: any) => `${i.id}=${i.state}`)], ['WATCH', 'csr=TODO']);

    const sys = await api.admin.connect();
    try {
      await sys.query('BEGIN');
      await sys.query("SELECT set_config('app.is_system', 'true', true)");
      await sys.query(`UPDATE certificates SET status = 'RENEWAL_FAILED' WHERE id = $1`, [cert.id]);
      await sys.query('COMMIT');
    } finally {
      sys.release();
    }
    const failed = (await api.call(`/certificate-requests/checklist/${cert.id}`, { token: t.token })).json;
    assert.deepEqual([failed.items[0].id, failed.items[0].state], ['failed', 'TODO']);

    // Another tenant cannot ask about it.
    const other = await registerTenant(api, 'coverage-other');
    try {
      assert.equal((await api.call(`/certificate-requests/checklist/${cert.id}`, { token: other.token })).status, 404);
    } finally {
      await dropTenants(api, [other.id]);
    }

    const revoked = await api.call(`/certificates/${cert.id}/revoke`, { token: t.token, body: { reason: 'SUPERSEDED' } });
    assert.ok([200, 201].includes(revoked.status), JSON.stringify(revoked.json));
    assert.equal(revoked.json.coverage, null);
  });

  test('a half-filled request gets a checklist, and a bad one is refused', async () => {
    const ask = (body: unknown) => api.call('/certificate-requests/checklist', { token: t.token, body });
    const base = { mode: 'NEW', names: [], issuer: 'INTERNAL', applyMode: 'MANUAL', placements: [{ label: 'DC', profile: 'NGINX' }] };
    const r = await ask(base);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual([r.json.level, ...r.json.items.map((i: any) => `${i.id}=${i.state}`)], ['HAND_OVER', 'issuer=DONE', 'substation:DC=TODO', 'apply=PERSON']);
    const gone = await ask({ ...base, issuer: '00000000-0000-4000-8000-000000000000' });
    assert.equal(gone.json.items[0].state, 'TODO');
    assert.equal((await ask({ ...base, mode: 'IMPORT' })).json.level, 'WATCH');
    assert.equal((await ask({ ...base, applyMode: 'NOPE' })).status, 400);
  });
});
