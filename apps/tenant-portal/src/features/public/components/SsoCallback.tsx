import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, AlertCircle } from 'lucide-react';
import { api } from '../../../config/api';
import { completeSso } from '../sso';

/** Landing page for /sso/callback: exchanges the code, stores the session, then loads the app. */
export const SsoCallback: React.FC<{ onDone: (user: any, tenant: any) => void }> = ({ onDone }) => {
  const [error, setError] = useState<string | null>(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    (async () => {
      try {
        const res = await completeSso();
        if (res.tokens?.accessToken) {
          localStorage.setItem('clm_tenant_jwt', res.tokens.accessToken);
          localStorage.setItem('clm_access_token', res.tokens.accessToken);
        }
        const me = await api.auth.me();
        localStorage.setItem('clm_tenant_user', JSON.stringify(me.user));
        localStorage.setItem('clm_tenant_org', JSON.stringify(me.tenant));
        if (me.enabledProducts) localStorage.setItem('clm_tenant_products', JSON.stringify(me.enabledProducts));
        window.history.replaceState({}, '', '/');
        onDone(me.user, me.tenant);
      } catch (e: any) {
        setError(e?.message || 'Single sign-on failed');
      }
    })();
  }, [onDone]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
      <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
        {error ? (
          <>
            <AlertCircle className="h-8 w-8 text-red-500 mx-auto" />
            <h2 className="text-lg font-bold text-slate-900">Single sign-on did not complete</h2>
            <p className="text-sm text-slate-600">{error}</p>
            <button
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold"
              onClick={() => {
                window.history.replaceState({}, '', '/');
                window.location.reload();
              }}
            >
              Back to sign in
            </button>
          </>
        ) : (
          <>
            <RefreshCw className="h-6 w-6 animate-spin text-blue-600 mx-auto" />
            <p className="text-sm text-slate-700">Signing you in with your company account...</p>
          </>
        )}
      </div>
    </div>
  );
};
