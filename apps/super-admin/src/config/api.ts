import { createApiClient } from '@clm/api-client';

export const API_BASE_URL: string =
  (import.meta as any).env?.VITE_API_URL || 'http://localhost:4000/api/v1';

export const SUPERADMIN_TOKEN_KEY = 'clm_superadmin_jwt';
export const SUPERADMIN_USER_KEY = 'clm_superadmin_user';

export const api = createApiClient({
  baseUrl: API_BASE_URL,
  getAuthToken: () => localStorage.getItem(SUPERADMIN_TOKEN_KEY),
  onUnauthorized: () => {
    if (localStorage.getItem(SUPERADMIN_TOKEN_KEY)) {
      localStorage.removeItem(SUPERADMIN_TOKEN_KEY);
      localStorage.removeItem(SUPERADMIN_USER_KEY);
      window.location.reload();
    }
  },
});
