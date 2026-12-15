import { APIRequestContext, expect } from '@playwright/test';

/** Defaults match `npm run dev`; override to run against other ports. */
export const URLS = {
  api: process.env.E2E_API_URL || 'http://localhost:4000/api/v1',
  tenantPortal: process.env.E2E_TENANT_URL || 'http://localhost:3000',
  saasController: process.env.E2E_SAAS_URL || 'http://localhost:3001',
  superAdmin: process.env.E2E_ADMIN_URL || 'http://localhost:3002',
} as const;

export const SEEDED_USERS = {
  superAdmin: { email: 'superadmin@clm.platform', password: 'Password123!', role: 'SUPER_ADMIN' },
  saasOperator: { email: 'operator@clm.platform', password: 'Password123!', role: 'SAAS_OPERATOR' },
  tenantAdmin: { email: 'admin@acme.com', password: 'Password123!', role: 'TENANT_ADMIN' },
  securityLead: { email: 'security@acme.com', password: 'Password123!', role: 'SECURITY_LEAD' },
  devopsEngineer: { email: 'devops@acme.com', password: 'Password123!', role: 'DEVOPS_ENGINEER' },
  auditor: { email: 'auditor@acme.com', password: 'Password123!', role: 'AUDITOR' },
  readOnly: { email: 'readonly@acme.com', password: 'Password123!', role: 'READ_ONLY' },
} as const;

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    role: string;
    tenantId: string;
  };
}

export async function apiLogin(
  request: APIRequestContext,
  email: string,
  password: string,
): Promise<AuthSession> {
  const res = await request.post(`${URLS.api}/auth/login`, {
    data: { email, password },
  });
  expect(res.status(), `Login failed for ${email}: ${await res.text()}`).toBe(200);
  const body = await res.json();
  const accessToken = body.tokens?.accessToken ?? body.accessToken;
  const refreshToken = body.tokens?.refreshToken ?? body.refreshToken;
  expect(accessToken, 'Missing accessToken in login response').toBeTruthy();
  return {
    accessToken,
    refreshToken,
    user: body.user,
  };
}

export function authHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
  };
}
