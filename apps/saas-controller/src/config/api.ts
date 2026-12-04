import { createApiClient } from '@clm/api-client';

export const API_BASE_URL: string =
  (import.meta as any).env?.VITE_API_URL || 'http://localhost:4000/api/v1';

export const SAAS_TOKEN_KEY = 'clm_saas_jwt';
export const SAAS_USER_KEY = 'clm_saas_user';

export const api = createApiClient({
  baseUrl: API_BASE_URL,
  getAuthToken: () => localStorage.getItem(SAAS_TOKEN_KEY),
  onUnauthorized: () => {
    if (localStorage.getItem(SAAS_TOKEN_KEY)) {
      localStorage.removeItem(SAAS_TOKEN_KEY);
      localStorage.removeItem(SAAS_USER_KEY);
      window.location.reload();
    }
  },
});
