import { createApiClient } from '@clm/api-client';

export const API_BASE_URL: string =
  (import.meta as any).env?.VITE_API_URL || 'http://localhost:4000/api/v1';

export const api = createApiClient({
  baseUrl: API_BASE_URL,
  appId: 'tenant',
  // Access tokens last minutes; the client renews them from the httpOnly refresh cookie.
  onTokenRefreshed: (token, user) => {
    // The renewed token must belong to the user this page is showing. If it does not, restart clean
    // instead of showing one person's name and role with another person's access.
    try {
      const shown = JSON.parse(localStorage.getItem('clm_tenant_user') || 'null');
      if (user && shown && user.id !== shown.id) {
        for (const k of ['clm_tenant_user', 'clm_tenant_org', 'clm_tenant_jwt', 'clm_access_token', 'clm_tenant_products']) localStorage.removeItem(k);
        window.location.reload();
        return;
      }
    } catch {
      /* fall through and just store the token */
    }
    localStorage.setItem('clm_tenant_jwt', token);
  },
      getAuthToken: () => localStorage.getItem('clm_tenant_jwt') || localStorage.getItem('clm_access_token'),
        onUnauthorized: () => {
          if (localStorage.getItem('clm_tenant_jwt') || localStorage.getItem('clm_access_token')) {
            localStorage.removeItem('clm_tenant_jwt');
            localStorage.removeItem('clm_access_token');
            localStorage.removeItem('clm_tenant_user');
            localStorage.removeItem('clm_tenant_org');
            window.location.reload();
          }
},
});
