import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate } from 'crypto';
import { X509Crl, X509CrlReason } from '@peculiar/x509';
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

  test('generate a key + CSR and issue from the tenant internal CA', async () => {
    const csr = await api.call(`/certificates/${certId}/generate-csr`, { token: t.token, body: { keyAlgorithm: 'ECDSA_P256' } });
    assert.ok([200, 201].includes(csr.status), JSON.stringify(csr.json));
    const ren = await api.call(`/certificates/${certId}/renew`, { token: t.token, body: { validityDays: 90 } });
    assert.ok([200, 201].includes(ren.status), JSON.stringify(ren.json));
    const cert = (await api.call(`/certificates/${certId}`, { token: t.token })).json;
    assert.ok(cert.certificatePem, 'certificate stored');
    first = new X509Certificate(cert.certificatePem);
    assert.match(first.subjectAltName || '', new RegExp(cert.domain.replace(/\./g, '\\.')));
    const days = (Date.parse(first.validTo) - Date.now()) / 86_400_000;
    assert.ok(days > 85 && days <= 91, `validity ${days.toFixed(1)} days`);
    assert.match(first.infoAccess || '', /OCSP - URI:.*\/pki\/[0-9a-f]{24}\/ocsp/);
  });

  test('renewing replaces the certificate with a new serial and key', async () => {
    const csr = await api.call(`/certificates/${certId}/generate-csr`, { token: t.token, body: { keyAlgorithm: 'ECDSA_P256' } });
    assert.ok([200, 201].includes(csr.status));
    const ren = await api.call(`/certificates/${certId}/renew`, { token: t.token, body: { validityDays: 30 } });
    assert.ok([200, 201].includes(ren.status), JSON.stringify(ren.json));
    const next = new X509Certificate((await api.call(`/certificates/${certId}`, { token: t.token })).json.certificatePem);
    assert.notEqual(next.serialNumber, first.serialNumber);
    assert.notEqual(next.publicKey.export({ format: 'der', type: 'spki' }).toString('hex'), first.publicKey.export({ format: 'der', type: 'spki' }).toString('hex'));
    first = next;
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
