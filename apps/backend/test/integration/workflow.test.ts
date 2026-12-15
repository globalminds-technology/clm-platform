import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, type TestApi } from '../support/app';
import { addUser, dropTenants, registerTenant, uniq, type TestTenant } from '../support/fixtures';

const NO_GATEWAY = '00000000-0000-4000-8000-000000000000';

describe('workflow: products, policy checks, approvals', () => {
  let api: TestApi;
  let t: TestTenant;
  let devops: Awaited<ReturnType<typeof addUser>>;
  let security: Awaited<ReturnType<typeof addUser>>;
  let readOnly: Awaited<ReturnType<typeof addUser>>;
  const id = uniq();
  let productId = '';

  before(async () => {
    api = await startApp();
    t = await registerTenant(api, 'wf');
    devops = await addUser(api, t, 'DEVOPS_ENGINEER');
    security = await addUser(api, t, 'SECURITY_LEAD');
    readOnly = await addUser(api, t, 'READ_ONLY');
  });
  after(async () => {
    await dropTenants(api, [t?.id].filter(Boolean));
    await api?.close();
  });

  test('only a tenant admin creates products; names are unique; domains are validated', async () => {
    assert.equal((await api.call('/products', { token: devops.token, body: { name: `x-${id}` } })).status, 403);
    const res = await api.call('/products', {
      token: t.token,
      body: { name: `Payments ${id}`, approvalsRequired: 1, members: [{ userId: security.id, role: 'APPROVER' }], domains: [`pay-${id}.acme.example`] },
    });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    productId = res.json.id;
    assert.equal(res.json.autoApproveRenewals, true, 'renewals skip approval by default');
    assert.equal(res.json.members[0].email, security.email);
    assert.deepEqual(res.json.domains, [`pay-${id}.acme.example`]);
    assert.equal((await api.call('/products', { token: t.token, body: { name: `Payments ${id}` } })).status, 409);
    assert.equal((await api.call(`/products/${productId}`, { method: 'PATCH', token: t.token, body: { domains: ['not a domain'] } })).status, 400);
  });

  test('policy refuses a bad request and names each failed check', async () => {
    const res = await api.call('/certificate-requests', {
      token: devops.token,
      body: { certType: 'SINGLE', commonName: `*.pay-${id}.acme.example`, issuer: 'INTERNAL', applyMode: 'AUTO', placements: [{ label: 'DC', gatewayId: NO_GATEWAY }] },
    });
    assert.equal(res.status, 400);
    const failed = res.json.policy.checks.filter((c: any) => !c.passed).map((c: any) => c.name);
    assert.ok(failed.includes('Certificate type'), failed.join());
    assert.ok(failed.includes('Placements'), failed.join());

    const noPlacement = await api.call('/certificate-requests', {
      token: devops.token,
      body: { certType: 'WILDCARD', commonName: `*.pay-${id}.acme.example`, issuer: 'INTERNAL', applyMode: 'AUTO', placements: [] },
    });
    assert.equal(noPlacement.status, 400);
  });

  test('read-only users cannot submit requests; the inbox never shows your own requests', async () => {
    assert.equal((await api.call('/certificate-requests', { token: readOnly.token, body: {} })).status, 403);
    const inbox = await api.call('/certificate-requests?inbox=true', { token: security.token });
    assert.equal(inbox.status, 200);
    for (const r of inbox.json) assert.notEqual(r.requestedByEmail, security.email);
  });

  test('a product is invisible to other tenants', async () => {
    const other = await registerTenant(api, 'wf-other');
    try {
      const list = await api.call('/products', { token: other.token });
      assert.equal(list.status, 200);
      assert.ok(!(list.json.data || list.json).some((p: any) => p.id === productId));
      assert.equal((await api.call(`/products/${productId}`, { method: 'PATCH', token: other.token, body: { name: 'stolen' } })).status, 404);
    } finally {
      await dropTenants(api, [other.id]);
    }
  });
});
