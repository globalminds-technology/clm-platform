import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCsr, spkiOf } from '../support/csr';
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

  test('no target: signs the CSR, tells the owner, and renews with the same key', async () => {
    const { PlacementsService } = await import('../../src/modules/workflow/placements.service');
    const { LifecycleSchedulerService } = await import('../../src/modules/lifecycle-scheduler/lifecycle-scheduler.service');
    const procure = (requestId: string) => (api.app.get(PlacementsService, { strict: false }) as any).procure(t.id, requestId);
    const name = `hold.pay-${id}.acme.example`;
    const csr = await makeCsr([name]);
    const body = { certType: 'SINGLE', commonName: name, issuer: 'INTERNAL', applyMode: 'AUTO', placements: [], csrPem: csr.pem };
    const wrong = await api.call('/certificate-requests', { token: devops.token, body: { ...body, commonName: `other.pay-${id}.acme.example` } });
    assert.equal(wrong.status, 400);

    const made = await api.call('/certificate-requests', { token: devops.token, body });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    assert.equal(made.json.status, 'PENDING_APPROVAL');
    const certId = made.json.certificateId;
    const cert = async () => (await api.call(`/certificates/${certId}`, { token: devops.token })).json;
    // The approval cannot be skipped by renewing it directly.
    assert.equal((await api.call(`/certificates/${certId}/renew`, { token: devops.token, body: { csrOverridePem: csr.pem } })).status, 400);

    assert.equal((await api.call(`/certificate-requests/${made.json.id}/approve`, { token: security.token, body: {} })).status < 300, true);
    await procure(made.json.id);
    const first = await cert();
    assert.equal(first.status, 'ACTIVE', JSON.stringify((await api.call(`/certificate-requests/${made.json.id}`, { token: devops.token })).json.errorMessage));
    assert.equal(spkiOf(first.certificatePem), csr.spki);
    assert.deepEqual([first.coverage.level, first.coverage.attention, first.renewsByRequest], ['HAND_OVER', null, true]);
    const list = (await api.call(`/certificate-requests/checklist/${certId}`, { token: devops.token })).json;
    assert.deepEqual(list.items.map((i: any) => `${i.id}=${i.state}`), ['issuer=DONE', 'csr=DONE', 'install=PERSON']);

    await (api.app.get(LifecycleSchedulerService, { strict: false }) as any).renewCertificate({ data: { tenantId: t.id, certificateId: certId }, retryCount: 0, retryLimit: 3 });
    const renewal = (await api.call('/certificate-requests', { token: devops.token })).json.find((r: any) => r.certificateId === certId && r.requestType === 'RENEWAL');
    assert.equal(renewal.status, 'APPROVED');
    await procure(renewal.id);
    const second = await cert();
    assert.notEqual(second.serialNumber, first.serialNumber);
    assert.equal(spkiOf(second.certificatePem), csr.spki);
    const notes = (await api.call('/notifications', { token: devops.token })).json;
    const titles = (notes.items || notes.data || notes).map((n: any) => n.title);
    assert.ok(titles.includes(`Issued, install it: ${name}`) && titles.includes(`Renewed, install it: ${name}`), titles.join());

    // An import without a target is only tracked, and never takes a key.
    const imp = { certificatePem: second.certificatePem, applyMode: 'AUTO', placements: [] };
    assert.equal((await api.call('/certificate-requests/import', { token: t.token, body: { ...imp, privateKeyPem: 'x' } })).status, 400);
    const tracked = await api.call('/certificate-requests/import', { token: t.token, body: imp });
    assert.equal(tracked.status, 201, JSON.stringify(tracked.json));
    assert.equal((await api.call(`/certificate-requests/${tracked.json.id}/approve`, { token: security.token, body: {} })).status < 300, true);
    await procure(tracked.json.id);
    const held = (await api.call(`/certificates/${tracked.json.certificateId}`, { token: t.token })).json;
    assert.deepEqual([held.status, held.coverage.level, held.coverage.attention, held.renewsByRequest], ['ACTIVE', 'WATCH', null, false]);
  });

  test('each CA is offered only for the targets it can serve', async () => {
    // Example keys, stored without checking them: nothing here calls AWS.
    const { CloudAccountsService } = await import('../../src/modules/cloud-accounts/cloud-accounts.service');
    const account = await (api.app.get(CloudAccountsService, { strict: false }) as any).create(
      t.id, { provider: 'AWS', name: 'aws', awsAccessKeyId: 'AKIAIOSFODNN7EXAMPLE', awsSecretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }, { verify: false },
    );
    const acm = await api.call('/ca-integrations', { token: t.token, body: { provider: 'AWS_ACM', name: 'ACM', credentials: { cloudAccountId: account.id, region: 'us-east-1' } } });
    assert.equal(acm.status, 201, JSON.stringify(acm.json));
    const issuers = (await api.call('/certificate-requests/issuers', { token: devops.token })).json;
    assert.deepEqual(issuers.map((i: any) => [i.id, i.targets]), [['INTERNAL', ['SUBSTATION', 'NONE']], [acm.json.id, ['CLOUD']]]);
    const ask = async (body: object) => {
      const r = (await api.call('/certificate-requests/checklist', { token: devops.token, body: { mode: 'NEW', names: ['a.corp.internal'], issuer: 'INTERNAL', applyMode: 'AUTO', placements: [], ...body } })).json;
      return [r.level, ...r.items.map((i: any) => `${i.id}=${i.state}`)].join(' ');
    };
    assert.equal(await ask({ target: 'NONE' }), 'HAND_OVER issuer=DONE csr=TODO install=PERSON');
    assert.equal(await ask({ target: 'NONE', hasCsr: true, issuer: acm.json.id }), 'HAND_OVER issuer=TODO csr=DONE dns=PERSON install=PERSON');
    assert.match(await ask({ target: 'CLOUD', issuer: acm.json.id }), /^WATCH issuer=DONE .*by-hand=PERSON attach=PERSON$/);
    assert.match(await ask({ target: 'CLOUD', issuer: undefined }), /^WATCH issuer=TODO/);
    assert.equal(await ask({ target: 'CLOUD', issuer: acm.json.id, names: [] }), 'WATCH issuer=DONE by-hand=PERSON attach=PERSON');
    assert.equal(await ask({ mode: 'IMPORT', target: 'NONE' }), 'WATCH');
    const csr = await makeCsr([`g.pay-${id}.acme.example`]);
    const refused = await api.call('/certificate-requests', { token: devops.token, body: { certType: 'SINGLE', commonName: `g.pay-${id}.acme.example`, issuer: acm.json.id, applyMode: 'AUTO', placements: [], csrPem: csr.pem } });
    assert.match(JSON.stringify(refused.json), /cannot sign your CSR/);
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
