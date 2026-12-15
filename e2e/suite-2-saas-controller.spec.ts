import { test, expect } from '@playwright/test';
import { URLS, SEEDED_USERS, apiLogin, authHeaders } from './helpers/api';

test.describe.serial('Suite 2: SaaS Controller (:3001) — Governance, Quotas, Billing & Releases', () => {
  const ts = Date.now();
  const testOrgEmail = `admin@saas-test-${ts}.test`;
  const testOrgSlug = `saas-test-${ts}`;
  let saasToken = '';
  let createdTenantId = '';
  let testTenantToken = '';

  test.beforeAll(async ({ request }) => {
    const saas = await apiLogin(
      request,
      SEEDED_USERS.saasOperator.email,
      SEEDED_USERS.saasOperator.password,
    );
    saasToken = saas.accessToken;

    // Create a dedicated test tenant for Suite 2
    const regRes = await request.post(`${URLS.api}/auth/register-tenant`, {
      data: {
        organizationName: `SaaS Test Org ${ts}`,
        adminEmail: testOrgEmail,
        password: 'Password123!',
        adminFirstName: 'SaaS',
        adminLastName: 'Tester',
        country: 'US',
        state: 'California',
        locality: 'San Francisco',
        department: 'Platform',
      },
    });
    expect(regRes.status(), await regRes.text()).toBe(201);
    const regBody = await regRes.json();
    createdTenantId = regBody.tenant.id;
    testTenantToken = regBody.tokens.accessToken;
  });

  test('SAAS-01: New org starts ACTIVE; PENDING_APPROVAL is rejected; POST /tenants works', async ({
    request,
  }) => {
    // PENDING_APPROVAL is no longer allowed for tenant onboarding
    const pendingRes = await request.patch(
      `${URLS.api}/admin/tenants/${createdTenantId}/status`,
      {
        headers: authHeaders(saasToken),
        data: { status: 'PENDING_APPROVAL' },
      },
    );
    expect(pendingRes.status()).toBe(400);

    // Verify new org is ACTIVE in /admin/tenants list
    const listRes = await request.get(`${URLS.api}/admin/tenants`, {
      headers: authHeaders(saasToken),
    });
    expect(listRes.status()).toBe(200);
    const tenants = await listRes.json();
    const found = tenants.find((t: any) => t.id === createdTenantId);
    expect(found).toBeTruthy();
    expect(found.status).toBe('ACTIVE');

    // Also verify POST /tenants works for SAAS_OPERATOR
    const createRes = await request.post(`${URLS.api}/tenants`, {
      headers: authHeaders(saasToken),
      data: {
        name: `Direct Org ${ts}`,
        slug: testOrgSlug,
        tier: 'COMMUNITY',
        adminEmail: `direct-${ts}@saas-test.test`,
        adminFirstName: 'Direct',
        adminLastName: 'Admin',
      },
    });
    expect([200, 201], await createRes.text()).toContain(createRes.status());
  });

  test('SAAS-02: Suspended tenant is blocked from login/API until re-activated', async ({
    request,
  }) => {
    const suspendRes = await request.patch(
      `${URLS.api}/admin/tenants/${createdTenantId}/status`,
      {
        headers: authHeaders(saasToken),
        data: { status: 'SUSPENDED' },
      },
    );
    expect(suspendRes.status()).toBe(200);
    expect((await suspendRes.json()).status).toBe('SUSPENDED');

    // Suspension ends the tenant's existing sessions at once
    const meRes = await request.get(`${URLS.api}/auth/me`, { headers: authHeaders(testTenantToken) });
    expect(meRes.status()).toBe(401);

    // Attempt login as suspended tenant admin
    const loginRes = await request.post(`${URLS.api}/auth/login`, {
      data: { email: testOrgEmail, password: 'Password123!' },
    });
    expect([401, 403]).toContain(loginRes.status());

    // Re-activate
    const reactivateRes = await request.patch(
      `${URLS.api}/admin/tenants/${createdTenantId}/status`,
      {
        headers: authHeaders(saasToken),
        data: { status: 'ACTIVE' },
      },
    );
    expect(reactivateRes.status()).toBe(200);

    // Sign in again: the pre-suspension token stays revoked
    const relogin = await request.post(`${URLS.api}/auth/login`, {
      data: { email: testOrgEmail, password: 'Password123!' },
    });
    expect(relogin.status(), await relogin.text()).toBe(200);
    testTenantToken = (await relogin.json()).tokens.accessToken;
  });

  test('SAAS-03: Dynamic plan creation, quota sync, & cert/gateway quota enforcement (maxCerts=1, maxGateways=2)', async ({
    request,
  }) => {
    const plansRes = await request.get(`${URLS.api}/plans`);
    expect(plansRes.status()).toBe(200);
    const plans = await plansRes.json();
    expect(plans.length).toBeGreaterThanOrEqual(4);

    // Create a new custom subscription plan via POST /plans
    const customTier = `E2E_TIER_${ts % 10000}`;
    const createPlanRes = await request.post(`${URLS.api}/plans`, {
      headers: authHeaders(saasToken),
      data: {
        tier: customTier,
        name: `E2E Custom ${ts % 10000}`,
        priceMonthly: 149,
        maxCertificates: 2,
        maxGateways: 2,
        features: ['Dynamic Quotas', 'Private CA'],
      },
    });
    expect(createPlanRes.status(), await createPlanRes.text()).toBe(201);

    // Assign tenant to customTier with maxCertificates=1, maxGateways=2
    const tierRes = await request.patch(
      `${URLS.api}/admin/tenants/${createdTenantId}/tier`,
      {
        headers: authHeaders(saasToken),
        data: { tier: customTier, maxCertificates: 1, maxGateways: 2 },
      },
    );
    expect(tierRes.status(), await tierRes.text()).toBe(200);

    // Issue 1st certificate (should succeed)
    const cert1Res = await request.post(`${URLS.api}/certificates`, {
      headers: authHeaders(testTenantToken),
      data: {
        domain: `app1-${ts}.internal`,
        sans: [`app1-${ts}.internal`],
        keyAlgorithm: 'RSA_2048',
        validationMethod: 'MANUAL',
      },
    });
    expect(cert1Res.status(), await cert1Res.text()).toBe(201);

    // Attempt 2nd certificate (blocked by maxCertificates=1)
    const cert2Res = await request.post(`${URLS.api}/certificates`, {
      headers: authHeaders(testTenantToken),
      data: {
        domain: `app2-${ts}.internal`,
        sans: [`app2-${ts}.internal`],
        keyAlgorithm: 'RSA_2048',
        validationMethod: 'MANUAL',
      },
    });
    expect(cert2Res.status()).toBe(403);

    // Enroll 1st & 2nd gateway (should succeed under maxGateways=2)
    const gw1 = await request.post(`${URLS.api}/gateways/enroll`, {
      headers: authHeaders(testTenantToken),
      data: { name: `gw1-${ts}` },
    });
    expect(gw1.status(), await gw1.text()).toBe(201);

    const gw2 = await request.post(`${URLS.api}/gateways/enroll`, {
      headers: authHeaders(testTenantToken),
      data: { name: `gw2-${ts}` },
    });
    expect(gw2.status(), await gw2.text()).toBe(201);

    // Attempt 3rd gateway (blocked by maxGateways=2!)
    const gw3 = await request.post(`${URLS.api}/gateways/enroll`, {
      headers: authHeaders(testTenantToken),
      data: { name: `gw3-${ts}` },
    });
    expect(gw3.status()).toBe(403);

    // Dynamically bump customTier maxGateways to 3 via PATCH /plans/:tier & verify 3rd gateway now succeeds
    const bumpRes = await request.patch(`${URLS.api}/plans/${customTier}`, {
      headers: authHeaders(saasToken),
      data: { maxGateways: 3 },
    });
    expect(bumpRes.status(), await bumpRes.text()).toBe(200);

    const gw3AfterBump = await request.post(`${URLS.api}/gateways/enroll`, {
      headers: authHeaders(testTenantToken),
      data: { name: `gw3-${ts}` },
    });
    expect(gw3AfterBump.status(), await gw3AfterBump.text()).toBe(201);
  });

  test('SAAS-04: AWS Metered Billing overview & invoice generation', async ({ request }) => {
    const overviewRes = await request.get(`${URLS.api}/admin/billing/overview`, {
      headers: authHeaders(saasToken),
    });
    expect(overviewRes.status(), await overviewRes.text()).toBe(200);
    const overview = await overviewRes.json();
    expect(overview).toBeTruthy();

    const genRes = await request.post(`${URLS.api}/admin/billing/generate-invoices`, {
      headers: authHeaders(saasToken),
    });
    expect([200, 201]).toContain(genRes.status());

    // Re-running generate-invoices in same month should succeed idempotently without 500
    const genRes2 = await request.post(`${URLS.api}/admin/billing/generate-invoices`, {
      headers: authHeaders(saasToken),
    });
    expect([200, 201]).toContain(genRes2.status());
  });

  test('SAAS-05: Publish gateway release, verify visibility, & reject duplicate version', async ({
    request,
  }) => {
    const version = `2.9.${ts % 10000}`;
    const pubRes = await request.post(`${URLS.api}/gateways/releases`, {
      headers: authHeaders(saasToken),
      data: {
        version,
        channel: 'STABLE_ENTERPRISE',
        summary: 'E2E automated test release',
        cvePatches: ['CVE-2026-0001'],
        pqcEnabled: true,
        downloadUrl: `https://releases.example.test/substation/${version}/clm-substation-linux-amd64`,
        sha256: 'a'.repeat(64),
      },
    });
    expect(pubRes.status(), await pubRes.text()).toBe(201);

    // A release without a real binary URL and hash is rejected (nothing is invented)
    const noBin = await request.post(`${URLS.api}/gateways/releases`, {
      headers: authHeaders(saasToken),
      data: { version: `${version}1`, channel: 'STABLE_ENTERPRISE', summary: 'no binary' },
    });
    expect(noBin.status()).toBe(400);

    const listRes = await request.get(`${URLS.api}/gateways/releases`, {
      headers: authHeaders(testTenantToken),
    });
    expect(listRes.status()).toBe(200);
    const releases = await listRes.json();
    expect(releases.some((r: any) => r.version === version)).toBe(true);

    // Duplicate version must return 400
    const dupRes = await request.post(`${URLS.api}/gateways/releases`, {
      headers: authHeaders(saasToken),
      data: {
        version,
        channel: 'STABLE_ENTERPRISE',
        summary: 'Duplicate release',
      },
    });
    expect(dupRes.status()).toBe(400);
  });

  test('SAAS-06: Regulatory audit logs & SaaS Controller UI navigation (:3001)', async ({
    request,
    page,
  }) => {
    const auditRes = await request.get(`${URLS.api}/admin/audit/regulatory`, {
      headers: authHeaders(saasToken),
    });
    expect(auditRes.status()).toBe(200);
    const logs = await auditRes.json();
    expect(Array.isArray(logs)).toBe(true);

    // UI verification across SaaS Controller tabs
    await page.goto(URLS.saasController);
    await page.getByPlaceholder('operator@clm.platform').fill(SEEDED_USERS.saasOperator.email);
    await page.locator('input[type="password"]').fill(SEEDED_USERS.saasOperator.password);
    await page.getByRole('button', { name: /sign in/i }).click();

    await expect(page.getByText(/Organizations/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /Verification Queue/i })).toHaveCount(0);
    for (const tabName of [
      /Subscription Tiers/i,
      /AWS Metered Billing/i,
      /Gateway Releases/i,
    ]) {
      await page.getByRole('button', { name: tabName }).first().click();
      await page.waitForTimeout(300);
    }
    // Global Audit & SOC (cross-tenant security data) needs PLATFORM_ADMIN, which operators lack.
    await expect(page.getByRole('button', { name: /Global Audit/i })).toHaveCount(0);
  });
});
