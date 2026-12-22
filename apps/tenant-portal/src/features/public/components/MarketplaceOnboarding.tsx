import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { PasswordInput } from '@clm/ui';
import type { MarketplaceOnboardingInfo } from '@clm/shared-types';
import { markJustSignedUp } from '../../onboarding/signupFlag';
import { api } from '../../../config/api';

export const isMarketplaceOnboarding = () => window.location.pathname === '/marketplace/onboard';

const input = 'w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white';

/**
 * Landing page for buyers coming from AWS Marketplace (our fulfillment URL redirects here).
 * Creates the organization and its first Tenant Admin, linked to the AWS agreement.
 */
export const MarketplaceOnboarding: React.FC<{ onDone: (user: any, tenant: any) => void }> = ({ onDone }) => {
  const q = new URLSearchParams(window.location.search);
  const token = q.get('token') || '';
  const [info, setInfo] = useState<MarketplaceOnboardingInfo | null>(null);
  const [error, setError] = useState<string | null>(q.get('error'));
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ organizationName: '', adminEmail: '', adminFirstName: '', adminLastName: '', password: '' });

  useEffect(() => {
    if (!token || error) return;
    api.marketplace.onboardingInfo(token).then(setInfo).catch((e: any) => setError(e?.message || 'This sign-up link is not valid'));
  }, [token, error]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.marketplace.completeOnboarding({ token, ...f });
      localStorage.setItem('clm_tenant_jwt', res.tokens.accessToken);
      localStorage.setItem('clm_access_token', res.tokens.accessToken);
      localStorage.setItem('clm_tenant_user', JSON.stringify(res.user));
      localStorage.setItem('clm_tenant_org', JSON.stringify(res.tenant));
      window.history.replaceState({}, '', '/');
      markJustSignedUp();
      onDone(res.user, res.tenant);
    } catch (err: any) {
      setError(err?.message || 'Could not create your organization');
    } finally {
      setBusy(false);
    }
  };

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-white rounded-3xl border border-slate-200 p-8 space-y-5">
        <div>
          <p className="text-[11px] font-bold text-amber-600 uppercase tracking-wider">AWS Marketplace</p>
          <h1 className="text-xl font-black text-slate-900">Set up your CertFlow organization</h1>
          <p className="text-xs text-slate-500 mt-1">Your subscription is billed through your AWS account. Create the workspace and its first administrator.</p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!error && !info && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <RefreshCw className="h-4 w-4 animate-spin" /> Checking your subscription...
          </div>
        )}

        {info && (
          <>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Subscription confirmed for AWS account {info.customerAwsAccountId || 'on file'}. Plan: <strong>{info.plan}</strong>
                {info.contractExpiresAt ? `, contract until ${new Date(info.contractExpiresAt).toLocaleDateString()}` : ''}.
              </span>
            </div>
            <form onSubmit={submit} className="space-y-3">
              <input className={input} required minLength={2} placeholder="Organization name" value={f.organizationName} onChange={set('organizationName')} />
              <div className="grid grid-cols-2 gap-3">
                <input className={input} required placeholder="First name" value={f.adminFirstName} onChange={set('adminFirstName')} />
                <input className={input} placeholder="Last name" value={f.adminLastName} onChange={set('adminLastName')} />
              </div>
              <input className={input} type="email" required placeholder="Work email (you become the Tenant Admin)" value={f.adminEmail} onChange={set('adminEmail')} />
              <PasswordInput label="Password (at least 12 characters)" required minLength={12} value={f.password} onChange={set('password')} />
              <button disabled={busy} className="w-full py-3 rounded-2xl text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50">
                {busy ? 'Creating your organization...' : 'Create organization'}
              </button>
              <p className="text-[11px] text-slate-400">This link is valid until {new Date(info.expiresAt).toLocaleString()}.</p>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
