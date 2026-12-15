import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, type TestApi } from '../support/app';
import { dropTenants, login, registerTenant, type TestTenant } from '../support/fixtures';

/**
 * Tenant-owned main gateways: plan allowance and add-ons, staff approval, on-prem
 * self-setup with a one-time token, region rules, substation assignment and moves.
 */
describe('main gateways: dedicated and on-prem', () => {
  let api: TestApi;
  let t: TestTenant;
  let other: TestTenant;
  let staff: TestTenant;
  let staffToken = '';
  let onPremId = '';
  let dedicatedId = '';
  let substationId = '';

  before(async () => {
    api = await startApp();
    t = await registerTenant(api, 'mgw');
    other = await registerTenant(api, 'mgw-other');
    // A staff account: a throwaway tenant admin promoted to SAAS_OPERATOR.
    staff = await registerTenant(api, 'mgw-staff');
    await api.admin.query(`UPDATE users SET role = 'SAAS_OPERATOR' WHERE email = $1`, [staff.adminEmail]);
    const s = await login(api, staff.adminEmail, staff.password, 'saas');
    assert.equal(s.status, 200, JSON.stringify(s.json));
    staffToken = s.json.tokens.accessToken;
  });
  after(async () => {
    await dropTenants(api, [t?.id, other?.id, staff?.id].filter(Boolean));
    await api?.close();
  });

  test('a Community plan includes no owned main gateways', async () => {
    const r = await api.call('/main-gateways', { token: t.token });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.plan.included, 0);
    assert.equal(r.json.mainGateways.length, 0);
    assert.ok(r.json.regions.some((x: any) => x.code === 'ap-south-1'));
  });

  test('region is required and dedicated regions come from the list', async () => {
    const noRegion = await api.call('/main-gateways', { token: t.token, body: { name: 'x', hosting: 'ON_PREM', region: '' } });
    assert.equal(noRegion.status, 400);
    const bad = await api.call('/main-gateways', { token: t.token, body: { name: 'Mumbai hub', hosting: 'DEDICATED', region: 'mars-1' } });
    assert.equal(bad.status, 400);
  });

  test('beyond the plan an on-prem gateway is an add-on request waiting for staff', async () => {
    const r = await api.call('/main-gateways', { token: t.token, body: { name: 'Chennai hub', hosting: 'ON_PREM', region: 'Chennai DC' } });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.mainGateway.status, 'REQUESTED');
    assert.equal(r.json.mainGateway.isAddon, true);
    assert.equal(r.json.setup, null);
    onPremId = r.json.mainGateway.id;
    const early = await api.call(`/main-gateways/${onPremId}/setup-token`, { token: t.token, method: 'POST' });
    assert.equal(early.status, 400);
  });

  test('one main gateway per region', async () => {
    const r = await api.call('/main-gateways', { token: t.token, body: { name: 'Chennai 2', hosting: 'ON_PREM', region: 'chennai dc' } });
    assert.equal(r.status, 409, JSON.stringify(r.json));
  });

  test('another tenant cannot see it; a tenant cannot use the staff routes', async () => {
    const r = await api.call('/main-gateways', { token: other.token });
    assert.equal(r.json.mainGateways.length, 0);
    const a = await api.call(`/admin/main-gateways/${onPremId}/approve`, { token: t.token, body: {} });
    assert.equal(a.status, 403);
  });

  test('staff approval raises the limit; the tenant then sets it up with a one-time token', async () => {
    const list = await api.call('/admin/main-gateways?status=REQUESTED', { token: staffToken });
    assert.equal(list.status, 200, JSON.stringify(list.json));
    assert.ok(list.json.mainGateways.some((m: any) => m.id === onPremId && m.tenantName === t.name));

    const ok = await api.call(`/admin/main-gateways/${onPremId}/approve`, { token: staffToken, body: { note: 'add-on approved' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(ok.json.status, 'AWAITING_SETUP');
    const after = await api.call('/main-gateways', { token: t.token });
    assert.equal(after.json.plan.included, 1);

    const setup = await api.call(`/main-gateways/${onPremId}/setup-token`, { token: t.token, method: 'POST' });
    assert.equal(setup.status, 200, JSON.stringify(setup.json));
    assert.match(setup.json.token, /^clm_hub_/);
    assert.match(setup.json.installCommand, new RegExp(`HUB_MAIN_GATEWAY_ID=${onPremId}`));

    const http = await api.call('/ingress/main-gateways/register', { body: { setupToken: setup.json.token, publicUrl: 'http://hub.chennai.example' } });
    assert.equal(http.status, 400, 'plain http is refused');
    const reg = await api.call('/ingress/main-gateways/register', {
      body: { setupToken: setup.json.token, publicUrl: 'https://hub.chennai.example:8443', version: '2.1.0' },
    });
    assert.equal(reg.status, 200, JSON.stringify(reg.json));
    assert.equal(reg.json.status, 'ACTIVE');
    const again = await api.call('/ingress/main-gateways/register', {
      body: { setupToken: setup.json.token, publicUrl: 'https://evil.example' },
    });
    assert.equal(again.status, 401, 'a setup token works once');
  });

  test('region cannot be changed after creation', async () => {
    await assert.rejects(
      api.admin.query(`UPDATE main_gateways SET region = 'Bangalore DC' WHERE id = $1`, [onPremId]),
      /region cannot be changed/,
    );
  });

  test('a substation enrolled on it gets that hub in its install command', async () => {
    const r = await api.call('/gateways/enroll', {
      token: t.token,
      body: { name: 'web-01', targetTypesSupported: ['NGINX'], locationType: 'ON_PREM', mainGatewayId: onPremId },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.match(r.json.installCommand, /--hub https:\/\/hub\.chennai\.example:8443 /);
    substationId = r.json.gatewayId;
    const row = (await api.admin.query(`SELECT main_gateway_id FROM gateways WHERE id = $1`, [substationId])).rows[0];
    assert.equal(row.main_gateway_id, onPremId);
  });

  test('a main gateway with substations cannot be retired; moving them frees it', async () => {
    const blocked = await api.call(`/main-gateways/${onPremId}`, { token: t.token, method: 'DELETE' });
    assert.equal(blocked.status, 409, JSON.stringify(blocked.json));

    const mv = await api.call('/main-gateways/move-substation', { token: t.token, body: { substationId, mainGatewayId: null } });
    assert.equal(mv.status, 200, JSON.stringify(mv.json));
    assert.match(mv.json.enrollment.token, /^clm_enroll_/);
    assert.doesNotMatch(mv.json.enrollment.installCommand, /hub\.chennai\.example/);
    const row = (await api.admin.query(`SELECT main_gateway_id, client_cert_fingerprint FROM gateways WHERE id = $1`, [substationId])).rows[0];
    assert.equal(row.main_gateway_id, null);
    assert.equal(row.client_cert_fingerprint, null);

    const done = await api.call(`/main-gateways/${onPremId}`, { token: t.token, method: 'DELETE' });
    assert.equal(done.status, 200, JSON.stringify(done.json));
    assert.equal(done.json.status, 'DECOMMISSIONED');
  });

  test('dedicated: request, staff approve and provision, then active', async () => {
    const r = await api.call('/main-gateways', { token: t.token, body: { name: 'Mumbai hub', hosting: 'DEDICATED', region: 'ap-south-1' } });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    dedicatedId = r.json.mainGateway.id;
    assert.equal(r.json.mainGateway.status, 'REQUESTED');
    assert.equal(r.json.mainGateway.isAddon, false, 'the retired on-prem one freed the slot');

    const early = await api.call(`/admin/main-gateways/${dedicatedId}/activate`, { token: staffToken, body: { publicUrl: 'https://x.example' } });
    assert.equal(early.status, 400);
    const ap = await api.call(`/admin/main-gateways/${dedicatedId}/approve`, { token: staffToken, body: {} });
    assert.equal(ap.json.status, 'PROVISIONING');
    const act = await api.call(`/admin/main-gateways/${dedicatedId}/activate`, {
      token: staffToken,
      body: { publicUrl: 'https://mumbai.hub.certflow.example:8443' },
    });
    assert.equal(act.status, 200, JSON.stringify(act.json));
    assert.equal(act.json.status, 'ACTIVE');

    const mv = await api.call('/main-gateways/move-substation', { token: t.token, body: { substationId, mainGatewayId: dedicatedId } });
    assert.equal(mv.status, 200, JSON.stringify(mv.json));
    assert.match(mv.json.enrollment.installCommand, /--hub https:\/\/mumbai\.hub\.certflow\.example:8443 /);

    const audit = (
      await api.admin.query(
        `SELECT action FROM audit_logs WHERE tenant_id = $1 AND resource_type IN ('MAIN_GATEWAY') ORDER BY created_at`,
        [t.id],
      )
    ).rows.map((x: any) => x.action);
    for (const a of ['MAIN_GATEWAY_REQUESTED', 'MAIN_GATEWAY_APPROVED', 'MAIN_GATEWAY_ACTIVATED', 'MAIN_GATEWAY_DECOMMISSIONED']) {
      assert.ok(audit.includes(a), `audit has ${a}`);
    }
  });
});
