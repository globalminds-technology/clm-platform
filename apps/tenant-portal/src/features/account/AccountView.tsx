import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { SecurityPanel } from './SecurityPanel';
import { Building2, Boxes, KeyRound, Users, CreditCard, RefreshCw, Trash2, Plus, Copy, Power, Loader2 } from 'lucide-react';
import { toast, SkeletonForm, SegmentTabs } from '@clm/ui';
import {
  ASSIGNABLE_TENANT_ROLES,
  ROLE_LABELS,
  Role,
  UserStatus,
  type AccountOverview,
  type BillingChangeKind,
  type BillingTerm,
  type TenantBillingView,
  type IdentityProviderKind,
  type PlatformProductCode,
  type SubstationProducts,
  type TenantProductState,
  type User,
} from '@clm/shared-types';
import type { IdentityState } from '@clm/api-client';
import { api } from '../../config/api';

type Section = 'overview' | 'products' | 'identity' | 'users' | 'billing' | 'security';

const card = 'bg-white rounded-2xl border border-slate-200 p-5';
const btn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50';
const input = 'w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-blue-600 bg-white';

const fail = (title: string) => (e: any) => toast.error(title, e?.message || 'Request failed');

/**
 * Account page (Tenant Admin): the organization's plan, platform products per tenant and per
 * substation, company SSO (identity providers + group mappings), users & roles and security.
 * Moved here from the SaaS Controller so tenants work in one portal.
 */
export const AccountView: React.FC<{ initialSection?: Section }> = ({ initialSection }) => {
  const [section, setSection] = useState<Section>(initialSection || 'overview');

  const items: { id: Section; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Organization', icon: <Building2 className="h-4 w-4" /> },
    { id: 'products', label: 'Modules', icon: <Boxes className="h-4 w-4" /> },
    { id: 'identity', label: 'Identity & SSO', icon: <KeyRound className="h-4 w-4" /> },
    { id: 'users', label: 'Users & Roles', icon: <Users className="h-4 w-4" /> },
    { id: 'billing', label: 'Plan & Billing', icon: <CreditCard className="h-4 w-4" /> },
    { id: 'security', label: 'Security', icon: <ShieldAlert className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-4">
      <SegmentTabs ariaLabel="Account sections" value={section} onChange={setSection} tabs={items} />
      {section === 'overview' && <OverviewSection />}
      {section === 'products' && <ProductsSection />}
      {section === 'identity' && <IdentitySection />}
      {section === 'users' && <UsersSection />}
      {section === 'billing' && <BillingSection />}
      {section === 'security' && <SecurityPanel mode="tenant" />}
    </div>
  );
};

const Header: React.FC<{ title: string; sub: string; right?: React.ReactNode }> = ({ title, sub, right }) => (
  <div className="flex items-start justify-between gap-4">
    <div>
      <h1 className="text-lg font-bold text-slate-900">{title}</h1>
      <p className="text-xs text-slate-500 mt-0.5">{sub}</p>
    </div>
    {right}
  </div>
);

function useOverview() {
  const [data, setData] = useState<AccountOverview | null>(null);
  const load = useCallback(() => api.account.overview().then(setData).catch(fail('Could not load the organization')), []);
  useEffect(() => {
    load();
  }, [load]);
  return { data, load };
}

// ------------------------------------------------------------------ overview
const OverviewSection: React.FC = () => {
  const { data } = useOverview();
  if (!data) return <SkeletonForm fields={3} />;
  const stats = [
    ['Users', data.counts.users],
    ['SSO users', data.counts.ssoUsers],
    ['Substations', data.counts.substations],
    ['Certificates', data.counts.certificates],
    ['Identity providers', data.counts.identityProviders],
  ];
  return (
    <>
      <Header title={data.tenant.name} sub={`Workspace ${data.tenant.slug} · ${data.tenant.status} · plan ${data.tenant.tier}`} />
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {stats.map(([k, v]) => (
          <div key={k as string} className={card}>
            <p className="text-[11px] text-slate-500">{k}</p>
            <p className="text-2xl font-bold">{v}</p>
          </div>
        ))}
      </div>
      <div className={card}>
        <h2 className="text-sm font-bold mb-2">Products</h2>
        <div className="flex flex-wrap gap-2">
          {data.products.map((p) => (
            <span key={p.code} className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${p.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
              {p.name}: {p.status === 'COMING_SOON' ? 'coming soon' : p.enabled ? 'on' : 'off'}
            </span>
          ))}
        </div>
      </div>
      <div className={card}>
        <h2 className="text-sm font-bold mb-1">Sign-in</h2>
        <p className="text-xs text-slate-600">
          Password sign-in is {data.passwordLoginEnabled ? 'allowed' : 'off (company SSO only; Tenant Admins keep password access)'}.
          {data.keycloakOrganization ? ` Keycloak organization: ${data.keycloakOrganization}.` : ' No company identity provider is active yet.'}
        </p>
      </div>
    </>
  );
};

// ------------------------------------------------------------------ products
const ProductsSection: React.FC = () => {
  const [products, setProducts] = useState<TenantProductState[]>([]);
  const [subs, setSubs] = useState<SubstationProducts[]>([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.account.products().then(setProducts).catch(fail('Could not load products'));
    api.account.substations().then(setSubs).catch(fail('Could not load substations'));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (p: TenantProductState) => {
    if (p.enabled && !window.confirm(`Turn ${p.name} off? Its screens disappear for everyone and substations stop running it.`)) return;
    setBusy(true);
    try {
      setProducts(await api.account.setProduct(p.code, !p.enabled));
      setSubs(await api.account.substations());
      toast.success(p.name, p.enabled ? 'Turned off' : 'Turned on');
    } catch (e: any) {
      fail('Could not change the product')(e);
    } finally {
      setBusy(false);
    }
  };

  const onSubstation = products.filter((p) => p.enabled && p.runsOnSubstation);
  const setSub = async (s: SubstationProducts, code: PlatformProductCode, on: boolean) => {
    const next = on ? [...new Set([...s.products, code])] : s.products.filter((c) => c !== code);
    try {
      setSubs(await api.account.setSubstationProducts(s.gatewayId, next));
    } catch (e: any) {
      fail('Could not update the substation')(e);
    }
  };

  return (
    <>
      <Header title="Modules" sub="Turn CertFlow features on for your organization, then choose which substations run them." />
      <div className="grid md:grid-cols-2 gap-3">
        {products.map((p) => (
          <div key={p.code} className={card}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold">{p.name}</h2>
                <p className="text-xs text-slate-500 mt-1">{p.description}</p>
                {p.changedAt && <p className="text-[11px] text-slate-400 mt-2">Changed {new Date(p.changedAt).toLocaleString()} by {p.changedBy}</p>}
              </div>
              {p.status === 'COMING_SOON' ? (
                <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-500 text-[11px] font-semibold">Coming soon</span>
              ) : (
                <button
                  type="button"
                  role="switch"
                  aria-checked={p.enabled}
                  aria-label={p.name}
                  disabled={busy}
                  onClick={() => toggle(p)}
                  className="inline-flex shrink-0 items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <span className={`text-xs font-semibold ${p.enabled ? 'text-emerald-700' : 'text-slate-500'}`}>{p.enabled ? 'On' : 'Off'}</span>
                  <span className={`relative h-6 w-11 rounded-full transition-colors ${p.enabled ? 'bg-emerald-600' : 'bg-slate-300'}`}>
                    <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${p.enabled ? 'translate-x-5' : ''}`} />
                  </span>
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className={card}>
        <h2 className="text-sm font-bold mb-3">Substations</h2>
        {subs.length === 0 ? (
          <p className="text-xs text-slate-500">No substations yet. Enroll one from the tenant portal.</p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-2">Substation</th>
                <th>Status</th>
                {onSubstation.map((p) => (
                  <th key={p.code}>{p.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {subs.map((s) => (
                <tr key={s.gatewayId} className="border-t border-slate-100">
                  <td className="py-2 font-semibold">{s.gatewayName}</td>
                  <td>{s.status}</td>
                  {onSubstation.map((p) => (
                    <td key={p.code}>
                      <input type="checkbox" checked={s.products.includes(p.code)} onChange={(e) => setSub(s, p.code, e.target.checked)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
};

// ------------------------------------------------------------------ identity
const KIND_LABELS: Record<IdentityProviderKind, string> = {
  ENTRA_ID: 'Microsoft Entra ID',
  GOOGLE: 'Google Workspace',
  AWS_IAM_IDENTITY_CENTER: 'AWS IAM Identity Center (SAML)',
  AD_FS: 'Active Directory (AD FS, SAML)',
  OKTA: 'Okta',
  OIDC: 'Other OpenID Connect',
  SAML: 'Other SAML 2.0',
};
const SAML_KINDS: IdentityProviderKind[] = ['AWS_IAM_IDENTITY_CENTER', 'AD_FS', 'SAML'];

const IdentitySection: React.FC = () => {
  const [state, setState] = useState<IdentityState | null>(null);
  const [adding, setAdding] = useState(false);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const load = useCallback(() => api.account.identity().then(setState).catch(fail('Could not load identity settings')), []);
  useEffect(() => {
    load();
    api.workflow.listProducts().then((p: any[]) => setProducts(p.map((x) => ({ id: x.id, name: x.name })))).catch(() => undefined);
  }, [load]);

  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => toast.success('Copied', v));
  const run = async (f: () => Promise<unknown>, ok: string) => {
    try {
      await f();
      toast.success(ok, '');
      await load();
    } catch (e: any) {
      fail('Request failed')(e);
    }
  };

  if (!state) return <SkeletonForm fields={3} />;
  return (
    <>
      <Header
        title="Identity & SSO"
        sub="Let your people sign in with your company identity provider. Users of a verified email domain are sent to it automatically."
        right={
          <button className={`${btn} bg-blue-600 text-white`} onClick={() => setAdding(true)}>
            <Plus className="h-3.5 w-3.5" /> Add identity provider
          </button>
        }
      />
      {!state.keycloakConfigured && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          The platform's identity broker (Keycloak) is not connected yet. Providers you add are saved and go live once it is.
        </div>
      )}
      {adding && <AddProviderForm onDone={() => { setAdding(false); load(); }} onCancel={() => setAdding(false)} />}

      <div className={card}>
        <h2 className="text-sm font-bold mb-3">Identity providers</h2>
        {state.providers.length === 0 && <p className="text-xs text-slate-500">None yet.</p>}
        <div className="space-y-3">
          {state.providers.map((p) => (
            <div key={p.id} className="border border-slate-200 rounded-xl p-3 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-bold">{p.displayName}</span> <span className="text-slate-500">· {KIND_LABELS[p.kind]} · {p.domains.join(', ')}</span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-semibold ${
                    p.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700' : p.status === 'ERROR' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {p.status}
                </span>
              </div>
              {p.lastError && <p className="text-amber-700">{p.lastError}</p>}
              <p className="text-slate-600">
                Default role <strong>{ROLE_LABELS[p.defaultRole as Role] || p.defaultRole}</strong>
                {p.groupsClaim ? ` · groups from "${p.groupsClaim}"` : ' · no group claim'}
                {p.lastLoginAt ? ` · last sign-in ${new Date(p.lastLoginAt).toLocaleString()}` : ''}
              </p>
              <p className="text-slate-600 flex items-center gap-1 flex-wrap">
                {p.protocol === 'SAML' ? 'SP metadata (give to your IdP):' : 'Redirect URI (register in your IdP):'}
                <code className="bg-slate-50 px-1.5 py-0.5 rounded">{p.protocol === 'SAML' ? p.spMetadataUrl : p.redirectUri}</code>
                <button className="text-blue-600" onClick={() => copy((p.protocol === 'SAML' ? p.spMetadataUrl : p.redirectUri) || '')}>
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </p>
              <div className="flex gap-2 pt-1">
                <button className={`${btn} bg-slate-100`} onClick={() => run(() => api.account.syncProvider(p.id), 'Synchronized')}>
                  <RefreshCw className="h-3.5 w-3.5" /> Sync
                </button>
                <button
                  className={`${btn} bg-slate-100`}
                  onClick={() => run(() => api.account.updateProvider(p.id, { enabled: p.status === 'DISABLED' }), p.status === 'DISABLED' ? 'Enabled' : 'Disabled')}
                >
                  <Power className="h-3.5 w-3.5" /> {p.status === 'DISABLED' ? 'Enable' : 'Disable'}
                </button>
                <button
                  className={`${btn} bg-red-50 text-red-700`}
                  onClick={() => window.confirm(`Remove ${p.displayName}? Its users can no longer sign in with it.`) && run(() => api.account.deleteProvider(p.id), 'Removed')}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <GroupMappings state={state} products={products} onChange={load} />

      <div className={card}>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold">Password sign-in</h2>
            <p className="text-xs text-slate-500">Turn it off to require company SSO. Tenant Admins keep password access for emergencies.</p>
          </div>
          <button
            className={`${btn} ${state.passwordLoginEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-200'}`}
            onClick={() => run(() => api.account.setPasswordLogin(!state.passwordLoginEnabled), 'Saved')}
          >
            {state.passwordLoginEnabled ? 'Allowed' : 'SSO only'}
          </button>
        </div>
      </div>
    </>
  );
};

const AddProviderForm: React.FC<{ onDone: () => void; onCancel: () => void }> = ({ onDone, onCancel }) => {
  const [kind, setKind] = useState<IdentityProviderKind>('ENTRA_ID');
  const [f, setF] = useState<Record<string, string>>({ displayName: '', domains: '', defaultRole: Role.AUDITOR });
  const [busy, setBusy] = useState(false);
  const [finding, setFinding] = useState(false);
  const saml = SAML_KINDS.includes(kind);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  // Microsoft publishes the directory ID of every domain registered with Entra.
  const findTenantId = async () => {
    const domain = (f.domains || '').split(/[\s,]+/).filter(Boolean)[0];
    if (!domain) {
      toast.warning('Enter your email domain first', 'For example, yourcompany.com');
      return;
    }
    setFinding(true);
    try {
      const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(domain)}/v2.0/.well-known/openid-configuration`);
      const id = res.ok ? /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec((await res.json()).issuer)?.[0] : undefined;
      if (!id) {
        toast.error('No Microsoft directory found', `${domain} is not registered with Microsoft Entra ID.`);
        return;
      }
      setF((v) => ({ ...v, tenantId: id }));
      toast.success('Directory ID found', domain);
    } catch {
      toast.error('Could not reach Microsoft', 'Check your connection and try again.');
    } finally {
      setFinding(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const config: Record<string, string> = {};
      for (const k of ['clientId', 'tenantId', 'issuer', 'metadataUrl']) if (f[k]) config[k] = f[k]!;
      await api.account.createProvider({
        kind,
        displayName: f.displayName || KIND_LABELS[kind],
        domains: (f.domains || '').split(/[\s,]+/).filter(Boolean),
        config,
        clientSecret: f.clientSecret || undefined,
        groupsClaim: f.groupsClaim || undefined,
        defaultRole: f.defaultRole,
      });
      toast.success('Identity provider added', 'Verify the domain in the tenant portal (Domains) if it is not verified yet, then Sync.');
      onDone();
    } catch (err: any) {
      fail('Could not add the provider')(err);
    } finally {
      setBusy(false);
    }
  };

  const field = (k: string, label: string, placeholder = '', type = 'text') => (
    <label className="space-y-1 block">
      <span className="text-[11px] font-semibold text-slate-700">{label}</span>
      <input className={input} type={type} placeholder={placeholder} value={f[k] || ''} onChange={set(k)} />
    </label>
  );

  return (
    <form onSubmit={submit} className={`${card} space-y-3`}>
      <h2 className="text-sm font-bold">New identity provider</h2>
      {kind === 'ENTRA_ID' && (
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
          <p className="font-semibold text-slate-800">Your Microsoft administrator does this once, in the Azure portal:</p>
          <ol className="list-decimal ml-4 mt-1 space-y-0.5">
            <li>Open Microsoft Entra ID, then App registrations, then New registration.</li>
            <li>From the app's Overview page, copy the Directory (tenant) ID and Application (client) ID.</li>
            <li>Under Certificates &amp; secrets, create a client secret and copy its Value (not the Secret ID).</li>
            <li>After adding the provider here, copy the Redirect URI shown below it into the app, under Authentication (platform: Web).</li>
          </ol>
        </div>
      )}
      <div className="grid md:grid-cols-2 gap-3">
        <label className="space-y-1 block">
          <span className="text-[11px] font-semibold text-slate-700">Provider</span>
          <select className={input} value={kind} onChange={(e) => setKind(e.target.value as IdentityProviderKind)}>
            {Object.entries(KIND_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {field('displayName', 'Button label', KIND_LABELS[kind])}
        {field('domains', 'Email domains (comma separated, must be verified)', 'example.com')}
        <label className="space-y-1 block">
          <span className="text-[11px] font-semibold text-slate-700">Role for new users without a mapped group</span>
          <select className={input} value={f.defaultRole} onChange={set('defaultRole')}>
            {ASSIGNABLE_TENANT_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r as Role]}
              </option>
            ))}
          </select>
        </label>
        {kind === 'ENTRA_ID' && (
          <div>
            {field('tenantId', 'Entra directory (tenant) ID', '00000000-0000-0000-0000-000000000000')}
            <button type="button" disabled={finding} onClick={findTenantId} className="mt-1 text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer disabled:opacity-50">
              {finding ? 'Looking...' : 'Find from my domain'}
            </button>
          </div>
        )}
        {(kind === 'OKTA' || kind === 'OIDC') && field('issuer', 'Issuer URL', 'https://example.okta.com')}
        {!saml && field('clientId', 'Client (application) ID')}
        {!saml && field('clientSecret', 'Client secret', '', 'password')}
        {saml && field('metadataUrl', 'IdP metadata URL', 'https://...')}
        {field('groupsClaim', 'Groups claim / attribute (optional)', saml ? 'memberOf' : 'groups')}
      </div>
      <div className="flex gap-2">
        <button disabled={busy} className={`${btn} bg-blue-600 text-white`}>
          {busy ? 'Saving...' : 'Add provider'}
        </button>
        <button type="button" className={`${btn} bg-slate-100`} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
};

const GroupMappings: React.FC<{ state: IdentityState; products: { id: string; name: string }[]; onChange: () => void }> = ({ state, products, onChange }) => {
  const [m, setM] = useState({ idpGroup: '', role: Role.CERT_CREATOR as string, productId: '', productRole: 'CREATOR' });
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.account.addMapping({ idpGroup: m.idpGroup, role: m.role, productId: m.productId || undefined, productRole: m.productId ? m.productRole : undefined });
      setM({ ...m, idpGroup: '' });
      onChange();
    } catch (err: any) {
      fail('Could not add the mapping')(err);
    }
  };
  return (
    <div className={card}>
      <h2 className="text-sm font-bold">Group mappings</h2>
      <p className="text-xs text-slate-500 mb-3">
        A user in an IdP group gets the role (highest wins) and, optionally, membership of a product. Use the group name or object ID your IdP sends.
      </p>
      <table className="w-full text-xs mb-3">
        <tbody>
          {state.mappings.map((x) => (
            <tr key={x.id} className="border-t border-slate-100">
              <td className="py-2 font-mono">{x.idpGroup}</td>
              <td>{ROLE_LABELS[x.role as Role] || x.role}</td>
              <td>{x.productName ? `${x.productName} (${x.productRole})` : 'All products'}</td>
              <td className="text-right">
                <button className="text-red-600" onClick={() => api.account.removeMapping(x.id).then(onChange).catch(fail('Could not remove'))}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form onSubmit={add} className="grid md:grid-cols-5 gap-2">
        <input className={input} placeholder="IdP group" required value={m.idpGroup} onChange={(e) => setM({ ...m, idpGroup: e.target.value })} />
        <select className={input} value={m.role} onChange={(e) => setM({ ...m, role: e.target.value })}>
          {ASSIGNABLE_TENANT_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r as Role]}
            </option>
          ))}
        </select>
        <select className={input} value={m.productId} onChange={(e) => setM({ ...m, productId: e.target.value })}>
          <option value="">All products</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select className={input} disabled={!m.productId} value={m.productRole} onChange={(e) => setM({ ...m, productRole: e.target.value })}>
          {['OWNER', 'APPROVER', 'MANAGER', 'CREATOR', 'VIEWER'].map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <button className={`${btn} bg-blue-600 text-white justify-center`}>
          <Plus className="h-3.5 w-3.5" /> Add mapping
        </button>
      </form>
    </div>
  );
};

// ------------------------------------------------------------------ users
const UsersSection: React.FC = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [invite, setInvite] = useState({ email: '', firstName: '', lastName: '', role: Role.CERT_CREATOR as string });
  const [inviting, setInviting] = useState(false);
  const load = useCallback(() => api.users.list().then(setUsers).catch(fail('Could not load users')), []);
  useEffect(() => {
    load();
  }, [load]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inviting) return;
    setInviting(true);
    try {
      await api.users.invite({ ...invite, role: invite.role as Role } as any);
      toast.success('Invitation sent', invite.email);
      setInvite({ ...invite, email: '', firstName: '', lastName: '' });
      load();
    } catch (err: any) {
      fail('Could not invite')(err);
    } finally {
      setInviting(false);
    }
  };

  return (
    <>
      <Header title="Users & Roles" sub="Tenant roles: Tenant Admin, Cert Manager, Cert Creator, Approver, Auditor. SSO users get their role from group mappings until you change it here." />
      <form onSubmit={send} className={`${card} grid md:grid-cols-5 gap-2`}>
        <input className={input} type="email" required placeholder="email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
        <input className={input} placeholder="First name" value={invite.firstName} onChange={(e) => setInvite({ ...invite, firstName: e.target.value })} />
        <input className={input} placeholder="Last name" value={invite.lastName} onChange={(e) => setInvite({ ...invite, lastName: e.target.value })} />
        <select className={input} value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>
          {ASSIGNABLE_TENANT_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r as Role]}
            </option>
          ))}
        </select>
        <button disabled={inviting} aria-busy={inviting} className={`${btn} bg-blue-600 text-white justify-center disabled:opacity-70 disabled:cursor-wait`}>
          {inviting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} {inviting ? 'Inviting…' : 'Invite'}
        </button>
      </form>
      <div className={card}>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-2">User</th>
              <th>Sign-in</th>
              <th>Role</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-slate-100">
                <td className="py-2">
                  <div className="font-semibold">{`${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email}</div>
                  <div className="text-slate-500">{u.email}</div>
                </td>
                <td>{u.authSource === 'SSO' ? `SSO${u.identityProvider ? ` (${u.identityProvider})` : ''}` : 'Password'}</td>
                <td>
                  <select
                    className={input}
                    value={u.role}
                    onChange={(e) =>
                      api.users
                        .updateRole(u.id, e.target.value as Role)
                        .then(load)
                        .catch(fail('Could not change the role'))
                    }
                  >
                    {[...ASSIGNABLE_TENANT_ROLES, ...((ASSIGNABLE_TENANT_ROLES as readonly string[]).includes(u.role) ? [] : [u.role])].map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r as Role] || r}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button
                    className={`${btn} ${u.status === UserStatus.ACTIVE ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100'}`}
                    onClick={() =>
                      api.users
                        .updateStatus(u.id, u.status === UserStatus.ACTIVE ? UserStatus.SUSPENDED : UserStatus.ACTIVE)
                        .then(load)
                        .catch(fail('Could not change the status'))
                    }
                  >
                    {u.status}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};

// ------------------------------------------------------------------ billing
const TERMS: BillingTerm[] = ['MONTHLY', 'QUARTERLY', 'YEARLY', 'MULTI_YEAR', 'ONE_TIME'];

const BillingSection: React.FC = () => {
  const [b, setB] = useState<TenantBillingView | null>(null);
  const [req, setReq] = useState<{ kind: BillingChangeKind; requestedTier: string; term: BillingTerm; message: string }>({
    kind: 'UPGRADE',
    requestedTier: 'ENTERPRISE',
    term: 'YEARLY',
    message: '',
  });
  const load = useCallback(() => api.marketplace.billing().then(setB).catch(fail('Could not load billing')), []);
  useEffect(() => {
    load();
  }, [load]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (req.kind === 'CANCEL' && !window.confirm('Ask to cancel the subscription? Your workspace is suspended when the AWS agreement ends.')) return;
    try {
      setB(await api.marketplace.requestChange({ ...req, requestedTier: ['UPGRADE', 'DOWNGRADE'].includes(req.kind) ? req.requestedTier : undefined }));
      toast.success('Request sent', 'CertFlow billing will reply, usually with a new AWS private offer.');
    } catch (err: any) {
      fail('Could not send the request')(err);
    }
  };

  if (!b) return <SkeletonForm fields={3} />;
  const s = b.subscription;
  const aws = b.channel === 'AWS_MARKETPLACE';
  return (
    <>
      <Header
        title="Plan & Billing"
        sub={aws ? 'Billed by AWS through your AWS Marketplace subscription. Usage is reported to AWS every hour.' : 'Billed directly by CertFlow.'}
      />
      <div className="grid md:grid-cols-3 gap-3">
        <div className={card}>
          <p className="text-[11px] text-slate-500">Plan</p>
          <p className="text-2xl font-bold">{b.tier}</p>
          <p className="text-xs text-slate-500 mt-1">
            Up to {b.maxCertificates} certificates · {b.maxGateways} substations
          </p>
        </div>
        <div className={card}>
          <p className="text-[11px] text-slate-500">Billing channel</p>
          <p className="text-lg font-bold">{aws ? 'AWS Marketplace' : 'Direct'}</p>
          {s && (
            <p className="text-xs text-slate-500 mt-1">
              {s.status} · {s.pricingModel.replace(/_/g, ' ').toLowerCase()}
              {s.customerAwsAccountId ? ` · AWS account ${s.customerAwsAccountId}` : ''}
            </p>
          )}
        </div>
        <div className={card}>
          <p className="text-[11px] text-slate-500">Contract</p>
          <p className="text-lg font-bold">{s?.contractExpiresAt ? `Until ${new Date(s.contractExpiresAt).toLocaleDateString()}` : aws ? 'Pay as you go' : '—'}</p>
          {s?.entitlements?.length ? (
            <p className="text-xs text-slate-500 mt-1">{s.entitlements.map((e) => `${e.dimension}: ${String(e.value)}`).join(' · ')}</p>
          ) : null}
        </div>
      </div>

      {aws && (
        <div className={card}>
          <h2 className="text-sm font-bold mb-2">Usage reported to AWS (recent hours)</h2>
          {b.metering.length === 0 ? (
            <p className="text-xs text-slate-500">No usage records yet.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1.5">Hour (UTC)</th>
                  <th>Dimension</th>
                  <th>Quantity</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {b.metering.slice(0, 24).map((m) => (
                  <tr key={m.id} className="border-t border-slate-100">
                    <td className="py-1.5">{new Date(m.usageHour).toISOString().slice(0, 13).replace('T', ' ')}:00</td>
                    <td>{m.dimension}</td>
                    <td>{m.quantity}</td>
                    <td title={m.error || ''}>{m.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <form onSubmit={send} className={`${card} space-y-3`}>
        <h2 className="text-sm font-bold">Change your subscription</h2>
        <p className="text-xs text-slate-500">
          Upgrades, renewals and term changes ({TERMS.map((t) => t.replace('_', '-').toLowerCase()).join(', ')}) are sent to you as an AWS Marketplace private offer to accept.
        </p>
        <div className="grid md:grid-cols-4 gap-2">
          <select className={input} value={req.kind} onChange={(e) => setReq({ ...req, kind: e.target.value as BillingChangeKind })}>
            {(['UPGRADE', 'DOWNGRADE', 'RENEWAL', 'TERM_CHANGE', 'CANCEL'] as BillingChangeKind[]).map((k) => (
              <option key={k} value={k}>
                {k.replace('_', ' ').toLowerCase()}
              </option>
            ))}
          </select>
          <select className={input} disabled={!['UPGRADE', 'DOWNGRADE'].includes(req.kind)} value={req.requestedTier} onChange={(e) => setReq({ ...req, requestedTier: e.target.value })}>
            {['PROFESSIONAL', 'ENTERPRISE', 'AWS_MARKETPLACE_PAYGO'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select className={input} disabled={req.kind === 'CANCEL'} value={req.term} onChange={(e) => setReq({ ...req, term: e.target.value as BillingTerm })}>
            {TERMS.map((t) => (
              <option key={t} value={t}>
                {t.replace('_', '-').toLowerCase()}
              </option>
            ))}
          </select>
          <button className={`${btn} ${req.kind === 'CANCEL' ? 'bg-red-600' : 'bg-blue-600'} text-white justify-center`}>Send request</button>
        </div>
        <input className={input} placeholder="Anything we should know (seats, start date, PO number)" value={req.message} onChange={(e) => setReq({ ...req, message: e.target.value })} />
      </form>

      {b.changeRequests.length > 0 && (
        <div className={card}>
          <h2 className="text-sm font-bold mb-2">Your requests</h2>
          <table className="w-full text-xs">
            <tbody>
              {b.changeRequests.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="py-2">{new Date(r.createdAt).toLocaleDateString()}</td>
                  <td>
                    {r.kind}
                    {r.requestedTier ? ` → ${r.requestedTier}` : ''}
                    {r.term ? ` (${r.term})` : ''}
                  </td>
                  <td>{r.status}</td>
                  <td className="text-slate-500">{r.ownerNote}</td>
                  <td className="text-right">
                    {r.status === 'OPEN' && (
                      <button className="text-slate-500 underline" onClick={() => api.marketplace.withdrawChange(r.id).then(setB).catch(fail('Could not withdraw'))}>
                        Withdraw
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
};
