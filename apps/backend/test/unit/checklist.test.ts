import { test } from 'node:test';
import assert from 'node:assert/strict';
import { substationChecklist, type ChecklistFacts } from '../../src/modules/workflow/checklist';

const internal = { usable: true, cloudOnly: false, sendsKey: false, isPublic: false, isAcme: false };
const acme = { ...internal, isPublic: true, isAcme: true };
const web = { name: 'web-01', online: true, canReceiveKeys: true };
const states = (f: Partial<ChecklistFacts>) =>
  Object.fromEntries(
    substationChecklist({
      placements: [{ label: 'DC', profile: 'NGINX', substation: web }], issuer: internal, uncoveredNames: [], hasCloudAccount: false,
      applyMode: 'AUTO', renewalNeedsApproval: false, ...f,
    }).map(i => [i.id, i.state]),
  );

test('internal CA on an online substation has nothing left to do', () => {
  assert.deepEqual(states({}), { issuer: 'DONE', 'substation:DC': 'DONE' });
});

test('missing, removed and offline substations are to do', () => {
  assert.equal(states({ placements: [] }).placement, 'TODO');
  assert.equal(states({ placements: [{ label: 'DC', profile: 'NGINX', substation: null }] })['substation:DC'], 'TODO');
  assert.equal(states({ placements: [{ label: 'DC', profile: 'NGINX', substation: { ...web, online: false } }] })['substation:DC'], 'TODO');
});

test('a substation must be able to receive a key only when a key is sent to it', () => {
  const placements = [{ label: 'DC', profile: 'NGINX', substation: { ...web, canReceiveKeys: false } }];
  assert.equal(states({ placements })['key:DC'], undefined);
  assert.equal(states({ placements, issuer: undefined, importsKey: true })['key:DC'], 'TODO');
  assert.equal(states({ placements, issuer: { ...internal, sendsKey: true } })['key:DC'], 'TODO');
});

test('public CAs need the domain in a DNS account; only ACME fails without it', () => {
  const uncoveredNames = ['shop.example.com'];
  assert.equal(states({ issuer: acme }).dns, 'DONE');
  assert.equal(states({ issuer: acme, uncoveredNames }).dns, 'TODO');
  assert.equal(states({ issuer: acme, uncoveredNames, hasCloudAccount: true }).dns, 'PERSON');
  assert.equal(states({ issuer: { ...acme, isAcme: false }, uncoveredNames }).dns, 'PERSON');
});

test('unusable and cloud-only CAs are to do', () => {
  assert.equal(states({ issuer: { ...internal, usable: false } }).issuer, 'TODO');
  assert.equal(states({ issuer: { ...internal, cloudOnly: true } }).issuer, 'TODO');
});

test('the parts a person does are listed but do not count as missing', () => {
  const s = states({ applyMode: 'MANUAL', renewalNeedsApproval: true, placements: [{ label: 'DC', profile: 'FILE', substation: web }] });
  assert.deepEqual([s.approval, s.apply, s.files], ['PERSON', 'PERSON', 'PERSON']);
});
