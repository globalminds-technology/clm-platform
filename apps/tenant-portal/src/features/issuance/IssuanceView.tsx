import React, { useCallback, useEffect, useState } from 'react';
import { Check, Cloud, Copy, Globe, KeyRound, Loader2, Plus, RefreshCw, ShoppingCart, Trash2 } from 'lucide-react';
import type {
  AcmeEabKey,
  CertificateLocation,
  CloudAccount,
  CreatedAcmeEabKey,
  DnsProviderAccount,
  DnsProviderKind,
  DnsRecordView,
  IssuerOrderView,
  Product,
} from '@clm/shared-types';
import { toast } from '@clm/ui';
import { API_BASE_URL, api } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { errMsg, fmt, label, money, pill } from '../requests/components/shared';

type Section = 'dns' | 'orders' | 'locations' | 'acme';

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  VERIFIED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ISSUED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  PUBLISHED: 'bg-blue-50 text-blue-700 border-blue-200',
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  PENDING_DCV: 'bg-amber-50 text-amber-700 border-amber-200',
  PENDING_ISSUANCE: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  ERROR: 'bg-rose-50 text-rose-700 border-rose-200',
  REVOKED: 'bg-slate-100 text-slate-500 border-slate-200',
};

const card = 'bg-white rounded-2xl border border-slate-200 shadow-sm';
const btn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors disabled:opacity-50';
const input = 'w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white';

const copy = async (text: string) => {
  await navigator.clipboard.writeText(text);
  toast.success('Copied', '');
};

/** Phase 4: DNS automation, issuer orders, cloud locations and the ACME server keys. */
export const IssuanceView: React.FC = () => {
  const { can } = useAuth();
  const canManage = can('manageSettings');
  const [section, setSection] = useState<Section>('dns');
  const tabs: { id: Section; label: string; icon: React.ReactNode }[] = [
    { id: 'dns', label: 'DNS automation', icon: <Globe className="h-4 w-4" /> },
    { id: 'orders', label: 'Issuer orders', icon: <ShoppingCart className="h-4 w-4" /> },
    { id: 'locations', label: 'Cloud locations', icon: <Cloud className="h-4 w-4" /> },
    { id: 'acme', label: 'ACME server', icon: <KeyRound className="h-4 w-4" /> },
  ];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Issuance &amp; ACME</h1>
        <p className="text-sm text-slate-500">DNS validation, orders with public CAs and clouds, where each certificate lives, and ACME access for cert-manager / certbot.</p>
      </div>
      <div className="flex gap-2 flex-wrap">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setSection(t.id)}
            className={`${btn} ${section === t.id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>
      {section === 'dns' && <DnsPanel canManage={canManage} />}
      {section === 'orders' && <OrdersPanel />}
      {section === 'locations' && <LocationsPanel />}
      {section === 'acme' && <AcmePanel canManage={canManage} />}
    </div>
  );
};

// ------------------------------------------------------------------ DNS
const DnsPanel: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const [providers, setProviders] = useState<DnsProviderAccount[] | null>(null);
  const [records, setRecords] = useState<DnsRecordView[]>([]);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [draft, setDraft] = useState<{ provider: DnsProviderKind; name: string; zones: string; creds: Record<string, string> } | null>(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    try {
      const [p, r, f] = await Promise.all([api.issuance.listDnsProviders(), api.issuance.listDnsRecords(), api.issuance.dnsProviderFields()]);
      setProviders(p);
      setRecords(r);
      setFields(f);
    } catch (e) {
      toast.error('Could not load DNS settings', errMsg(e));
      setProviders([]);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!draft) return;
    setBusy('save');
    try {
      await api.issuance.createDnsProvider({
        provider: draft.provider,
        name: draft.name.trim(),
        zones: draft.zones.split(/[\s,]+/).map((z) => z.trim()).filter(Boolean),
        credentials: Object.fromEntries(Object.entries(draft.creds).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, v.trim()])),
      });
      toast.success('DNS provider added', draft.name);
      setDraft(null);
      load();
    } catch (e) {
      toast.error('Could not add DNS provider', errMsg(e));
    } finally {
      setBusy('');
    }
  };

  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok, '');
      load();
    } catch (e) {
      toast.error('Failed', errMsg(e));
    } finally {
      setBusy('');
    }
  };

  if (!providers) return <Loader2 className="h-5 w-5 animate-spin text-slate-400" />;
  const kinds = Object.keys(fields) as DnsProviderKind[];
  return (
    <div className="space-y-5">
      <div className={card}>
        <div className="flex items-center justify-between p-4 border-b border-slate-100">
          <div>
            <h2 className="font-bold text-slate-900 text-sm">DNS provider accounts</h2>
            <p className="text-xs text-slate-500">Validation records (ACME dns-01 TXT, CA CNAME/TXT) are published in the account that serves the zone. Otherwise they are listed below for manual entry.</p>
          </div>
          {canManage && (
            <button className={`${btn} bg-blue-600 text-white hover:bg-blue-700`} onClick={() => setDraft({ provider: kinds[0] || 'ROUTE53', name: '', zones: '', creds: {} })}>
              <Plus className="h-4 w-4" /> Add
            </button>
          )}
        </div>
        {draft && (
          <div className="p-4 border-b border-slate-100 bg-slate-50 grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Provider</label>
              <select className={input} value={draft.provider} onChange={(e) => setDraft({ ...draft, provider: e.target.value as DnsProviderKind, creds: {} })}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {label(k)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Name</label>
              <input className={input} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Production Route 53" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Zones (optional, discovered when empty)</label>
              <input className={input} value={draft.zones} onChange={(e) => setDraft({ ...draft, zones: e.target.value })} placeholder="example.com, example.org" />
            </div>
            {(fields[draft.provider] || []).map((f) => (
              <div key={f}>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">{f}</label>
                {/key|secret|token|password/i.test(f) && f !== 'apiKey' && !/Ocid|clientId/i.test(f) ? (
                  /privateKey|serviceAccountJson/i.test(f) ? (
                    <textarea rows={3} className={`${input} font-mono`} value={draft.creds[f] ?? ''} onChange={(e) => setDraft({ ...draft, creds: { ...draft.creds, [f]: e.target.value } })} />
                  ) : (
                    <input type="password" autoComplete="off" className={`${input} font-mono`} value={draft.creds[f] ?? ''} onChange={(e) => setDraft({ ...draft, creds: { ...draft.creds, [f]: e.target.value } })} />
                  )
                ) : (
                  <input className={`${input} font-mono`} value={draft.creds[f] ?? ''} onChange={(e) => setDraft({ ...draft, creds: { ...draft.creds, [f]: e.target.value } })} />
                )}
              </div>
            ))}
            <div className="md:col-span-2 flex gap-2 justify-end">
              <button className={`${btn} bg-white border border-slate-200 text-slate-600`} onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button className={`${btn} bg-blue-600 text-white`} disabled={!draft.name.trim() || busy === 'save'} onClick={save}>
                {busy === 'save' && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save
              </button>
            </div>
          </div>
        )}
        {providers.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">No DNS provider accounts. Validation records will be shown for manual entry.</p>
        ) : (
          <table className="w-full text-xs">
            <thead className="text-left text-slate-400 uppercase text-[10px]">
              <tr>
                <th className="p-3">Name</th>
                <th className="p-3">Provider</th>
                <th className="p-3">Zones</th>
                <th className="p-3">Status</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {providers.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="p-3 font-bold text-slate-800">{p.name}</td>
                  <td className="p-3">{label(p.provider)}</td>
                  <td className="p-3 font-mono text-slate-600">{p.zones.join(', ') || '—'}</td>
                  <td className="p-3">
                    <span className={pill(STATUS_STYLE[p.status])}>{p.status}</span>
                    {p.lastError && <div className="text-rose-600 mt-1">{p.lastError}</div>}
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">
                    {canManage && (
                      <>
                        <button className={`${btn} text-slate-600 hover:bg-slate-100`} disabled={!!busy} onClick={() => act(`t${p.id}`, () => api.issuance.testDnsProvider(p.id), 'Connection checked')}>
                          {busy === `t${p.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Test
                        </button>
                        <button className={`${btn} text-rose-600 hover:bg-rose-50`} disabled={!!busy} onClick={() => confirm(`Remove ${p.name}?`) && act(`d${p.id}`, () => api.issuance.deleteDnsProvider(p.id), 'Removed')}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <RecordsTable records={records} onChanged={load} title="Validation records" />
    </div>
  );
};

const RecordsTable: React.FC<{ records: DnsRecordView[]; onChanged: () => void; title?: string }> = ({ records, onChanged, title }) => {
  const [busy, setBusy] = useState('');
  const verify = async (id: string) => {
    setBusy(id);
    try {
      const r = await api.issuance.verifyDnsRecord(id);
      if (r.verified) toast.success('Record found in public DNS', '');
      else toast.error('Not visible yet', 'Public resolvers do not return this record yet; DNS changes can take a few minutes.');
      onChanged();
    } catch (e) {
      toast.error('Check failed', errMsg(e));
    } finally {
      setBusy('');
    }
  };
  return (
    <div className={card}>
      {title && (
        <div className="p-4 border-b border-slate-100">
          <h2 className="font-bold text-slate-900 text-sm">{title}</h2>
          <p className="text-xs text-slate-500">Records marked Manual must be created at your DNS host exactly as shown.</p>
        </div>
      )}
      {records.length === 0 ? (
        <p className="p-4 text-xs text-slate-500">No validation records.</p>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-left text-slate-400 uppercase text-[10px]">
            <tr>
              <th className="p-3">Name</th>
              <th className="p-3">Type</th>
              <th className="p-3">Value</th>
              <th className="p-3">Mode</th>
              <th className="p-3">Status</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.id} className="border-t border-slate-100 align-top">
                <td className="p-3 font-mono break-all">
                  {r.name}
                  <button className="ml-1 text-slate-400 hover:text-slate-700" onClick={() => copy(r.name)} title="Copy name">
                    <Copy className="inline h-3 w-3" />
                  </button>
                </td>
                <td className="p-3">{r.type}</td>
                <td className="p-3 font-mono break-all max-w-xs">
                  {r.value}
                  <button className="ml-1 text-slate-400 hover:text-slate-700" onClick={() => copy(r.value)} title="Copy value">
                    <Copy className="inline h-3 w-3" />
                  </button>
                </td>
                <td className="p-3">{r.mode === 'AUTO' ? `Auto (${r.providerName ?? r.zone})` : <span className="font-bold text-amber-700">Manual</span>}</td>
                <td className="p-3">
                  <span className={pill(STATUS_STYLE[r.status])}>{label(r.status)}</span>
                  {r.errorMessage && <div className="text-rose-600 mt-1">{r.errorMessage}</div>}
                </td>
                <td className="p-3 text-right">
                  {r.status !== 'VERIFIED' && r.status !== 'REMOVED' && (
                    <button className={`${btn} text-slate-600 hover:bg-slate-100`} disabled={busy === r.id} onClick={() => verify(r.id)}>
                      {busy === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Check
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

// ------------------------------------------------------------------ Orders
const OrdersPanel: React.FC = () => {
  const [orders, setOrders] = useState<IssuerOrderView[] | null>(null);
  const load = useCallback(async () => {
    try {
      setOrders(await api.issuance.listIssuerOrders());
    } catch (e) {
      toast.error('Could not load orders', errMsg(e));
      setOrders([]);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (!orders) return <Loader2 className="h-5 w-5 animate-spin text-slate-400" />;
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button className={`${btn} bg-white border border-slate-200 text-slate-600`} onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>
      {orders.length === 0 && <div className={`${card} p-4 text-xs text-slate-500`}>No orders with external issuers yet. They appear when an approved request uses a public CA, reseller or cloud issuer.</div>}
      {orders.map((o) => (
        <div key={o.id} className={`${card} p-4 space-y-3`}>
          <div className="flex flex-wrap items-center gap-2 justify-between">
            <div>
              <div className="font-bold text-slate-900 text-sm">{o.names.join(', ')}</div>
              <div className="text-xs text-slate-500">
                {label(o.provider)} {o.externalOrderId && <span className="font-mono">#{o.externalOrderId.split('/').pop()}</span>} · {fmt(o.createdAt)}
                {o.placementLabel && <> · placement {o.placementLabel}</>}
              </div>
            </div>
            <span className={pill(STATUS_STYLE[o.status])}>{label(o.status)}</span>
          </div>
          <div className="grid grid-cols-3 gap-3 text-xs">
            <div>
              <div className="text-slate-400 uppercase text-[10px] font-bold">Purchased from</div>
              {o.purchasedFrom ? label(o.purchasedFrom) : '—'}
            </div>
            <div>
              <div className="text-slate-400 uppercase text-[10px] font-bold">Issued by</div>
              {o.issuedBy || '—'}
            </div>
            <div>
              <div className="text-slate-400 uppercase text-[10px] font-bold">Cost</div>
              {money(o.costCents)}
            </div>
          </div>
          {o.errorMessage && <div className="text-xs text-rose-600">{o.errorMessage}</div>}
          {o.dnsRecords.length > 0 && <RecordsTable records={o.dnsRecords} onChanged={load} />}
        </div>
      ))}
    </div>
  );
};

// ------------------------------------------------------------------ Cloud locations
const LocationsPanel: React.FC = () => {
  const [locs, setLocs] = useState<CertificateLocation[] | null>(null);
  const [accounts, setAccounts] = useState<CloudAccount[]>([]);
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    try {
      const [l, a] = await Promise.all([api.issuance.listLocations(), api.cloudAccounts.list()]);
      setLocs(l);
      setAccounts(a.filter((x) => ['AWS', 'GCP', 'AZURE', 'OCI'].includes(x.provider)));
    } catch (e) {
      toast.error('Could not load cloud locations', errMsg(e));
      setLocs([]);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const sync = async (a: CloudAccount) => {
    setBusy(a.id);
    try {
      const r = await api.issuance.syncCloudInventory(a.id);
      if (r.errors.length) toast.error(`${a.name}: ${r.errors.length} error(s)`, r.errors.slice(0, 2).join('; '));
      else toast.success(`${a.name} synced`, `${r.scanned} location(s), ${r.newCertificates} new certificate(s)`);
      load();
    } catch (e) {
      toast.error(`Could not sync ${a.name}`, errMsg(e));
    } finally {
      setBusy('');
    }
  };
  if (!locs) return <Loader2 className="h-5 w-5 animate-spin text-slate-400" />;
  const byCert = new Map<string, CertificateLocation[]>();
  for (const l of locs) byCert.set(l.certificateId, [...(byCert.get(l.certificateId) || []), l]);
  return (
    <div className="space-y-4">
      <div className={`${card} p-4`}>
        <h2 className="font-bold text-slate-900 text-sm mb-1">Cloud accounts</h2>
        <p className="text-xs text-slate-500 mb-3">Inventory runs daily. A certificate found in several accounts or regions is one certificate with several locations.</p>
        <div className="flex flex-wrap gap-2">
          {accounts.length === 0 && <span className="text-xs text-slate-500">No AWS, GCP, Azure or OCI accounts connected.</span>}
          {accounts.map((a) => (
            <button key={a.id} className={`${btn} bg-white border border-slate-200 text-slate-700 hover:bg-slate-50`} disabled={!!busy} onClick={() => sync(a)}>
              {busy === a.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {a.name} ({a.provider})
            </button>
          ))}
        </div>
      </div>
      {byCert.size === 0 && <div className={`${card} p-4 text-xs text-slate-500`}>No certificates found in cloud services yet.</div>}
      {[...byCert.values()].map((ls) => (
        <div key={ls[0]!.certificateId} className={card}>
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <div className="font-bold text-sm text-slate-900">{ls[0]!.domain}</div>
            <span className="text-xs text-slate-500">
              {ls.length} location{ls.length > 1 ? 's' : ''}
            </span>
          </div>
          <table className="w-full text-xs">
            <tbody>
              {ls.map((l) => (
                <tr key={l.id} className="border-t border-slate-100 first:border-t-0">
                  <td className="p-3">{label(l.provider)}</td>
                  <td className="p-3">{l.cloudAccountName || '—'}</td>
                  <td className="p-3 font-mono">{l.accountRef || '—'}</td>
                  <td className="p-3 font-mono">{l.region || '—'}</td>
                  <td className="p-3 font-mono break-all text-slate-500">{l.resourceId}</td>
                  <td className="p-3">{l.inUse === null ? '—' : l.inUse ? 'In use' : 'Not in use'}</td>
                  <td className="p-3 text-slate-500">{fmt(l.lastSeenAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
};

// ------------------------------------------------------------------ ACME
const AcmePanel: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const [keys, setKeys] = useState<AcmeEabKey[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [issuers, setIssuers] = useState<{ id: string; name: string }[]>([]);
  const [draft, setDraft] = useState<{ name: string; productId: string; issuer: string; allowedNames: string; maxValidityDays: number } | null>(null);
  const [created, setCreated] = useState<CreatedAcmeEabKey | null>(null);
  const [busy, setBusy] = useState(false);
  const directory = `${API_BASE_URL.replace(/\/$/, '')}/acme/directory`;

  const load = useCallback(async () => {
    try {
      const [k, p, c] = await Promise.all([api.issuance.listAcmeKeys(), api.workflow.listProducts(), api.caIntegrations.list().catch(() => [])]);
      setKeys(k);
      setProducts(p);
      setIssuers((c as any[]).map((x) => ({ id: x.id, name: `${x.name} (${label(x.provider)})` })));
    } catch (e) {
      toast.error('Could not load ACME keys', errMsg(e));
      setKeys([]);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const r = await api.issuance.createAcmeKey({
        name: draft.name.trim(),
        productId: draft.productId || undefined,
        issuer: draft.issuer || 'INTERNAL',
        allowedNames: draft.allowedNames.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean),
        maxValidityDays: draft.maxValidityDays,
      });
      setCreated(r);
      setDraft(null);
      load();
    } catch (e) {
      toast.error('Could not create ACME key', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (k: AcmeEabKey) => {
    if (!confirm(`Revoke ${k.name}? ACME accounts registered with it stop working.`)) return;
    try {
      await api.issuance.revokeAcmeKey(k.id);
      toast.success('ACME key revoked', k.name);
      load();
    } catch (e) {
      toast.error('Could not revoke', errMsg(e));
    }
  };

  if (!keys) return <Loader2 className="h-5 w-5 animate-spin text-slate-400" />;
  const certManager = created
    ? `apiVersion: v1
kind: Secret
metadata:
  name: certflow-eab
  namespace: cert-manager
stringData:
  secret: ${created.hmacKey}
---
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: certflow
spec:
  acme:
    server: ${directory}
    privateKeySecretRef:
      name: certflow-account-key
    externalAccountBinding:
      keyID: ${created.kid}
      keySecretRef:
        name: certflow-eab
        key: secret
    solvers:
      - http01:
          ingress:
            ingressClassName: nginx`
    : '';
  const certbot = created ? `certbot certonly --server ${directory} --eab-kid ${created.kid} --eab-hmac-key ${created.hmacKey} -d <name>` : '';
  return (
    <div className="space-y-4">
      <div className={`${card} p-4`}>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-bold text-slate-900 text-sm">ACME directory</h2>
            <p className="text-xs text-slate-500">cert-manager, certbot and load balancers request certificates here. Each key is bound to a product (or an allow-list) and an issuer.</p>
          </div>
          {canManage && (
            <button className={`${btn} bg-blue-600 text-white hover:bg-blue-700`} onClick={() => setDraft({ name: '', productId: '', issuer: 'INTERNAL', allowedNames: '', maxValidityDays: 90 })}>
              <Plus className="h-4 w-4" /> New key
            </button>
          )}
        </div>
        <div className="mt-3 flex items-center gap-2 font-mono text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
          <span className="break-all">{directory}</span>
          <button className="text-slate-400 hover:text-slate-700" onClick={() => copy(directory)}>
            <Copy className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {draft && (
        <div className={`${card} p-4 grid grid-cols-1 md:grid-cols-2 gap-3`}>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Name</label>
            <input className={input} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="prod-cluster cert-manager" />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Product</label>
            <select className={input} value={draft.productId} onChange={(e) => setDraft({ ...draft, productId: e.target.value })}>
              <option value="">— none (use the allow-list) —</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Issuer</label>
            <select className={input} value={draft.issuer} onChange={(e) => setDraft({ ...draft, issuer: e.target.value })}>
              <option value="INTERNAL">CertFlow internal CA</option>
              {issuers.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Max validity (days)</label>
            <input type="number" min={1} max={397} className={input} value={draft.maxValidityDays} onChange={(e) => setDraft({ ...draft, maxValidityDays: Number(e.target.value) })} />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Allowed names (optional; empty = the product's domains)</label>
            <input className={`${input} font-mono`} value={draft.allowedNames} onChange={(e) => setDraft({ ...draft, allowedNames: e.target.value })} placeholder="*.apps.example.com, api.example.com" />
          </div>
          <div className="md:col-span-2 flex justify-end gap-2">
            <button className={`${btn} bg-white border border-slate-200 text-slate-600`} onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button className={`${btn} bg-blue-600 text-white`} disabled={busy || !draft.name.trim() || (!draft.productId && !draft.allowedNames.trim())} onClick={create}>
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Create key
            </button>
          </div>
        </div>
      )}

      {created && (
        <div className={`${card} p-4 space-y-3 border-amber-300`}>
          <div className="text-sm font-bold text-amber-800">Copy the HMAC key now. It is not shown again.</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
            <div>
              <div className="text-slate-400 uppercase text-[10px] font-bold">Key ID (kid)</div>
              <div className="font-mono break-all">
                {created.kid}{' '}
                <button className="text-slate-400 hover:text-slate-700" onClick={() => copy(created.kid)}>
                  <Copy className="inline h-3 w-3" />
                </button>
              </div>
            </div>
            <div>
              <div className="text-slate-400 uppercase text-[10px] font-bold">HMAC key</div>
              <div className="font-mono break-all">
                {created.hmacKey}{' '}
                <button className="text-slate-400 hover:text-slate-700" onClick={() => copy(created.hmacKey)}>
                  <Copy className="inline h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-400">
              cert-manager
              <button className="text-slate-400 hover:text-slate-700" onClick={() => copy(certManager)}>
                <Copy className="h-3 w-3" />
              </button>
            </div>
            <pre className="text-[11px] bg-slate-900 text-slate-100 rounded-xl p-3 overflow-x-auto">{certManager}</pre>
          </div>
          <div>
            <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-400">
              certbot
              <button className="text-slate-400 hover:text-slate-700" onClick={() => copy(certbot)}>
                <Copy className="h-3 w-3" />
              </button>
            </div>
            <pre className="text-[11px] bg-slate-900 text-slate-100 rounded-xl p-3 overflow-x-auto">{certbot}</pre>
          </div>
          <div className="flex justify-end">
            <button className={`${btn} bg-white border border-slate-200 text-slate-600`} onClick={() => setCreated(null)}>
              Done
            </button>
          </div>
        </div>
      )}

      <div className={card}>
        {keys.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">No ACME keys yet.</p>
        ) : (
          <table className="w-full text-xs">
            <thead className="text-left text-slate-400 uppercase text-[10px]">
              <tr>
                <th className="p-3">Name</th>
                <th className="p-3">Key ID</th>
                <th className="p-3">Scope</th>
                <th className="p-3">Issuer</th>
                <th className="p-3">Accounts</th>
                <th className="p-3">Status</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id} className="border-t border-slate-100">
                  <td className="p-3 font-bold text-slate-800">{k.name}</td>
                  <td className="p-3 font-mono">{k.kid}</td>
                  <td className="p-3">{k.allowedNames.length ? <span className="font-mono">{k.allowedNames.join(', ')}</span> : k.productName || '—'}</td>
                  <td className="p-3">
                    {k.issuer === 'INTERNAL' ? 'Internal CA' : issuers.find((i) => i.id === k.issuer)?.name || k.issuer} · {k.maxValidityDays}d
                  </td>
                  <td className="p-3">
                    {k.accounts}
                    {k.usedAt && <div className="text-slate-400">last {fmt(k.usedAt)}</div>}
                  </td>
                  <td className="p-3">
                    <span className={pill(STATUS_STYLE[k.status])}>{k.status}</span>
                  </td>
                  <td className="p-3 text-right">
                    {canManage && k.status === 'ACTIVE' && (
                      <button className={`${btn} text-rose-600 hover:bg-rose-50`} onClick={() => revoke(k)}>
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
