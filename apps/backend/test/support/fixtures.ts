import { randomBytes } from 'crypto';
import type { TestApi } from './app';

export const uniq = () => `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`;
/** A throwaway password that meets the policy; never a real one. */
export const testPassword = () => `T3st!${randomBytes(9).toString('base64url')}`;

export interface TestTenant {
  id: string;
  name: string;
  adminEmail: string;
  password: string;
  token: string;
}

/** Self-serve signup: a fresh tenant with its own admin, isolated from other tests. */
export async function registerTenant(api: TestApi, label = 'test'): Promise<TestTenant> {
  const id = uniq();
  const name = `zz-${label}-${id}`;
  const adminEmail = `admin-${id}@${label}.clm-test.example`;
  const password = testPassword();
  const res = await api.call('/auth/register-tenant', {
    body: { organizationName: name, adminEmail, password, adminFirstName: 'Test', adminLastName: 'Admin' },
  });
  if (res.status !== 201) throw new Error(`register-tenant ${res.status}: ${JSON.stringify(res.json)}`);
  const token = res.json.tokens?.accessToken || res.json.accessToken;
  const tenantId = res.json.tenant?.id || res.json.user?.tenantId;
  if (!token || !tenantId) throw new Error(`register-tenant returned no token/tenant: ${Object.keys(res.json)}`);
  return { id: tenantId, name, adminEmail, password, token };
}

export async function login(api: TestApi, email: string, password: string, app?: string) {
  return api.call('/auth/login', { body: { email, password }, headers: app ? { 'X-CLM-App': app } : {} });
}

/** Adds a user with a role to the tenant and signs them in. */
export async function addUser(api: TestApi, tenant: TestTenant, role: string) {
  const email = `${role.toLowerCase()}-${uniq()}@clm-test.example`;
  const password = testPassword();
  const res = await api.call('/users', {
    token: tenant.token,
    body: { email, password, firstName: 'Test', lastName: role, role },
  });
  if (res.status !== 201) throw new Error(`create user ${res.status}: ${JSON.stringify(res.json)}`);
  const signIn = await login(api, email, password);
  if (signIn.status !== 200) throw new Error(`login ${signIn.status}: ${JSON.stringify(signIn.json)}`);
  return { id: res.json.id as string, email, password, token: signIn.json.tokens.accessToken as string };
}

/**
 * Retires tenants created by a test run. Audit logs are append-only (rows can
 * never be deleted), so a tenant with history cannot be deleted either: it is
 * marked DECOMMISSIONED, which ends its sessions and hides it from use. In CI
 * the database is thrown away after the run.
 */
export async function dropTenants(api: TestApi, ids: string[]) {
  if (!ids.length) return;
  const client = await api.admin.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.is_system', 'true', true)");
    await client.query(`UPDATE tenants SET status = 'DECOMMISSIONED', updated_at = NOW() WHERE id = ANY($1::uuid[]) AND name LIKE 'zz-%'`, [ids]);
    await client.query(`UPDATE auth_sessions SET revoked_at = NOW(), revoke_reason = 'TEST_CLEANUP' WHERE tenant_id = ANY($1::uuid[]) AND revoked_at IS NULL`, [ids]);
    await client.query('COMMIT');
  } catch (err: any) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.warn(`cleanup: could not retire test tenants: ${err.message}`);
  } finally {
    client.release();
  }
}
