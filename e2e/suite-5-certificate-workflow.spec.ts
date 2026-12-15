import { test, expect } from '@playwright/test';
import { URLS, SEEDED_USERS, apiLogin, authHeaders } from './helpers/api';

// Phase 3 workflow: products, policy, approvals inbox and the portal Requests page.
// The full DC+DR issue-and-deploy path needs two live Go substations and is covered by
// the substation end-to-end run; this suite covers what runs without them.
test.describe.serial('Suite 5: Certificate workflow (products, policy, approvals)', () => {
  const ts = Date.now();
  let admin = '';
  let devops = '';
  let security = '';
  let productId = '';

  test.beforeAll(async ({ request }) => {
    admin = (await apiLogin(request, SEEDED_USERS.tenantAdmin.email, SEEDED_USERS.tenantAdmin.password)).accessToken;
    devops = (await apiLogin(request, SEEDED_USERS.devopsEngineer.email, SEEDED_USERS.devopsEngineer.password)).accessToken;
    security = (await apiLogin(request, SEEDED_USERS.securityLead.email, SEEDED_USERS.securityLead.password)).accessToken;
  });

  test('WF-01: Tenant Admin creates a product with approvers and domains; others cannot', async ({ request }) => {
    const denied = await request.post(`${URLS.api}/products`, { headers: authHeaders(devops), data: { name: `x-${ts}` } });
    expect(denied.status()).toBe(403);

    const users = await (await request.get(`${URLS.api}/users`, { headers: authHeaders(admin) })).json();
    const sec = (users.data || users).find((u: any) => u.email === SEEDED_USERS.securityLead.email);
    const res = await request.post(`${URLS.api}/products`, {
      headers: authHeaders(admin),
      data: { name: `Payments ${ts}`, approvalsRequired: 1, members: [{ userId: sec.id, role: 'APPROVER' }], domains: [`pay-${ts}.acme.example`] },
    });
    expect(res.status(), await res.text()).toBe(201);
    const p = await res.json();
    productId = p.id;
    expect(p.autoApproveRenewals).toBe(true);
    expect(p.members[0].email).toBe(SEEDED_USERS.securityLead.email);
    expect(p.domains).toEqual([`pay-${ts}.acme.example`]);

    const dup = await request.post(`${URLS.api}/products`, { headers: authHeaders(admin), data: { name: `Payments ${ts}` } });
    expect(dup.status()).toBe(409);
    const badDomain = await request.patch(`${URLS.api}/products/${productId}`, { headers: authHeaders(admin), data: { domains: ['not a domain'] } });
    expect(badDomain.status()).toBe(400);
  });

  test('WF-02: Policy blocks bad requests with a reason per check', async ({ request }) => {
    const res = await request.post(`${URLS.api}/certificate-requests`, {
      headers: authHeaders(devops),
      data: { certType: 'SINGLE', commonName: `*.pay-${ts}.acme.example`, issuer: 'INTERNAL', applyMode: 'AUTO', placements: [{ label: 'DC', gatewayId: '00000000-0000-4000-8000-000000000000' }] },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    const failed = body.policy.checks.filter((c: any) => !c.passed).map((c: any) => c.name);
    expect(failed).toEqual(expect.arrayContaining(['Certificate type', 'Placements']));

    const noPlacement = await request.post(`${URLS.api}/certificate-requests`, {
      headers: authHeaders(devops),
      data: { certType: 'WILDCARD', commonName: `*.pay-${ts}.acme.example`, issuer: 'INTERNAL', applyMode: 'AUTO', placements: [] },
    });
    expect(noPlacement.status()).toBe(400);

    const badIssuer = await request.post(`${URLS.api}/certificate-requests`, {
      headers: authHeaders(devops),
      data: { certType: 'WILDCARD', commonName: `*.pay-${ts}.acme.example`, issuer: 'not-a-ca', applyMode: 'AUTO', placements: [{ label: 'DC', gatewayId: '00000000-0000-4000-8000-000000000000' }] },
    });
    expect(badIssuer.status()).toBe(400);
  });

  test('WF-03: Approval inbox is per user; read-only roles cannot submit', async ({ request }) => {
    const inbox = await request.get(`${URLS.api}/certificate-requests?inbox=true`, { headers: authHeaders(security) });
    expect(inbox.status()).toBe(200);
    for (const r of await inbox.json()) expect(r.requestedByEmail).not.toBe(SEEDED_USERS.securityLead.email);

    const ro = (await apiLogin(request, SEEDED_USERS.readOnly.email, SEEDED_USERS.readOnly.password)).accessToken;
    const submit = await request.post(`${URLS.api}/certificate-requests`, { headers: authHeaders(ro), data: {} });
    expect(submit.status()).toBe(403);
  });

  test('WF-04: Portal Requests page shows the inbox, products and request forms', async ({ page }) => {
    await page.goto(URLS.tenantPortal);
    const signInTab = page.getByRole('button', { name: /sign in/i }).first();
    if (await signInTab.isVisible().catch(() => false)) await signInTab.click();
    await page.locator('input[type="email"]').first().fill(SEEDED_USERS.tenantAdmin.email);
    await page.locator('input[type="password"]').first().fill(SEEDED_USERS.tenantAdmin.password);
    await page.locator('form button[type="submit"]').first().click();
    await page.getByText('Requests & Approvals').first().click({ timeout: 15_000 });
    await expect(page.getByTestId('approval-inbox')).toBeVisible();
    await page.getByRole('button', { name: 'Products & domains' }).click();
    await expect(page.getByTestId('products-panel').getByRole('cell', { name: `Payments ${ts}`, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'New request' }).click();
    await expect(page.getByTestId('new-request-form')).toBeVisible();
    await expect(page.getByTestId('placement-row')).toHaveCount(2);
    await page.getByRole('button', { name: 'Import' }).click();
    await expect(page.getByTestId('import-form')).toBeVisible();
  });

  test.afterAll(async ({ request }) => {
    if (productId) await request.delete(`${URLS.api}/products/${productId}`, { headers: authHeaders(admin) });
  });
});
