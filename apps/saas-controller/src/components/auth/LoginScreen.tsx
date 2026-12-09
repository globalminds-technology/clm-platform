import React, { useState, useEffect } from 'react';
import { Briefcase, Lock, Mail, AlertCircle } from 'lucide-react';
import { PasswordInput } from '@clm/ui';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../config/api';
import { startSso } from './sso';

export const LoginScreen: React.FC = () => {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [ssoRealm, setSsoRealm] = useState<string | null>(null);

  useEffect(() => {
    api.auth
      .getKeycloakConfig()
      .then((cfg) => {
        if (cfg?.realm) setSsoRealm(cfg.realm);
      })
      .catch(() => {
        // Optional OIDC metadata
      });
  }, []);

  // Company SSO for organization admins (home-IdP discovery by email domain)
  const [ssoIdp, setSsoIdp] = useState<string | null>(null);
  useEffect(() => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setSsoIdp(null);
      return;
    }
    const t = setTimeout(() => {
      api.auth
        .ssoDiscover({ email: email.trim(), client: 'saas-controller' })
        .then((d) => setSsoIdp(d.sso ? d.idpName || 'company SSO' : null))
        .catch(() => setSsoIdp(null));
    }, 400);
    return () => clearTimeout(t);
  }, [email]);

  const continueWithSso = async () => {
    setError(null);
    try {
      if (!(await startSso(email.trim(), 'saas-controller'))) setError('Your email domain is not linked to a company identity provider.');
    } catch (err: any) {
      setError(err?.message || 'Could not start company sign-in.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await login(email.trim(), password);
    } catch (err: any) {
      setError(err?.message || 'Invalid credentials or insufficient privileges.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6FB] flex items-center justify-center p-4 font-sans">
      <div className="w-full max-w-md bg-white rounded-[28px] soft-card p-8 border border-slate-200/70 space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-500/20">
            <Briefcase className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">SaaS Controller</h1>
            <p className="text-xs text-slate-500 font-medium">
              Business Ops, Billing &amp; Governance Portal
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-700 font-medium">
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Operator Email
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@clm.platform"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-3 z-10 pointer-events-none" />
              <PasswordInput
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="pl-10"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full primary-gradient-btn py-2.5 rounded-xl text-sm font-bold shadow-md shadow-emerald-500/20 disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? 'Signing in...' : 'Sign In to SaaS Controller'}
          </button>
        </form>

        {ssoIdp && (
          <button
            type="button"
            onClick={continueWithSso}
            className="w-full py-3 rounded-2xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 cursor-pointer"
          >
            Continue with {ssoIdp}
          </button>
        )}

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400 font-medium">
          <span>RBAC: SAAS_OPERATOR / SUPER_ADMIN</span>
          {ssoRealm && <span>OIDC Realm: {ssoRealm}</span>}
        </div>
      </div>
    </div>
  );
};
