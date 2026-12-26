import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate, type KeyObject } from 'crypto';
import { X509Crl, X509CrlReason } from '@peculiar/x509';
import { makeCsr } from '../support/csr';
import { startApp, type TestApi } from '../support/app';
import { dropTenants, registerTenant, uniq, type TestTenant } from '../support/fixtures';

describe('renewal: internal CA issue, renew, revoke (CRL/OCSP)', () => {
  let api: TestApi;
  let t: TestTenant;
  let certId = '';

  before(async () => {
    api = await startApp();
    t = await registerTenant(api, 'renew');
    const created = await api.call('/certificates', {
      token: t.token,
      body: { domain: `app-${uniq()}.corp.internal`, keyAlgorithm: 'ECDSA_P256', validationMethod: 'MANUAL' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    certId = created.json.id;
  });
  after(async () => {
    await dropTenants(api, [t?.id].filter(Boolean));
    await api?.close();
  });

  let first: X509Certificate;

  const renew = (body: unknown = {}) => api.call(`/certificates/${certId}/renew`, { token: t.token, body });
  const detail = async () => (await api.call(`/certificates/${certId}`, { token: t.token })).json;
  const spki = (k: KeyObject) => k.export({ format: 'der', type: 'spki' }).toString('hex');

  test('without a CSR nothing is issued, and a wrong CSR is refused', async () => {
    const before = await detail();
    const none = await renew();
    assert.equal(none.status, 400);
    assert.match(JSON.stringify(none.json), /needs a CSR/);
    const wrong = await renew({ csrOverridePem: (await makeCsr(['other.corp.internal'])).pem });
    assert.equal(wrong.status, 400);
    assert.match(JSON.stringify(wrong.json), /must be the same as the certificate names/);
    const now = await detail();
    assert.equal(now.certificatePem ?? null, before.certificatePem ?? null);
    assert.equal(now.notAfter, before.notAfter);
    assert.equal(now.hasRenewalCsr, false);
  });

  let key: string;

  test('signs the CSR of the owner, so the certificate fits their key', async () => {
    const csr = await makeCsr([(await detail()).domain]);
    const ren = await renew({ csrOverridePem: csr.pem });
    assert.ok([200, 201].includes(ren.status), JSON.stringify(ren.json));
    const cert = await detail();
    first = new X509Certificate(cert.certificatePem);
    key = csr.spki;
    assert.equal(spki(first.publicKey), key);
    assert.equal(cert.keyAlgorithm, 'ECDSA_P256');
    assert.deepEqual([cert.hasRenewalCsr, cert.coverage.level, cert.coverage.attention], [true, 'HAND_OVER', null]);
    assert.ok(!JSON.stringify(cert).includes('CERTIFICATE REQUEST'));
    assert.match(first.subjectAltName || '', new RegExp(cert.domain.replace(/\./g, '\\.')));
    const days = (Date.parse(first.validTo) - Date.now()) / 86_400_000;
    assert.ok(days > 85 && days <= 91, `validity ${days.toFixed(1)} days`);
    assert.match(first.infoAccess || '', /OCSP - URI:.*\/pki\/[0-9a-f]{24}\/ocsp/);
    const list = (await api.call(`/certificate-requests/checklist/${certId}`, { token: t.token })).json;
    assert.deepEqual(list.items.map((i: any) => `${i.id}=${i.state}`), ['issuer=DONE', 'csr=DONE', 'install=PERSON']);
  });

  test('the next renewal repeats the saved CSR; a new CSR changes the key', async () => {
    assert.ok([200, 201].includes((await renew()).status));
    const again = new X509Certificate((await detail()).certificatePem);
    assert.notEqual(again.serialNumber, first.serialNumber);
    assert.equal(spki(again.publicKey), key);

    const csr = await makeCsr([(await detail()).domain]);
    assert.ok([200, 201].includes((await renew({ csrOverridePem: csr.pem })).status));
    first = new X509Certificate((await detail()).certificatePem);
    assert.equal(spki(first.publicKey), csr.spki);
    assert.notEqual(csr.spki, key);
  });

  test('the scheduler renews with a saved CSR, and only asks when there is none', async () => {
    const { LifecycleSchedulerService } = await import('../../src/modules/lifecycle-scheduler/lifecycle-scheduler.service');
    const scheduler = api.app.get(LifecycleSchedulerService, { strict: false }) as any;
    const run = (certificateId: string) => scheduler.renewCertificate({ data: { tenantId: t.id, certificateId }, retryCount: 0, retryLimit: 3 });
    const notices = async () => (await api.call('/notifications', { token: t.token })).json;
    const titles = async () => { const n = await notices(); return (n.items || n.data || n).map((x: any) => x.title) as string[]; };

    await run(certId);
    const renewed = new X509Certificate((await detail()).certificatePem);
    assert.notEqual(renewed.serialNumber, first.serialNumber);
    assert.equal(spki(renewed.publicKey), spki(first.publicKey));
    first = renewed;
    const { domain } = await detail();
    assert.ok((await titles()).includes(`Renewed, install it: ${domain}`));

    const bare = (await api.call('/certificates', { token: t.token, body: { domain: `bare-${uniq()}.corp.internal`, keyAlgorithm: 'ECDSA_P256', validationMethod: 'MANUAL' } })).json;
    await run(bare.id);
    await run(bare.id);
    const after = (await api.call(`/certificates/${bare.id}`, { token: t.token })).json;
    assert.deepEqual([after.status, after.notAfter, after.certificatePem ?? null], [bare.status, bare.notAfter, bare.certificatePem ?? null]);
    assert.equal((await titles()).filter(x => x === `Needs a CSR to renew: ${bare.domain}`).length, 1);
  });

  test('a certificate from a request without a substation is not asked for a CSR', async () => {
    const { CertificatesService } = await import('../../src/modules/certificates/certificates.service');
    const cloud = (await api.call('/certificates', { token: t.token, body: { domain: `cloud-${uniq()}.corp.internal`, keyAlgorithm: 'ECDSA_P256', validationMethod: 'MANUAL' } })).json;
    const c = await api.admin.connect();
    try {
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.is_system', 'true', true)");
      await c.query(`INSERT INTO certificate_requests (tenant_id, certificate_id, request_type, cert_type, common_name, issuer, status) VALUES ($1, $2, 'NEW', 'INTERNAL', $3, 'INTERNAL', 'ISSUED')`, [t.id, cloud.id, cloud.domain]);
      await c.query('COMMIT');
    } finally {
      c.release();
    }
    assert.equal(await (api.app.get(CertificatesService, { strict: false }) as any).directRenewalState(t.id, cloud.id), 'BY_HAND');
    const list = (await api.call(`/certificate-requests/checklist/${cloud.id}`, { token: t.token })).json;
    assert.deepEqual(list.items.map((i: any) => i.id), ['by-hand']);
  });

  test('revoking publishes it on the CRL', async () => {
    const rv = await api.call(`/certificates/${certId}/revoke`, { token: t.token, body: { reason: 'KEY_COMPROMISE' } });
    assert.ok([200, 201].includes(rv.status), JSON.stringify(rv.json));
    const cert = (await api.call(`/certificates/${certId}`, { token: t.token })).json;
    assert.equal(cert.status, 'REVOKED');
    assert.equal(cert.caRevocationStatus, 'PUBLISHED');

    const caId = /\/pki\/([0-9a-f]{24})\//.exec(first.infoAccess || '')![1];
    const crl = await fetch(`${api.base}/pki/${caId}/crl`);
    assert.equal(crl.status, 200);
    assert.equal(crl.headers.get('content-type'), 'application/pkix-crl');
    const list = new X509Crl(Buffer.from(await crl.arrayBuffer()));
    const norm = (hex: string) => hex.toLowerCase().replace(/^0+/, '');
    const entry = list.entries.find(e => norm(e.serialNumber) === norm(first.serialNumber));
    assert.ok(entry, `serial ${first.serialNumber} listed (CRL has ${list.entries.length})`);
    assert.equal(entry!.reason, X509CrlReason.keyCompromise);
    assert.equal((await fetch(`${api.base}/pki/000000000000000000000000/crl`)).status, 404);
  });

  test('a certificate cannot be renewed by another tenant', async () => {
    const other = await registerTenant(api, 'renew-other');
    try {
      assert.equal((await api.call(`/certificates/${certId}/renew`, { token: other.token, body: { validityDays: 30 } })).status, 404);
    } finally {
      await dropTenants(api, [other.id]);
    }
  });
});
