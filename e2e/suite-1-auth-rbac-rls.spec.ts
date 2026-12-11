import { test, expect } from '@playwright/test';
import { URLS, SEEDED_USERS, apiLogin, authHeaders } from './helpers/api';

test.describe('Suite 1: Auth, RBAC & Multi-Tenant RLS Isolation', () => {
  const uniqueSuffix = Date.now();
  const tenantBEmail = `admin@beta-rls-${uniqueSuffix}.test`;
  let tenantBToken = '';
  let tenantBId = '';

  test('AUTH-01/02/03: Seeded logins succeed for Tenant, SaaS Controller, and Super Admin APIs', async ({
    request,
  }) => {
    const tenantSession = await apiLogin(
      request,
      SEEDED_USERS.tenantAdmin.email,
      SEEDED_USERS.tenantAdmin.password,
    );
    expect(tenantSession.user.role).toBe('TENANT_ADMIN');

    const saasSession = await apiLogin(
      request,
      SEEDED_USERS.saasOperator.email,
      SEEDED_USERS.saasOperator.password,
    );
    expect(saasSession.user.role).toBe('SAAS_OPERATOR');

    const superSession = await apiLogin(
      request,
      SEEDED_USERS.superAdmin.email,
      SEEDED_USERS.superAdmin.password,
    );
    expect(superSession.user.role).toBe('SUPER_ADMIN');
  });

  test('AUTH-04: Self-serve tenant signup creates ACTIVE tenant_b with JWT', async ({
    request,
  }) => {
    const res = await request.post(`${URLS.api}/auth/register-tenant`, {
      data: {
        organizationName: `Beta RLS Corp ${uniqueSuffix}`,
        adminEmail: tenantBEmail,
        password: 'Password123!',
        adminFirstName: 'Beta',
        adminLastName: 'Admin',
        country: 'US',
        state: 'California',
        locality: 'San Francisco',
        department: 'Security',
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    const body = await res.json();
    expect(body.tenant).toBeTruthy();
    expect(body.tenant.status).toBe('ACTIVE');
    expect(body.user.email).toBe(tenantBEmail);
    expect(body.user.role).toBe('TENANT_ADMIN');
    tenantBToken = body.tokens?.accessToken;
    tenantBId = body.tenant.id;
    expect(tenantBToken).toBeTruthy();
  });

  test('AUTH-05/06: Invalid credentials and unauthenticated/tampered JWTs return 401', async ({
    request,
  }) => {
    const badPass = await request.post(`${URLS.api}/auth/login`, {
      data: { email: SEEDED_USERS.tenantAdmin.email, password: 'WrongPassword!' },
    });
    expect(badPass.status()).toBe(401);

    const unknownEmail = await request.post(`${URLS.api}/auth/login`, {
      data: { email: 'nobody@nonexistent.test', password: 'Password123!' },
    });
    expect(unknownEmail.status()).toBe(401);

    const noAuth = await request.get(`${URLS.api}/certificates`);
    expect(noAuth.status()).toBe(401);

    const badJwt = await request.get(`${URLS.api}/certificates`, {
      headers: authHeaders('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.invalid'),
    });
    expect(badJwt.status()).toBe(401);
  });

  test('RBAC-01/02: Cross-portal RBAC enforces 403 for TENANT_ADMIN and SAAS_OPERATOR', async ({
    request,
  }) => {
    const tenantAdmin = await apiLogin(
      request,
      SEEDED_USERS.tenantAdmin.email,
      SEEDED_USERS.tenantAdmin.password,
    );
    const saasOp = await apiLogin(
      request,
      SEEDED_USERS.saasOperator.email,
      SEEDED_USERS.saasOperator.password,
    );

    // TENANT_ADMIN blocked from SaaS Controller & Super Admin endpoints
    const tAdminOnSaas = await request.get(`${URLS.api}/admin/tenants`, {
      headers: authHeaders(tenantAdmin.accessToken),
    });
    expect(tAdminOnSaas.status()).toBe(403);

    const tAdminOnSuper = await request.get(`${URLS.api}/admin/fleet/overview`, {
      headers: authHeaders(tenantAdmin.accessToken),
    });
    expect(tAdminOnSuper.status()).toBe(403);

    // SAAS_OPERATOR allowed on /admin/tenants, blocked from Super Admin fleet endpoints
    const saasOnTenants = await request.get(`${URLS.api}/admin/tenants`, {
      headers: authHeaders(saasOp.accessToken),
    });
    expect(saasOnTenants.status()).toBe(200);

    const saasOnFleet = await request.get(`${URLS.api}/admin/fleet/gateways`, {
      headers: authHeaders(saasOp.accessToken),
    });
    expect(saasOnFleet.status()).toBe(403);
  });

  test('RBAC-03..07: All 5 tenant roles enforce read/write/settings/audit permissions', async ({
    request,
  }) => {
    const secLead = await apiLogin(
      request,
      SEEDED_USERS.securityLead.email,
      SEEDED_USERS.securityLead.password,
    );
    const devops = await apiLogin(
      request,
      SEEDED_USERS.devopsEngineer.email,
      SEEDED_USERS.devopsEngineer.password,
    );
    const auditor = await apiLogin(
      request,
      SEEDED_USERS.auditor.email,
      SEEDED_USERS.auditor.password,
    );
    const readOnly = await apiLogin(
      request,
      SEEDED_USERS.readOnly.email,
      SEEDED_USERS.readOnly.password,
    );

    // SECURITY_LEAD: can read certs, cannot invite users (TENANT_ADMIN only)
    expect(
      (await request.get(`${URLS.api}/certificates`, { headers: authHeaders(secLead.accessToken) }))
        .status(),
    ).toBe(200);
    expect(
      (
        await request.post(`${URLS.api}/users/invite`, {
          headers: authHeaders(secLead.accessToken),
          data: { email: 'x@acme.com', role: 'READ_ONLY' },
        })
      ).status(),
    ).toBe(403);

    // DEVOPS_ENGINEER: can read gateways, cannot update my-settings (TENANT_ADMIN/SECURITY_LEAD only)
    expect(
      (await request.get(`${URLS.api}/gateways`, { headers: authHeaders(devops.accessToken) }))
        .status(),
    ).toBe(200);
    expect(
      (
        await request.patch(`${URLS.api}/tenants/my-settings`, {
          headers: authHeaders(devops.accessToken),
          data: { alertDaysBeforeExpiry: 30 },
        })
      ).status(),
    ).toBe(403);

    // AUDITOR: can read audit-logs & certificates, blocked from creating certificates or starting domain verify
    expect(
      (await request.get(`${URLS.api}/certificates`, { headers: authHeaders(auditor.accessToken) }))
        .status(),
    ).toBe(200);
    expect(
      (
        await request.post(`${URLS.api}/domains/verify/start`, {
          headers: authHeaders(auditor.accessToken),
          data: { domain: 'example.com', method: 'DNS_TXT' },
        })
      ).status(),
    ).toBe(403);

    // READ_ONLY: can read certificates, blocked from users list & all mutations
    expect(
      (await request.get(`${URLS.api}/certificates`, { headers: authHeaders(readOnly.accessToken) }))
        .status(),
    ).toBe(200);
    expect(
      (await request.get(`${URLS.api}/users`, { headers: authHeaders(readOnly.accessToken) }))
        .status(),
    ).toBe(403);
    expect(
      (
        await request.post(`${URLS.api}/certificates/probe`, {
          headers: authHeaders(readOnly.accessToken),
          data: { domain: 'example.com' },
        })
      ).status(),
    ).toBe(403);
  });

  test('RLS-01/02/03: Tenant B cannot see or access Tenant A resources via PostgreSQL RLS', async ({
    request,
  }) => {
    const tenantA = await apiLogin(
      request,
      SEEDED_USERS.tenantAdmin.email,
      SEEDED_USERS.tenantAdmin.password,
    );

    if (!tenantBToken) {
      const reg = await apiLogin(request, tenantBEmail, 'Password123!');
      tenantBToken = reg.accessToken;
    }

    const aCertsRes = await request.get(`${URLS.api}/certificates`, {
      headers: authHeaders(tenantA.accessToken),
    });
    expect(aCertsRes.status()).toBe(200);
    const aCerts = await aCertsRes.json();

    const bCertsRes = await request.get(`${URLS.api}/certificates`, {
      headers: authHeaders(tenantBToken),
    });
    expect(bCertsRes.status()).toBe(200);
    const bCerts = await bCertsRes.json();
    expect(Array.isArray(bCerts)).toBe(true);
    expect(bCerts.length).toBe(0);

    if (aCerts.length > 0) {
      const crossCert = await request.get(`${URLS.api}/certificates/${aCerts[0].id}`, {
        headers: authHeaders(tenantBToken),
      });
      expect(crossCert.status()).toBe(404);
    }

    const aGwRes = await request.get(`${URLS.api}/gateways`, {
      headers: authHeaders(tenantA.accessToken),
    });
    const aGws = await aGwRes.json();
    if (aGws.length > 0) {
      const crossGw = await request.get(`${URLS.api}/gateways/${aGws[0].id}`, {
        headers: authHeaders(tenantBToken),
      });
      expect(crossGw.status()).toBe(404);
    }

    const bCaRes = await request.get(`${URLS.api}/ca-integrations`, {
      headers: authHeaders(tenantBToken),
    });
    expect(bCaRes.status()).toBe(200);
    expect(await bCaRes.json()).toEqual([]);

    const bCloudRes = await request.get(`${URLS.api}/cloud-accounts`, {
      headers: authHeaders(tenantBToken),
    });
    expect(bCloudRes.status()).toBe(200);
    expect(await bCloudRes.json()).toEqual([]);
  });

  test('UI-AUTH-01/02/03: Browser login works on SaaS Controller (:3001), Super Admin (:3002), and Tenant Portal (:3000)', async ({
    page,
  }) => {
    // SaaS Controller (:3001)
    await page.goto(URLS.saasController);
    await expect(page.getByRole('heading', { name: 'SaaS Controller' })).toBeVisible();
    await page.getByPlaceholder('operator@clm.platform').fill(SEEDED_USERS.saasOperator.email);
    await page.locator('input[type="password"]').fill(SEEDED_USERS.saasOperator.password);
    await page.getByRole('button', { name: /sign in|login/i }).click();
    await expect(page.getByText(/Organizations/i).first()).toBeVisible({ timeout: 15_000 });

    // Super Admin (:3002)
    await page.goto(URLS.superAdmin);
    await page.locator('input[type="email"]').fill(SEEDED_USERS.superAdmin.email);
    await page.locator('input[type="password"]').fill(SEEDED_USERS.superAdmin.password);
    await page.getByRole('button', { name: /sign in|login/i }).click();
    await expect(page.getByText(/Fleet Gateways/i).first()).toBeVisible({ timeout: 15_000 });

    // Tenant Portal (:3000)
    await page.goto(URLS.tenantPortal);
    const signInTab = page.getByRole('button', { name: /sign in/i }).first();
    if (await signInTab.isVisible().catch(() => false)) {
      await signInTab.click();
    }
    await page.locator('input[type="email"]').first().fill(SEEDED_USERS.tenantAdmin.email);
    await page.locator('input[type="password"]').first().fill(SEEDED_USERS.tenantAdmin.password);
    await page.locator('form button[type="submit"]').first().click();
    await expect(page.getByText(/Dashboard|Certificates/i).first()).toBeVisible({ timeout: 15_000 });
  });
});
