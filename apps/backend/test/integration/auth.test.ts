import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, type TestApi } from '../support/app';
import { addUser, dropTenants, login, registerTenant, type TestTenant } from '../support/fixtures';

describe('auth: sessions, refresh rotation, revocation', () => {
  let api: TestApi;
  let tenant: TestTenant;

  before(async () => {
    api = await startApp();
    tenant = await registerTenant(api, 'auth');
  });
  after(async () => {
    await dropTenants(api, [tenant?.id].filter(Boolean));
    await api?.close();
  });

  test('health: liveness is up and readiness checks the database for real', async () => {
    assert.equal((await api.call('/health/liveness')).status, 200);
    const r = await api.call('/health/readiness');
    assert.equal(r.status, 200);
    assert.equal(r.json.database, 'UP');
    assert.equal(r.json.migrations, 'UP_TO_DATE');
    assert.equal(r.json.jobs, 'DISABLED');
    assert.equal(r.json.redis, undefined, 'no fake components');
  });

  test('protected routes need a token', async () => {
    assert.equal((await api.call('/auth/me')).status, 401);
    assert.equal((await api.call('/certificates')).status, 401);
    assert.equal((await api.call('/auth/me', { token: 'not.a.jwt' })).status, 401);
  });

  test('login: right password works, wrong password and unknown user get the same 401', async () => {
    const ok = await login(api, tenant.adminEmail, tenant.password);
    assert.equal(ok.status, 200);
    assert.ok(ok.json.tokens.accessToken);
    const me = await api.call('/auth/me', { token: ok.json.tokens.accessToken });
    assert.equal(me.status, 200);
    assert.equal((me.json.user || me.json).email, tenant.adminEmail);

    const wrong = await login(api, tenant.adminEmail, `${tenant.password}x`);
    const unknown = await login(api, `nobody-${Date.now()}@clm-test.example`, tenant.password);
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.json.message, unknown.json.message, 'does not reveal which emails exist');
  });

  test('refresh rotates the token; reusing an old one revokes the session', async () => {
    const s = await login(api, tenant.adminEmail, tenant.password);
    const first = s.json.tokens.refreshToken;
    const r1 = await api.call('/auth/refresh', { body: { refreshToken: first } });
    assert.equal(r1.status, 200);
    assert.ok(r1.json.accessToken);
    assert.match(r1.headers.get('set-cookie') || '', /clm_refresh_token=.*HttpOnly/i);
    const second = /clm_refresh_token=([^;]+)/.exec(r1.headers.get('set-cookie') || '')![1]!;
    assert.notEqual(second, first, 'a new refresh token each time');

    const reuse = await api.call('/auth/refresh', { body: { refreshToken: first } });
    assert.equal(reuse.status, 401, 'old token refused');
    const afterReuse = await api.call('/auth/refresh', { body: { refreshToken: decodeURIComponent(second) } });
    assert.equal(afterReuse.status, 401, 'theft detected: the whole session is ended');
    assert.equal((await api.call('/auth/me', { token: r1.json.accessToken })).status, 401, 'its access token stops working too');
  });

  test('each portal gets its own refresh cookie', async () => {
    const s = await login(api, tenant.adminEmail, tenant.password, 'saas');
    assert.match(s.headers.get('set-cookie') || '', /clm_refresh_token_saas=/);
  });

  test('logout ends the session on the server', async () => {
    const s = await login(api, tenant.adminEmail, tenant.password);
    const token = s.json.tokens.accessToken;
    assert.equal((await api.call('/auth/me', { token })).status, 200);
    const out = await api.call('/auth/logout', { body: { refreshToken: s.json.tokens.refreshToken } });
    assert.equal(out.status, 200);
    assert.equal((await api.call('/auth/me', { token })).status, 401);
    assert.equal((await api.call('/auth/refresh', { body: { refreshToken: s.json.tokens.refreshToken } })).status, 401);
  });

  test('suspending a user ends their sessions at once', async () => {
    const user = await addUser(api, tenant, 'AUDITOR');
    assert.equal((await api.call('/auth/me', { token: user.token })).status, 200);
    const sus = await api.call(`/users/${user.id}/status`, { method: 'PATCH', token: tenant.token, body: { status: 'SUSPENDED' } });
    assert.equal(sus.status, 200, JSON.stringify(sus.json));
    assert.equal((await api.call('/auth/me', { token: user.token })).status, 401);
    assert.ok([401, 403].includes((await login(api, user.email, user.password)).status), 'cannot sign in again');
  });

  test('roles: a read-only user cannot manage users', async () => {
    const ro = await addUser(api, tenant, 'READ_ONLY');
    const res = await api.call('/users', { token: ro.token, body: { email: `x-${Date.now()}@clm-test.example`, password: 'Abcdefg1!x', firstName: 'X', lastName: 'Y', role: 'AUDITOR' } });
    assert.equal(res.status, 403);
  });
});
