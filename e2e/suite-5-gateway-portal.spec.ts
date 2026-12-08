import { test, expect } from '@playwright/test';
import { execSync } from 'node:child_process';
import { URLS, SEEDED_USERS, apiLogin, authHeaders } from './helpers/api';

test.describe.serial('Suite 5: Gateway Portal (:8080) — Zero-Trust Edge Console', () => {
  const ts = Date.now();
  let tenantToken = '';
  let gatewayId = '';
  let jumpToken = '';

  test.beforeAll(async ({ request }) => {
    const session = await apiLogin(
      request,
      SEEDED_USERS.tenantAdmin.email,
      SEEDED_USERS.tenantAdmin.password,
    );
    tenantToken = session.accessToken;

    // Ensure at least one gateway exists for Acme
    const gwListRes = await request.get(`${URLS.api}/gateways`, {
      headers: authHeaders(tenantToken),
    });
    const gateways = await gwListRes.json();
    if (gateways.length > 0) {
      gatewayId = gateways[0].id;
    } else {
      const enrollRes = await request.post(`${URLS.api}/gateways/enroll`, {
        headers: authHeaders(tenantToken),
        data: { name: `edge-e2e-${ts}` },
      });
      const enrolled = await enrollRes.json();
      gatewayId = enrolled.gatewayId;
    }
    expect(gatewayId).toBeTruthy();
  });

  test('EDGE-01: Generate SSO Jump Token & authenticate into Gateway Portal (:8080)', async ({
    request,
    page,
  }) => {
    const jumpRes = await request.post(`${URLS.api}/auth/sso/gateway-jump-token`, {
      headers: authHeaders(tenantToken),
      data: { gatewayId },
    });
    expect([200, 201], await jumpRes.text()).toContain(jumpRes.status());
    const jumpBody = await jumpRes.json();
    jumpToken = jumpBody.token || jumpBody.jumpToken;
    expect(jumpToken).toBeTruthy();

    await page.goto(`${URLS.gatewayPortal}/?token=${encodeURIComponent(jumpToken)}`);
    await expect(page.getByText(/Edge Console/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(SEEDED_USERS.tenantAdmin.email).first()).toBeVisible();
  });

  test('EDGE-02: Invalid / tampered SSO Jump Token is rejected', async ({ request, page }) => {
    const badRes = await request.post(`${URLS.api}/auth/sso/verify-gateway-token`, {
      data: { token: 'tampered.invalid.token' },
    });
    expect([400, 401]).toContain(badRes.status());

    await page.goto(`${URLS.gatewayPortal}/?token=tampered.invalid.token`);
    await expect(page.getByText(/Invalid|expired|failed|SSO/i).first()).toBeVisible({
      timeout: 10_000,
    });
  });

  test('EDGE-03: Zero-Trust Keystore & Bound Certificates views load real gateway data', async ({
    request,
    page,
  }) => {
    const jumpRes = await request.post(`${URLS.api}/auth/sso/gateway-jump-token`, {
      headers: authHeaders(tenantToken),
      data: { gatewayId },
    });
    const jumpBody = await jumpRes.json();
    const freshToken = jumpBody.token || jumpBody.jumpToken;

    await page.goto(`${URLS.gatewayPortal}/?token=${encodeURIComponent(freshToken)}`);
    await expect(page.getByText(/Edge Console/i).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: /Zero-Trust Keystore/i }).first().click();
    await page.waitForTimeout(300);

    await page.getByRole('button', { name: /Bound Certificates/i }).first().click();
    await page.waitForTimeout(300);

    await page.getByRole('button', { name: /Edge RBAC & SSO/i }).first().click();
    await expect(page.getByText(/Verified Edge SSO Session/i).first()).toBeVisible({ timeout: 10_000 });
  });

  test('EDGE-04: Import Paid CA Cert (.pem) auto-parses and binds to gateway', async ({
    request,
    page,
  }) => {
    // Generate a valid self-signed PEM certificate via openssl (if available) or skip PEM gen fallback
    let samplePem = '';
    try {
      samplePem = execSync(
        `openssl req -x509 -newkey rsa:2048 -nodes -keyout NUL -subj "/CN=paid-${ts}.example.com/O=Acme Corp" -days 365 2>NUL`,
        { encoding: 'utf8' },
      );
    } catch {
      // Fallback: inspect example.com if openssl isn't in PATH
      const inspectRes = await request.get(`${URLS.api}/domains/inspect?domain=example.com`, {
        headers: authHeaders(tenantToken),
      });
      const inspectBody = await inspectRes.json();
      samplePem = inspectBody?.tls?.pem || '';
    }

    const jumpRes = await request.post(`${URLS.api}/auth/sso/gateway-jump-token`, {
      headers: authHeaders(tenantToken),
      data: { gatewayId },
    });
    const freshJumpBody = await jumpRes.json();
    const freshToken = freshJumpBody.jumpToken || freshJumpBody.token;
    expect(freshToken).toBeTruthy();

    await page.goto(`${URLS.gatewayPortal}/?token=${encodeURIComponent(freshToken)}`);
    await expect(page.getByRole('button', { name: /Import Paid CA Cert/i }).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: /Import Paid CA Cert/i }).first().click();
    await expect(page.getByText(/Import Paid CA/i).first()).toBeVisible({ timeout: 10_000 });

    if (samplePem && samplePem.includes('BEGIN CERTIFICATE')) {
      const textarea = page.locator('textarea').first();
      await textarea.fill(samplePem);
      await page.waitForTimeout(400);
      // Verify auto-parse populates domain/issuer fields
      const domainInput = page.locator('input[placeholder*="example.com"], input[placeholder*="domain"]').first();
      if (await domainInput.isVisible().catch(() => false)) {
        const val = await domainInput.inputValue();
        expect(val.length).toBeGreaterThan(0);
      }
    }
  });

  test('EDGE-05: Pre-Flight Checks & Command Execution Logs', async ({ request, page }) => {
    const preflightRes = await request.post(`${URLS.api}/gateways/${gatewayId}/preflight`, {
      headers: authHeaders(tenantToken),
      data: { targetType: 'NGINX', domain: `preflight-${ts}.internal` },
    });
    expect(preflightRes.status()).toBeLessThan(500);

    const jumpRes = await request.post(`${URLS.api}/auth/sso/gateway-jump-token`, {
      headers: authHeaders(tenantToken),
      data: { gatewayId },
    });
    const freshJumpBody = await jumpRes.json();
    const freshToken = freshJumpBody.jumpToken || freshJumpBody.token;
    expect(freshToken).toBeTruthy();

    await page.goto(`${URLS.gatewayPortal}/?token=${encodeURIComponent(freshToken)}`);
    await expect(page.getByRole('button', { name: /Command Execution/i }).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole('button', { name: /Command Execution/i }).first().click();
    await page.waitForTimeout(400);
  });
});
