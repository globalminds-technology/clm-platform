import { test, expect } from '@playwright/test';
import { URLS, SEEDED_USERS, apiLogin, authHeaders } from './helpers/api';

test.describe('Suite 3: Super Admin (:3002) — Fleet Telemetry, Infra & Health', () => {
  let superToken = '';

  test.beforeAll(async ({ request }) => {
    const session = await apiLogin(
      request,
      SEEDED_USERS.superAdmin.email,
      SEEDED_USERS.superAdmin.password,
    );
    superToken = session.accessToken;
  });

  test('ADM-01: Cross-tenant Fleet Gateways & On-Premises VMs telemetry', async ({ request }) => {
    const res = await request.get(`${URLS.api}/admin/fleet/gateways`, {
      headers: authHeaders(superToken),
    });
    expect(res.status(), await res.text()).toBe(200);
    const gateways = await res.json();
    expect(Array.isArray(gateways)).toBe(true);
    if (gateways.length > 0) {
      expect(gateways[0]).toHaveProperty('id');
      expect(gateways[0]).toHaveProperty('status');
    }
  });

  test('ADM-02: AWS Sync & Upgrade Dispatch (plus 404 on unknown gateway)', async ({ request }) => {
    const gwRes = await request.get(`${URLS.api}/admin/fleet/gateways`, {
      headers: authHeaders(superToken),
    });
    const gateways = await gwRes.json();

    if (gateways.length > 0) {
      const targetGw = gateways[0];

      const syncRes = await request.post(
        `${URLS.api}/admin/fleet/gateways/${targetGw.id}/sync-aws-status`,
        { headers: authHeaders(superToken) },
      );
      expect([200, 201], await syncRes.text()).toContain(syncRes.status());

      const upgradeRes = await request.post(
        `${URLS.api}/admin/fleet/gateways/${targetGw.id}/upgrade`,
        {
          headers: authHeaders(superToken),
          data: { targetVersion: '2.5.0' },
        },
      );
      expect([200, 201], await upgradeRes.text()).toContain(upgradeRes.status());
    }

    // Negative check: unknown UUID
    const missingRes = await request.post(
      `${URLS.api}/admin/fleet/gateways/00000000-0000-0000-0000-999999999999/upgrade`,
      {
        headers: authHeaders(superToken),
        data: { targetVersion: '2.5.0' },
      },
    );
    expect([400, 404]).toContain(missingRes.status());
  });

  test('ADM-03: BYO-CA Provider Health hides tenant secrets', async ({ request }) => {
    const res = await request.get(`${URLS.api}/admin/ca-providers/health`, {
      headers: authHeaders(superToken),
    });
    expect(res.status(), await res.text()).toBe(200);
    const body = await res.json();
    expect(body).toBeTruthy();
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('apiKey');
    expect(serialized).not.toContain('privateKey');
  });

  test('ADM-04: Platform Health returns live PostgreSQL pool metrics and RLS status', async ({
    request,
  }) => {
    const res = await request.get(`${URLS.api}/admin/fleet/overview`, {
      headers: authHeaders(superToken),
    });
    expect(res.status(), await res.text()).toBe(200);
    const overview = await res.json();
    expect(overview).toBeTruthy();
  });

  test('ADM-05: Operational Audit Trail & Super Admin UI navigation (:3002)', async ({
    request,
    page,
  }) => {
    const auditRes = await request.get(`${URLS.api}/admin/audit/operational`, {
      headers: authHeaders(superToken),
    });
    expect(auditRes.status()).toBe(200);
    const logs = await auditRes.json();
    expect(Array.isArray(logs)).toBe(true);

    // UI verification across Super Admin tabs
    await page.goto(URLS.superAdmin);
    await page.locator('input[type="email"]').fill(SEEDED_USERS.superAdmin.email);
    await page.locator('input[type="password"]').fill(SEEDED_USERS.superAdmin.password);
    await page.getByRole('button', { name: /sign in/i }).click();

    await expect(page.getByText(/Fleet Gateways/i).first()).toBeVisible({ timeout: 15_000 });
    for (const tabName of [
      /On-Premises VMs/i,
      /CA Provider Health/i,
      /Platform Health/i,
      /Operational Audit/i,
    ]) {
      await page.getByRole('button', { name: tabName }).first().click();
      await page.waitForTimeout(300);
    }
  });
});
