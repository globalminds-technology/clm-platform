import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HealthService } from '../../src/shared/health/health.service';
import { listMigrations, resolveMigrationsDir } from '../../src/shared/database/migrator';

const versions = listMigrations(resolveMigrationsDir()).map(m => ({ version: m.version }));
const pool = (query: () => Promise<unknown>) => ({ query }) as any;
const jobs = (enabled: boolean, isRunning: boolean) => ({ enabled, isRunning }) as any;

test('READY when the database answers and every migration is applied', async () => {
  const h = new HealthService(pool(async () => ({ rows: versions })), jobs(true, true));
  const r = await h.readiness();
  assert.equal(r.status, 'READY');
  assert.equal(r.database, 'UP');
  assert.equal(r.migrations, 'UP_TO_DATE');
  assert.equal(r.jobs, 'UP');
});

test('NOT_READY when the database is unreachable', async () => {
  const h = new HealthService(pool(async () => { throw new Error('ECONNREFUSED'); }), jobs(false, false));
  const r = await h.readiness();
  assert.equal(r.status, 'NOT_READY');
  assert.equal(r.database, 'DOWN');
});

test('NOT_READY when the schema is behind this build', async () => {
  const h = new HealthService(pool(async () => ({ rows: versions.slice(0, -1) })), jobs(false, false));
  const r = await h.readiness();
  assert.equal(r.status, 'NOT_READY');
  assert.equal(r.migrations, 'PENDING');
});

test('DEGRADED (still serving) when background jobs are enabled but stopped', async () => {
  const h = new HealthService(pool(async () => ({ rows: versions })), jobs(true, false));
  assert.equal((await h.readiness()).status, 'DEGRADED');
});

test('SSO: DISABLED without Keycloak, DEGRADED (still serving) when it is down', async () => {
  const ok = pool(async () => ({ rows: versions }));
  assert.equal((await new HealthService(ok, jobs(false, false)).readiness()).sso, 'DISABLED');
  const up = await new HealthService(ok, jobs(false, false), { status: async () => 'UP' } as any).readiness();
  assert.deepEqual([up.status, up.sso], ['READY', 'UP']);
  const down = await new HealthService(ok, jobs(false, false), { status: async () => 'DOWN' } as any).readiness();
  assert.deepEqual([down.status, down.sso], ['DEGRADED', 'DOWN']);
});

test('NOT_READY once shutdown starts, so the load balancer drains first', async () => {
  const h = new HealthService(pool(async () => ({ rows: versions })), jobs(false, false));
  delete process.env.SHUTDOWN_DRAIN_SECONDS;
  await h.beforeApplicationShutdown('SIGTERM');
  const r = await h.readiness();
  assert.equal(r.status, 'NOT_READY');
  assert.equal(r.shuttingDown, true);
});

test('a hung database check times out instead of hanging the probe', async () => {
  const h = new HealthService(pool(() => new Promise(() => undefined)), jobs(false, false));
  const started = Date.now();
  const r = await h.readiness();
  assert.equal(r.database, 'DOWN');
  assert.ok(Date.now() - started < 3500);
});
