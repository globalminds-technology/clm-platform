import { createApiClient } from '@clm/api-client';

/** Tenant Portal: customers (including Tenant Admins) work there; this app is for platform staff. */
export const PORTAL_URL: string = (import.meta as any).env?.VITE_PORTAL_URL || 'http://localhost:3000';

export const API_BASE_URL: string =
  (import.meta as any).env?.VITE_API_URL || 'http://localhost:4000/api/v1';

export const SAAS_TOKEN_KEY = 'clm_saas_jwt';
export const SAAS_USER_KEY = 'clm_saas_user';

export const api = createApiClient({
  baseUrl: API_BASE_URL,
  appId: 'saas',
  // Access tokens last minutes; the client renews them from the httpOnly refresh cookie.
  onTokenRefreshed: token => localStorage.setItem(SAAS_TOKEN_KEY, token),
  getAuthToken: () => localStorage.getItem(SAAS_TOKEN_KEY),
  onUnauthorized: () => {
    if (localStorage.getItem(SAAS_TOKEN_KEY)) {
      localStorage.removeItem(SAAS_TOKEN_KEY);
      localStorage.removeItem(SAAS_USER_KEY);
      window.location.reload();
    }
  },
});
