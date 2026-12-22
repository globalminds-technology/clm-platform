import { createApiClient } from '@clm/api-client';

<<<<<<< HEAD
export const api = createApiClient({
  baseUrl: (import.meta as any).env?.VITE_API_URL || 'http://localhost:4000/api/v1',
  getAuthToken: () => localStorage.getItem('clm_access_token') || 'demo-super-admin-token',
=======
export const API_BASE_URL: string =
  (import.meta as any).env?.VITE_API_URL || 'http://localhost:4000/api/v1';

export const SUPERADMIN_TOKEN_KEY = 'clm_superadmin_jwt';
export const SUPERADMIN_USER_KEY = 'clm_superadmin_user';

export const api = createApiClient({
  baseUrl: API_BASE_URL,
  appId: 'admin',
  // Access tokens last minutes; the client renews them from the httpOnly refresh cookie.
  onTokenRefreshed: token => localStorage.setItem(SUPERADMIN_TOKEN_KEY, token),
  getAuthToken: () => localStorage.getItem(SUPERADMIN_TOKEN_KEY),
  onUnauthorized: () => {
    if (localStorage.getItem(SUPERADMIN_TOKEN_KEY)) {
      localStorage.removeItem(SUPERADMIN_TOKEN_KEY);
      localStorage.removeItem(SUPERADMIN_USER_KEY);
      window.location.reload();
    }
  },
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
});
