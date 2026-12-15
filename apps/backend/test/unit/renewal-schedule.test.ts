import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renewalSchedule } from '../../src/modules/workflow/requests.service';

// Sunday 2026-12-13 10:00 UTC
const now = new Date('2026-12-13T10:00:00Z');
// The original install was Wednesday 2026-11-11 at 02:30 UTC.
const scheduled = { apply_mode: 'SCHEDULED', apply_at: '2026-11-11T02:30:00Z' };

test('AUTO and MANUAL renewals keep their mode', () => {
  assert.deepEqual(renewalSchedule({ apply_mode: 'AUTO' }, '2027-01-30T00:00:00Z', now), { applyMode: 'AUTO' });
  assert.deepEqual(renewalSchedule({ apply_mode: 'MANUAL' }, '2027-01-30T00:00:00Z', now), { applyMode: 'MANUAL' });
});

test('a scheduled renewal keeps the same weekday and time slot', () => {
  const r = renewalSchedule(scheduled, '2027-01-30T00:00:00Z', now);
  assert.deepEqual(r, { applyMode: 'SCHEDULED', applyAt: '2026-12-16T02:30:00.000Z' });
  assert.equal(new Date(r.applyAt!).getUTCDay(), 3, 'Wednesday');
});

test('falls back to the next daily slot when the weekly one is after the deadline', () => {
  // Expires 2026-12-15 12:00, so the deadline is 2026-12-14 12:00 (one day before).
  assert.deepEqual(renewalSchedule(scheduled, '2026-12-15T12:00:00Z', now), { applyMode: 'SCHEDULED', applyAt: '2026-12-14T02:30:00.000Z' });
});

test('installs at once when no slot fits before expiry', () => {
  assert.deepEqual(renewalSchedule(scheduled, '2026-12-14T06:00:00Z', now), { applyMode: 'AUTO' });
});

test('needs 15 minutes of lead time before a slot', () => {
  const at = { apply_mode: 'SCHEDULED', apply_at: '2026-11-08T10:10:00Z' }; // a Sunday, 10:10
  const r = renewalSchedule(at, '2027-03-01T00:00:00Z', now);
  assert.equal(r.applyAt, '2026-12-20T10:10:00.000Z', 'today 10:10 is too soon, so next Sunday');
});

test('a scheduled request without a valid time renews automatically', () => {
  assert.deepEqual(renewalSchedule({ apply_mode: 'SCHEDULED', apply_at: null }, '2027-01-30T00:00:00Z', now), { applyMode: 'AUTO' });
  assert.deepEqual(renewalSchedule({ apply_mode: 'SCHEDULED', apply_at: 'garbage' }, '2027-01-30T00:00:00Z', now), { applyMode: 'AUTO' });
});
