import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertLevel } from '../../src/modules/lifecycle-scheduler/lifecycle-scheduler.service';
import { chatKind, isPrivateAddress, parseRecipients } from '../../src/shared/notify/webhooks';

test('alertLevel: milestones are the tenant threshold, then 14/7/3/1 days', () => {
  assert.equal(alertLevel(40, 30), null, 'outside the window: no alert yet');
  assert.equal(alertLevel(30, 30), 30);
  assert.equal(alertLevel(20, 30), 30);
  assert.equal(alertLevel(14, 30), 14);
  assert.equal(alertLevel(8, 30), 14);
  assert.equal(alertLevel(7, 30), 7);
  assert.equal(alertLevel(2, 30), 3);
  assert.equal(alertLevel(1, 30), 1);
  assert.equal(alertLevel(0, 30), 1, 'expiring today still alerts at the last milestone');
  assert.equal(alertLevel(-3, 30), 1, 'already expired');
});

test('alertLevel: a threshold below 14 does not add larger milestones', () => {
  assert.equal(alertLevel(10, 7), null);
  assert.equal(alertLevel(7, 7), 7);
  assert.equal(alertLevel(5, 7), 7);
  assert.equal(alertLevel(3, 7), 3);
  assert.equal(alertLevel(10, 10), 10);
});

test('parseRecipients: splits, lowercases, de-duplicates', () => {
  assert.deepEqual(parseRecipients(' Ops@Example.com; sec@example.com,ops@example.com '), ['ops@example.com', 'sec@example.com']);
  assert.deepEqual(parseRecipients(''), []);
  assert.deepEqual(parseRecipients(null), []);
});

test('parseRecipients: refuses bad addresses and more than 5', () => {
  assert.throws(() => parseRecipients('not-an-email'), /Invalid email address/);
  assert.throws(() => parseRecipients('a@b'), /Invalid email address/);
  assert.throws(() => parseRecipients('a1@x.io,a2@x.io,a3@x.io,a4@x.io,a5@x.io,a6@x.io'), /at most 5/);
});

test('chatKind: only Slack and Teams webhook hosts over https', () => {
  assert.equal(chatKind('https://hooks.slack.com/services/T/B/x'), 'SLACK');
  assert.equal(chatKind('https://acme.webhook.office.com/webhookb2/x'), 'TEAMS');
  assert.equal(chatKind('https://prod-01.westus.logic.azure.com/workflows/x'), 'TEAMS');
  assert.equal(chatKind('https://x.environment.api.powerplatform.com/x'), 'TEAMS');
  assert.equal(chatKind('http://hooks.slack.com/services/x'), null, 'plain http');
  assert.equal(chatKind('https://hooks.slack.com.evil.example/x'), null, 'look-alike host');
  assert.equal(chatKind('https://user:pw@hooks.slack.com/x'), null, 'credentials in URL');
  assert.equal(chatKind('https://hooks.slack.com:8443/x'), null, 'non-default port');
  assert.equal(chatKind('https://169.254.169.254/latest/meta-data'), null);
  assert.equal(chatKind('nonsense'), null);
});

test('isPrivateAddress: blocks internal ranges, allows public ones', () => {
  for (const ip of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '52.1.2.3', '2606:4700::1111']) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});
