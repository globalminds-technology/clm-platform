import { test, expect } from '@playwright/test';
import { URLS, SEEDED_USERS, apiLogin, authHeaders } from './helpers/api';

// Phases 6–7 without live AWS or Windows hosts: billing access rules, marketplace
// onboarding guards, the security event log, anomaly alerts and SIEM settings.
test.describe.serial('Suite 6: Billing (AWS Marketplace) and security operations', () => {
  const ts = Date.now();
  let superAdmin = '';
  let admin = '';
  let readOnly = '';
  let auditor = '';

  test.beforeAll(async ({ request }) => {
    superAdmin = (await apiLogin(request, SEEDED_USERS.superAdmin.email, SEEDED_USERS.superAdmin.password)).accessToken;
    admin = (await apiLogin(request, SEEDED_USERS.tenantAdmin.email, SEEDED_USERS.tenantAdmin.password)).accessToken;
    readOnly = (await apiLogin(request, SEEDED_USERS.readOnly.email, SEEDED_USERS.readOnly.password)).accessToken;
    auditor = (await apiLogin(request, SEEDED_USERS.auditor.email, SEEDED_USERS.auditor.password)).accessToken;
  });

  test('BILL-01: tenant billing view and owner marketplace console are permission-gated', async ({ request }) => {
    const mine = await request.get(`${URLS.api}/account/billing`, { headers: authHeaders(admin) });
    expect(mine.status()).toBe(200);
    const view = await mine.json();
    expect(view).toHaveProperty('tier');
    expect(Array.isArray(view.changeRequests)).toBe(true);

    expect((await request.get(`${URLS.api}/account/billing`, { headers: authHeaders(readOnly) })).status()).toBe(403);
    expect((await request.get(`${URLS.api}/admin/marketplace`, { headers: authHeaders(admin) })).status()).toBe(403);
    const owner = await request.get(`${URLS.api}/admin/marketplace`, { headers: authHeaders(superAdmin) });
    expect(owner.status()).toBe(200);
    expect(Array.isArray((await owner.json()).dimensions)).toBe(true);
  });

  test('BILL-02: change requests: one open per kind, withdrawable; auditors cannot request', async ({ request }) => {
    const body = { kind: 'TERM_CHANGE', term: 'YEARLY', message: `e2e ${ts}` };
    const first = await request.post(`${URLS.api}/account/billing/change-requests`, { headers: authHeaders(admin), data: body });
    expect(first.status()).toBe(201);
    const open = (await first.json()).changeRequests.find((r: any) => r.message === `e2e ${ts}`);
    expect(open?.status).toBe('OPEN');
    expect((await request.post(`${URLS.api}/account/billing/change-requests`, { headers: authHeaders(admin), data: body })).status()).toBe(409);
    expect((await request.post(`${URLS.api}/account/billing/change-requests`, { headers: authHeaders(auditor), data: body })).status()).toBe(403);
    const withdrawn = await request.delete(`${URLS.api}/account/billing/change-requests/${open.id}`, { headers: authHeaders(admin) });
    expect(withdrawn.status()).toBe(200);
  });

  test('BILL-03: marketplace onboarding rejects unknown tokens; event endpoints need AWS proof', async ({ request }) => {
    const info = await request.get(`${URLS.api}/marketplace/aws/onboarding?token=not-a-real-token-${ts}`);
    expect([400, 404]).toContain(info.status());
    const events = await request.post(`${URLS.api}/marketplace/aws/events`, { data: { source: 'aws.marketplace' } });
    expect([401, 403]).toContain(events.status());
    const sns = await request.post(`${URLS.api}/marketplace/aws/sns`, { data: '{"Type":"Notification"}', headers: { 'content-type': 'text/plain' } });
    expect(sns.status()).toBeGreaterThanOrEqual(400);
  });

  test('SEC-01: failed sign-ins are logged and a burst opens a brute-force alert', async ({ request }) => {
    const email = `e2e-attacker-${ts}@example.com`;
    for (let i = 0; i < 11; i++) {
      const r = await request.post(`${URLS.api}/auth/login`, { data: { email, password: 'wrong-password-123' }, headers: { 'x-forwarded-for': '198.51.100.77' } });
      expect(r.status()).toBe(401);
    }
    await expect
      .poll(async () => {
        const o = await (await request.get(`${URLS.api}/admin/security`, { headers: authHeaders(superAdmin) })).json();
        return o.alerts.find((a: any) => a.rule === 'BRUTE_FORCE_ACCOUNT' && a.title.includes(email))?.severity;
      })
      .toBe('HIGH');
    expect((await request.get(`${URLS.api}/admin/security`, { headers: authHeaders(admin) })).status()).toBe(403);
  });

  test('SEC-02: tenant log records sign-ins and denials, verifies, and exports CEF', async ({ request }) => {
    // A denial for this tenant's admin (owner-only route).
    expect((await request.get(`${URLS.api}/admin/security`, { headers: authHeaders(admin) })).status()).toBe(403);
    await expect
      .poll(async () => {
        const ev = await (await request.get(`${URLS.api}/security/events?limit=50`, { headers: authHeaders(admin) })).json();
        return ['LOGIN_SUCCEEDED', 'PERMISSION_DENIED'].every((t) => ev.some((e: any) => e.eventType === t));
      })
      .toBe(true);
    const v = await (await request.get(`${URLS.api}/security/events/verify`, { headers: authHeaders(auditor) })).json();
    expect(v.ok).toBe(true);
    expect(v.checked).toBeGreaterThan(0);
    const cef = await request.get(`${URLS.api}/security/events?format=cef&limit=5`, { headers: authHeaders(admin) });
    expect(cef.status()).toBe(200);
    expect((await cef.text()).startsWith('CEF:0|CertFlow|CLM|')).toBe(true);
    expect((await request.get(`${URLS.api}/security`, { headers: authHeaders(readOnly) })).status()).toBe(403);
  });

  test('SEC-03: SIEM webhook must be public HTTPS; alerts need SECURITY_MANAGE', async ({ request }) => {
    for (const url of ['http://example.com/hook', 'https://127.0.0.1/hook', 'https://10.1.2.3/hook', 'https://localhost/hook']) {
      const r = await request.put(`${URLS.api}/security/siem`, { headers: authHeaders(admin), data: { webhookUrl: url } });
      expect(r.status(), url).toBe(400);
    }
    expect((await request.put(`${URLS.api}/security/siem`, { headers: authHeaders(auditor), data: { minSeverity: 'HIGH' } })).status()).toBe(403);
    const patch = await request.patch(`${URLS.api}/security/alerts/00000000-0000-0000-0000-000000000001`, { headers: authHeaders(auditor), data: { status: 'RESOLVED' } });
    expect(patch.status()).toBe(403);
  });

  test('UI-SEC: Tenant Portal Account page shows SSO, users and Security; SaaS Controller refuses tenants', async ({ page }) => {
    await page.goto(URLS.tenantPortal);
    const signInTab = page.getByRole('button', { name: /sign in/i }).first();
    if (await signInTab.isVisible().catch(() => false)) await signInTab.click();
    await page.locator('input[type="email"]').first().fill(SEEDED_USERS.tenantAdmin.email);
    await page.locator('input[type="password"]').first().fill(SEEDED_USERS.tenantAdmin.password);
    await page.locator('form button[type="submit"]').first().click();
    await page.getByRole('button', { name: /^Account$/ }).first().click({ timeout: 15_000 });
    await page.getByRole('tab', { name: /Identity & SSO/ }).click();
    await expect(page.getByRole('heading', { name: /Identity/ }).first()).toBeVisible();
    await page.getByRole('tab', { name: /Users & Roles/ }).click();
    await expect(page.getByText(SEEDED_USERS.tenantAdmin.email).first()).toBeVisible();
    await page.getByRole('tab', { name: /^Security$/ }).click();
    await expect(page.getByText('SIEM forwarding')).toBeVisible();
    await expect(page.getByText('Recent security events')).toBeVisible();

    // The SaaS Controller is for platform staff only.
    await page.goto(URLS.saasController);
    await page.getByPlaceholder('operator@clm.platform').fill(SEEDED_USERS.tenantAdmin.email);
    await page.locator('input[type="password"]').fill(SEEDED_USERS.tenantAdmin.password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByText(/for platform staff/i).first()).toBeVisible();
  });
});
