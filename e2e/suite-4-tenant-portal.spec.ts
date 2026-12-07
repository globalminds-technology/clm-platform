import { test, expect } from '@playwright/test';
import { URLS, SEEDED_USERS, apiLogin, authHeaders } from './helpers/api';

test.describe.serial('Suite 4: Tenant Portal (:3000) — Issuance, Domains, Gateways & Lifecycle', () => {
  const ts = Date.now();
  let tenantToken = '';
  let issuedCertId = '';
  let enrolledGwId = '';

  test.beforeAll(async ({ request }) => {
    const session = await apiLogin(
      request,
      SEEDED_USERS.tenantAdmin.email,
      SEEDED_USERS.tenantAdmin.password,
    );
    tenantToken = session.accessToken;
  });

  test('ISS-01: Issue Private CA certificate for .internal domain', async ({ request }) => {
    const domain = `api-${ts}.corp.internal`;
    const res = await request.post(`${URLS.api}/certificates`, {
      headers: authHeaders(tenantToken),
      data: {
        domain,
        sans: [domain],
        keyAlgorithm: 'RSA_2048',
        validationMethod: 'MANUAL',
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    const cert = await res.json();
    expect(cert.id).toBeTruthy();
    expect(cert.domain).toBe(domain);
    issuedCertId = cert.id;
  });

  test('DOM-01/02: External domain TLS + WHOIS inspect does not persist to inventory', async ({
    request,
  }) => {
    const beforeRes = await request.get(`${URLS.api}/certificates`, {
      headers: authHeaders(tenantToken),
    });
    const beforeCerts = await beforeRes.json();

    const inspectRes = await request.get(`${URLS.api}/domains/inspect?domain=example.com`, {
      headers: authHeaders(tenantToken),
    });
    expect(inspectRes.status(), await inspectRes.text()).toBe(200);
    const inspectBody = await inspectRes.json();
    expect(inspectBody.domain).toBe('example.com');
    expect(inspectBody.tls || inspectBody.whois || inspectBody.certificate).toBeTruthy();

    // Confirm example.com was NOT auto-persisted into managed certificates
    const afterRes = await request.get(`${URLS.api}/certificates`, {
      headers: authHeaders(tenantToken),
    });
    const afterCerts = await afterRes.json();
    expect(afterCerts.length).toBe(beforeCerts.length);

    // Invalid domain should fail gracefully without 500
    const badRes = await request.get(
      `${URLS.api}/domains/inspect?domain=nonexistent-invalid-xyz-${ts}.invalid`,
      { headers: authHeaders(tenantToken) },
    );
    expect(badRes.status()).toBeLessThan(500);
  });

  test('DOM-03: External domain ownership proof gate stays PENDING when DNS TXT is missing', async ({
    request,
  }) => {
    const testDomain = `unverified-${ts}.example.com`;
    const startRes = await request.post(`${URLS.api}/domains/verify/start`, {
      headers: authHeaders(tenantToken),
      data: { domain: testDomain, method: 'DNS_TXT' },
    });
    expect([200, 201], await startRes.text()).toContain(startRes.status());
    const startBody = await startRes.json();
    expect(startBody.status).toBe('PENDING');
    expect(startBody.verificationToken).toBeTruthy();

    const checkRes = await request.post(`${URLS.api}/domains/verify/check`, {
      headers: authHeaders(tenantToken),
      data: { domain: testDomain },
    });
    // Either returns { verified: false, status: 'PENDING' } or 400/422
    expect(checkRes.status()).toBeLessThan(500);
    if (checkRes.status() === 200 || checkRes.status() === 201) {
      const checkBody = await checkRes.json();
      expect(checkBody.status).not.toBe('VERIFIED');
    }
  });

  test('GW-01/02/03: Enroll gateway, run VPC scan, and trigger upgrade', async ({ request }) => {
    const enrollRes = await request.post(`${URLS.api}/gateways/enroll`, {
      headers: authHeaders(tenantToken),
      data: {
        name: `e2e-gw-${ts}`,
        labels: { provider: 'ON_PREM_VM', region: 'us-east-1' },
      },
    });
    expect([200, 201], await enrollRes.text()).toContain(enrollRes.status());
    const enrollBody = await enrollRes.json();
    enrolledGwId = enrollBody.gatewayId || enrollBody.gateway?.id || enrollBody.id;
    expect(enrolledGwId).toBeTruthy();

    // Scan network / VPC
    const scanRes = await request.post(`${URLS.api}/gateways/${enrolledGwId}/scan-network`, {
      headers: authHeaders(tenantToken),
      data: { targets: ['127.0.0.1'] },
    });
    expect(scanRes.status()).toBeLessThan(500);

    // Upgrade command dispatch
    const upgradeRes = await request.post(`${URLS.api}/gateways/${enrolledGwId}/upgrade`, {
      headers: authHeaders(tenantToken),
      data: { targetVersion: '2.5.0' },
    });
    expect([200, 201], await upgradeRes.text()).toContain(upgradeRes.status());
  });

  test('LIFE-01/02: Certificate renewal context, CSR generation, renew, and revoke', async ({
    request,
  }) => {
    const ctxRes = await request.get(`${URLS.api}/certificates/${issuedCertId}/renewal-context`, {
      headers: authHeaders(tenantToken),
    });
    expect(ctxRes.status(), await ctxRes.text()).toBe(200);

    const csrRes = await request.post(`${URLS.api}/certificates/${issuedCertId}/generate-csr`, {
      headers: authHeaders(tenantToken),
      data: { keyAlgorithm: 'RSA_2048' },
    });
    expect([200, 201], await csrRes.text()).toContain(csrRes.status());
    const csrBody = await csrRes.json();
    expect(csrBody.csrPem || csrBody.csr).toBeTruthy();

    const renewRes = await request.post(`${URLS.api}/certificates/${issuedCertId}/renew`, {
      headers: authHeaders(tenantToken),
      data: { validityDays: 90 },
    });
    expect([200, 201], await renewRes.text()).toContain(renewRes.status());

    const revokeRes = await request.post(`${URLS.api}/certificates/${issuedCertId}/revoke`, {
      headers: authHeaders(tenantToken),
      data: { reason: 'CESSATION_OF_OPERATION' },
    });
    expect([200, 201], await revokeRes.text()).toContain(revokeRes.status());

    const afterRevoke = await request.get(`${URLS.api}/certificates/${issuedCertId}`, {
      headers: authHeaders(tenantToken),
    });
    expect(afterRevoke.status()).toBe(200);
    expect((await afterRevoke.json()).status).toBe('REVOKED');
  });

  test('LIFE-03 & UI-TENANT: Settings persistence & Tenant Portal (:3000) UI walkthrough', async ({
    request,
    page,
  }) => {
    // Persist alert threshold in tenant_settings
    const patchRes = await request.patch(`${URLS.api}/tenants/my-settings`, {
      headers: authHeaders(tenantToken),
      data: { alertDaysBeforeExpiry: 25 },
    });
    expect(patchRes.status(), await patchRes.text()).toBe(200);

    const getRes = await request.get(`${URLS.api}/tenants/my-settings`, {
      headers: authHeaders(tenantToken),
    });
    expect(getRes.status()).toBe(200);

    // Browser UI walkthrough on :3000
    await page.goto(URLS.tenantPortal);
    const signInTab = page.getByRole('button', { name: /sign in/i }).first();
    if (await signInTab.isVisible().catch(() => false)) {
      await signInTab.click();
    }
    await page.locator('input[type="email"]').first().fill(SEEDED_USERS.tenantAdmin.email);
    await page.locator('input[type="password"]').first().fill(SEEDED_USERS.tenantAdmin.password);
    await page.locator('form button[type="submit"]').first().click();

    await expect(page.getByText(/Dashboard/i).first()).toBeVisible({ timeout: 15_000 });

    // Navigate to Certificates & + Issue Certificate to verify Private CA & Cloud DNS dropdown filter
    await page.getByRole('button', { name: /^Certificates$/i }).first().click();
    await expect(page.getByRole('button', { name: /Issue Certificate/i }).first()).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole('button', { name: /Issue Certificate/i }).first().click();
    await expect(page.getByRole('heading', { name: /Issue Managed Certificate/i })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.locator('option[value="__internal_private_ca__"]')).toBeAttached();
    await page.locator('input[placeholder*="api."], input[placeholder*="example"]').first().fill(`ui-${ts}.corp.internal`);
    await expect(page.getByText(/Zero DCV Required/i)).toBeVisible({ timeout: 5_000 });
  });
});
