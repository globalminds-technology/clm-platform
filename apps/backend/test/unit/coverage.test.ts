import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certificateCoverage, type CoverageFacts } from '../../src/modules/certificates/coverage';

const free = { applyMode: 'AUTO', costCents: 0, autoApprove: true };
const nginx = { profiles: ['NGINX'], missingGateway: false };
const cov = (f: Partial<CoverageFacts>) => {
  const c = certificateCoverage({ status: 'ACTIVE', trackingMode: 'MANAGED_GATEWAY', autoRenew: true, placements: nginx, request: free, ...f });
  return c && [c.level, c.attention, c.target];
};

test('installed and renewed through a request is fully automatic', () => {
  assert.deepEqual(cov({}), ['AUTOMATIC', null, 'SUBSTATION']);
  assert.deepEqual(cov({ request: { ...free, applyMode: 'SCHEDULED' } }), ['AUTOMATIC', null, 'SUBSTATION']);
});

test('manual apply and file-only profiles are handed over', () => {
  assert.deepEqual(cov({ request: { ...free, applyMode: 'MANUAL' } }), ['HAND_OVER', null, 'SUBSTATION']);
  assert.deepEqual(cov({ placements: { profiles: ['NGINX', 'FILE'], missingGateway: false } }), ['HAND_OVER', null, 'SUBSTATION']);
});

test('paid, unknown-cost and non-auto-approved renewals need approval', () => {
  for (const r of [{ costCents: 14900 }, { costCents: null }, { autoApprove: false }, { autoApprove: null }]) {
    assert.deepEqual(cov({ request: { ...free, ...r } }), ['AUTOMATIC', 'NEEDS_APPROVAL', 'SUBSTATION']);
  }
});

test('auto-renew off is only watched, whatever the tracking mode', () => {
  assert.deepEqual(cov({ autoRenew: false }), ['WATCH', null, 'SUBSTATION']);
  assert.deepEqual(cov({ trackingMode: 'MANAGED_CLOUD', autoRenew: false, placements: null, request: null }), ['WATCH', null, 'CLOUD']);
  assert.deepEqual(cov({ trackingMode: 'MONITORED' }), ['WATCH', null, 'EXTERNAL']);
});

test('auto-renew without a working renewal path needs setup', () => {
  // json_agg over no placements gives nulls
  assert.deepEqual(cov({ placements: { profiles: null, missingGateway: null } }), ['WATCH', 'NEEDS_SETUP', 'NONE']);
  assert.deepEqual(cov({ placements: { profiles: ['NGINX'], missingGateway: true } }), ['WATCH', 'NEEDS_SETUP', 'SUBSTATION']);
  assert.deepEqual(cov({ request: null }), ['WATCH', 'NEEDS_SETUP', 'SUBSTATION']);
});

test('ACME clients renew themselves; failed and revoked are told apart', () => {
  assert.deepEqual(cov({ trackingMode: 'ACME_CLIENT', autoRenew: false, placements: null, request: null }), ['AUTOMATIC', null, 'ACME_CLIENT']);
  assert.deepEqual(cov({ status: 'RENEWAL_FAILED' }), ['AUTOMATIC', 'RENEWAL_FAILED', 'SUBSTATION']);
  assert.equal(cov({ status: 'REVOKED' }), null);
});

test('a saved CSR makes a certificate without a substation renew and hand over', () => {
  const own = { placements: null, request: null, hasRenewalCsr: true };
  assert.deepEqual(cov(own), ['HAND_OVER', null, 'NONE']);
  assert.deepEqual(cov({ ...own, caProvider: 'DIGICERT' }), ['HAND_OVER', 'NEEDS_APPROVAL', 'NONE']);
  assert.deepEqual(cov({ ...own, status: 'RENEWAL_FAILED' }), ['HAND_OVER', 'RENEWAL_FAILED', 'NONE']);
  assert.deepEqual(cov({ ...own, autoRenew: false }), ['WATCH', null, 'NONE']);
});
