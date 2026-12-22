import React, { useCallback, useEffect, useState } from 'react';
import { Server, RefreshCw, AlertTriangle, CheckCircle2, XCircle, Clock, X, Eye, LayoutGrid, Boxes, ListChecks } from 'lucide-react';
import { toast, Skeleton, SegmentTabs } from '@clm/ui';
import { GatewayJobType } from '@clm/shared-types';
import { api } from '../../config/api';
import { CustomerMainGateways } from './CustomerMainGateways';

/**
 * Main gateway (hub) monitoring for platform staff. View-only: customers own their jobs
 * and act on them in the Tenant Portal. Job payloads and keys are never shown here.
 */

async function get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const qs = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => v !== undefined && v !== '' && qs.set(k, String(v)));
  const res = await api.http.raw(`admin/hub/${path}${qs.toString() ? `?${qs}` : ''}`);
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || `Request failed (${res.status})`);
  return res.json();
}

const card = 'bg-white rounded-2xl border border-slate-200 p-5';
const sel = 'px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white';
const when = (d?: string | null) => (d ? new Date(d).toLocaleString() : '—');
const ago = (d?: string | null) => {
  if (!d) return 'never';
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
const daysLeft = (d?: string | null) => (d ? Math.floor((new Date(d).getTime() - Date.now()) / 86400000) : null);

const STATUS_STYLE: Record<string, string> = {
  SCHEDULED: 'bg-slate-100 text-slate-700',
  DELIVERED: 'bg-sky-100 text-sky-800',
  IN_PROGRESS: 'bg-indigo-100 text-indigo-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  FAILED: 'bg-red-100 text-red-800',
  CANCELLED: 'bg-slate-100 text-slate-500',
  EXPIRED: 'bg-amber-100 text-amber-800',
  HEALTHY: 'bg-emerald-100 text-emerald-800',
  LATE: 'bg-amber-100 text-amber-800',
  MISSED: 'bg-orange-100 text-orange-800',
  OFFLINE: 'bg-red-100 text-red-800',
  UNKNOWN: 'bg-slate-100 text-slate-600',
};
const STATUS_LABEL: Record<string, string> = { DELIVERED: 'WAITING ON SUBSTATION', IN_PROGRESS: 'IN PROGRESS' };
const Badge: React.FC<{ s: string }> = ({ s }) => (
  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${STATUS_STYLE[s] || 'bg-slate-100'}`}>{STATUS_LABEL[s] || s}</span>
);
const Stat: React.FC<{ label: string; value: React.ReactNode; tone?: string; onClick?: () => void }> = ({ label, value, tone = 'text-slate-900', onClick }) => (
  <button type="button" onClick={onClick} disabled={!onClick}
    className={`text-left rounded-xl border border-slate-200 px-3 py-2.5 bg-slate-50/50 ${onClick ? 'hover:border-slate-400 cursor-pointer' : 'cursor-default'}`}>
    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
    <div className={`text-xl font-bold ${tone}`}>{value}</div>
  </button>
);

type Tab = 'overview' | 'gateways' | 'substations' | 'jobs';
type View = 'upcoming' | 'stuck' | 'failed' | 'all';
const VIEWS: Array<{ id: View; label: string }> = [
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'stuck', label: 'Stuck' },
  { id: 'failed', label: 'Failed / Expired' },
  { id: 'all', label: 'All jobs' },
];
const RANGES: Record<string, number | undefined> = { '24h': 1, '7d': 7, '30d': 30, any: undefined };
const JOB_TYPES = Object.values(GatewayJobType);
const PAGE = 25;

export const MainGatewayView: React.FC = () => {
  const [status, setStatus] = useState<any>(null);
  const [subs, setSubs] = useState<any[]>([]);
  const [tenants, setTenants] = useState<Array<{ id: string; name: string }>>([]);
  const [jobs, setJobs] = useState<{ total: number; items: any[] }>({ total: 0, items: [] });
  const [tab, setTab] = useState<Tab>('overview');
  const [mainGatewayId, setMainGatewayId] = useState('');
  const [customerMgs, setCustomerMgs] = useState<any>(null);
  const [view, setView] = useState<View>('upcoming');
  const [range, setRange] = useState('7d');
  const [tenantId, setTenantId] = useState('');
  const [gatewayId, setGatewayId] = useState('');
  const [type, setType] = useState('');
  const [offset, setOffset] = useState(0);
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const loadJobs = useCallback(() => {
    const days = view === 'upcoming' ? RANGES[range] : undefined;
    return get<{ total: number; items: any[] }>('jobs', {
      view, tenantId, gatewayId, mainGatewayId, type, limit: PAGE, offset,
      to: days ? new Date(Date.now() + days * 86400000).toISOString() : undefined,
    }).then(setJobs);
  }, [view, range, tenantId, gatewayId, mainGatewayId, type, offset]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [st, sb, tn, cm] = await Promise.all([
        get<any>('status'), get<any[]>('substations', { tenantId, mainGatewayId }), get<any[]>('tenants'),
        api.http.raw('admin/main-gateways').then((r: Response) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      setCustomerMgs(cm);
      setStatus(st);
      setSubs(sb);
      setTenants(tn);
      await loadJobs();
    } catch (e: any) {
      toast.error('Could not load main gateway data', e?.message);
    } finally {
      setLoading(false);
    }
  }, [loadJobs, tenantId, mainGatewayId]);

  useEffect(() => {
    loadAll();
    const t = setInterval(loadAll, 30000);
    return () => clearInterval(t);
  }, [loadAll]);

  const openJob = (id: string) => get<any>(`jobs/${id}`).then(setDetail).catch((e) => toast.error('Could not load job', e?.message));
  const pick = (v: View) => { setView(v); setOffset(0); setTab('jobs'); };
  const showSubstations = (id: string) => { setMainGatewayId(id); setTenantId(''); setGatewayId(''); setTab('substations'); };
  const mgName = (id: string) => (id === 'shared' ? 'Shared main gateway' : subs.find((x) => x.mainGatewayId === id)?.mainGatewayName || 'this main gateway');

  const hub = status?.hubs?.[0];
  const st = status?.state;
  const j = status?.jobs || {};
  const s = status?.substations || {};
  // Customer-owned main gateways (dedicated / on-premises), loaded with the page so the badges and filters are right on every tab.
  const owned: any[] = (customerMgs?.mainGateways || []).filter((m: any) => !['REJECTED', 'DECOMMISSIONED'].includes(m.status));
  const mgOptions = owned.map((m: any) => ({ id: m.id, name: `${m.name} (${m.tenantName})` }));
  const mgTotal = 1 + owned.length;
  const mgUp = (st === 'UP' ? 1 : 0) + owned.filter((m: any) => m.status === 'ACTIVE' && m.hub?.state === 'UP').length;
  const waiting = customerMgs?.counts?.REQUESTED || 0;
  const attention: Array<{ text: string; go: () => void }> = [];
  if (status && st !== 'UP') attention.push({ text: 'The shared main gateway is not reporting. Substations cannot receive jobs.', go: () => setTab('gateways') });
  if (waiting) attention.push({ text: `${waiting} main gateway request${waiting === 1 ? '' : 's'} waiting for approval.`, go: () => setTab('gateways') });
  if (j.failed24h) attention.push({ text: `${j.failed24h} job${j.failed24h === 1 ? '' : 's'} failed in the last 24 hours.`, go: () => pick('failed') });
  if (j.stuck) attention.push({ text: `${j.stuck} job${j.stuck === 1 ? ' is' : 's are'} stuck, usually because a substation is offline.`, go: () => pick('stuck') });
  if ((s.OFFLINE ?? 0) + (s.MISSED ?? 0) > 0) attention.push({ text: `${(s.OFFLINE ?? 0) + (s.MISSED ?? 0)} substation(s) offline or missed their check-in.`, go: () => setTab('substations') });
  if (status?.warnings?.substationCertsExpiring > 0) attention.push({ text: `${status.warnings.substationCertsExpiring} substation certificate(s) did not renew and expire within 6 days.`, go: () => setTab('substations') });
  const caDays = daysLeft(hub?.caCertExpiresAt);
  const srvDays = daysLeft(hub?.serverCertExpiresAt);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500 flex items-center gap-1.5">
          <Eye className="h-3.5 w-3.5" /> Job monitoring is view only. Customers manage their own jobs in the Tenant Portal. Job contents and keys are never shown here.
        </p>
        <button type="button" onClick={loadAll} disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white cursor-pointer disabled:opacity-50">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <SegmentTabs ariaLabel="Main gateway sections" value={tab} onChange={(id) => setTab(id)} tabs={[
        { id: 'overview', label: 'Overview', icon: <LayoutGrid className="h-3.5 w-3.5" /> },
        { id: 'gateways', label: 'Main gateways', icon: <Server className="h-3.5 w-3.5" />, badge: { n: mgTotal, tone: waiting ? 'bg-amber-200 text-amber-900' : undefined } },
        { id: 'substations', label: 'Substations', icon: <Boxes className="h-3.5 w-3.5" />, badge: { n: s.total ?? 0 } },
        { id: 'jobs', label: 'Jobs', icon: <ListChecks className="h-3.5 w-3.5" />, badge: { n: (j.scheduled ?? 0) + (j.delivered ?? 0), tone: j.failed24h ? 'bg-red-100 text-red-800' : undefined } },
      ]} />

      {/* Overview: what needs attention, in one glance */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Main gateways up" value={`${mgUp} of ${mgTotal}`} tone={mgUp === mgTotal ? 'text-emerald-700' : 'text-red-700'} onClick={() => setTab('gateways')} />
            <Stat label="Substations healthy" value={`${s.HEALTHY ?? 0} of ${s.total ?? 0}`} tone={(s.HEALTHY ?? 0) === (s.total ?? 0) ? 'text-emerald-700' : 'text-amber-700'} onClick={() => { setMainGatewayId(''); setTab('substations'); }} />
            <Stat label="Failed jobs (24h)" value={j.failed24h ?? '—'} tone={j.failed24h ? 'text-red-700' : 'text-slate-900'} onClick={() => pick('failed')} />
            <Stat label="Requests waiting" value={waiting} tone={waiting ? 'text-amber-700' : 'text-slate-900'} onClick={() => setTab('gateways')} />
          </div>
          {attention.length > 0 ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-900"><AlertTriangle className="h-4 w-4" /> Needs attention</div>
              <ul className="mt-2 space-y-1.5">
                {attention.map((a) => (
                  <li key={a.text} className="flex items-center justify-between gap-3 text-xs text-amber-900">
                    <span>{a.text}</span>
                    <button type="button" onClick={a.go} className="font-bold underline cursor-pointer whitespace-nowrap">View</button>
                  </li>
                ))}
              </ul>
            </div>
          ) : status && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" /> Everything is running normally.
            </div>
          )}
      {/* Shared main gateway details */}
      <div className={card}>
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className={`p-2.5 rounded-xl ${st === 'UP' ? 'bg-emerald-100' : 'bg-red-100'}`}>
              <Server className={`h-6 w-6 ${st === 'UP' ? 'text-emerald-700' : 'text-red-700'}`} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Shared main gateway (hub)</h3>
              <div className="flex items-center gap-2 mt-0.5">
                {st === 'UP' && <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> Up</span>}
                {st === 'DOWN' && <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700"><XCircle className="h-3.5 w-3.5" /> Down</span>}
                {st === 'NOT_REPORTING' && <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700"><XCircle className="h-3.5 w-3.5" /> Not reporting</span>}
                {!st && <Skeleton className="h-4 w-16" />}
                {hub && <span className="text-xs text-slate-500">last check-in {ago(hub.lastHeartbeatAt)}</span>}
              </div>
            </div>
          </div>
          {status?.hubs?.length > 1 && <span className="text-xs text-slate-500">{status.hubs.filter((h: any) => h.up).length} of {status.hubs.length} hub instances up</span>}
        </div>
        {st === 'NOT_REPORTING' && (
          <p className="mt-3 text-xs text-red-700">No hub has checked in during the last 7 days. Substations cannot receive jobs until a hub is running.</p>
        )}
        {hub && (
          <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div><div className="text-slate-500">Version</div><div className="font-semibold">{hub.version}</div></div>
            <div><div className="text-slate-500">Host</div><div className="font-semibold truncate" title={hub.instanceId}>{hub.hostname} {hub.listenAddr}</div></div>
            <div><div className="text-slate-500">Running since</div><div className="font-semibold">{when(hub.startedAt)}</div></div>
            <div><div className="text-slate-500">Since start</div><div className="font-semibold">{hub.stats?.polls ?? 0} polls · {hub.stats?.jobsDelivered ?? 0} jobs sent · {hub.stats?.errors ?? 0} errors</div></div>
            <div><div className="text-slate-500">Substation CA certificate</div>
              <div className={`font-semibold ${caDays !== null && caDays < 30 ? 'text-red-700' : ''}`}>{when(hub.caCertExpiresAt)} ({caDays} days)</div></div>
            <div><div className="text-slate-500">Hub TLS certificate</div>
              <div className={`font-semibold ${srvDays !== null && srvDays < 30 ? 'text-red-700' : ''}`}>{when(hub.serverCertExpiresAt)} ({srvDays} days)</div></div>
            <div className="col-span-2"><div className="text-slate-500">Job-signing key fingerprint</div><div className="font-mono text-[11px] truncate">{hub.signingKeyFingerprint}</div></div>
          </div>
        )}
      </div>

        </div>
      )}

      {tab === 'gateways' && <CustomerMainGateways status={status} onShowSubstations={showSubstations} onChanged={loadAll} />}

      {tab === 'substations' && (
      <div className={card}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">Substations</h3>
            <select aria-label="Main gateway" className={sel} value={mainGatewayId} onChange={(e) => setMainGatewayId(e.target.value)}>
              <option value="">All main gateways</option>
              <option value="shared">Shared main gateway</option>
              {mgOptions.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <select aria-label="Customer" className={sel} value={tenantId} onChange={(e) => { setTenantId(e.target.value); setGatewayId(''); }}>
              <option value="">All customers</option>
              {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            {(mainGatewayId || tenantId) && (
              <button type="button" className="text-xs text-slate-500 underline cursor-pointer" onClick={() => { setMainGatewayId(''); setTenantId(''); }}>Clear filters</button>
            )}
          </div>
          <div className="flex gap-2 text-[11px]">
            {status?.warnings?.substationsOutdated > 0 && (
              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">{status.warnings.substationsOutdated} not on {status.warnings.latestSubstationVersion}</span>
            )}
            {status?.warnings?.substationCertsExpiring > 0 && (
              <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 font-semibold">{status.warnings.substationCertsExpiring} substation certificate(s) did not renew and expire within 6 days</span>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
          <Stat label="Total" value={s.total ?? '—'} />
          <Stat label="Healthy" value={s.HEALTHY ?? '—'} tone="text-emerald-700" />
          <Stat label="Late" value={s.LATE ?? '—'} tone="text-amber-700" />
          <Stat label="Missed" value={s.MISSED ?? '—'} tone="text-orange-700" />
          <Stat label="Offline" value={s.OFFLINE ?? '—'} tone="text-red-700" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500 border-b border-slate-200">
              <tr><th className="py-2 pr-3">Customer</th><th className="pr-3">Substation</th><th className="pr-3">Main gateway</th><th className="pr-3">Location</th><th className="pr-3">Version</th>
                <th className="pr-3">Health</th><th className="pr-3">Last poll</th><th className="pr-3">Pending jobs</th><th className="pr-3">Failed 24h</th><th>Client cert</th></tr>
            </thead>
            <tbody>
              {subs.map((g) => {
                const d = daysLeft(g.clientCertExpiresAt);
                return (
                  <tr key={g.id} className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => { setGatewayId(g.id); setTenantId(g.tenantId); pick('all'); }}
                    title="Show this substation's jobs">
                    <td className="py-2 pr-3">{g.tenantName}</td>
                    <td className="pr-3 font-semibold">{g.name}</td>
                    <td className="pr-3">{g.mainGatewayName}</td>
                    <td className="pr-3">{[g.environment, g.locationType === 'ON_PREM' ? 'On-premises' : g.locationType === 'CLOUD' ? 'Cloud' : g.locationType, g.region || g.siteLabel].filter(Boolean).join(' · ')}</td>
                    <td className={`pr-3 ${status?.warnings?.latestSubstationVersion && g.version !== status.warnings.latestSubstationVersion ? 'text-amber-700 font-semibold' : ''}`}>{g.version}</td>
                    <td className="pr-3"><Badge s={g.healthState} /></td>
                    <td className="pr-3">{ago(g.lastPollAt)}</td>
                    <td className="pr-3">{g.pendingJobs}</td>
                    <td className={`pr-3 ${g.failed24h ? 'text-red-700 font-semibold' : ''}`}>{g.failed24h}</td>
                    <td className={d !== null && d < 6 ? 'text-red-700 font-semibold' : ''}>{d === null ? '—' : `${d} days`}</td>
                  </tr>
                );
              })}
              {subs.length === 0 && <tr><td colSpan={10} className="py-6 text-center text-slate-400">No substations here</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      )}

      {tab === 'jobs' && (
      <div className={card}>
        <h3 className="text-sm font-bold text-slate-900 mb-3">Jobs {mainGatewayId && <span className="font-normal text-slate-500">on {mgName(mainGatewayId)}</span>}</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 mb-4">
          <Stat label="Scheduled" value={j.scheduled ?? '—'} onClick={() => pick('upcoming')} />
          <Stat label="Waiting on substation" value={j.delivered ?? '—'} tone="text-sky-700" onClick={() => pick('upcoming')} />
          <Stat label="In progress" value={j.inProgress ?? '—'} tone="text-indigo-700" />
          <Stat label="Completed 24h" value={j.completed24h ?? '—'} tone="text-emerald-700" />
          <Stat label="Failed 24h" value={j.failed24h ?? '—'} tone="text-red-700" onClick={() => pick('failed')} />
          <Stat label="Expired 24h" value={j.expired24h ?? '—'} tone="text-amber-700" onClick={() => pick('failed')} />
          <Stat label={`Stuck (> ${status?.warnings?.stuckAfterMin ?? 15} min late)`} value={j.stuck ?? '—'} tone={j.stuck ? 'text-red-700' : 'text-slate-900'} onClick={() => pick('stuck')} />
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-600 mb-4">
          <Clock className="h-3.5 w-3.5" /> Due: <b>{j.due24h ?? 0}</b> in 24 h · <b>{j.due7d ?? 0}</b> in 7 days · <b>{j.due30d ?? 0}</b> in 30 days
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-3">
          <SegmentTabs ariaLabel="Job views" value={view} onChange={(id) => pick(id)} tabs={VIEWS.map((v) => ({ id: v.id, label: v.label }))} />
          {view === 'upcoming' && (
            <select aria-label="Time range" className={sel} value={range} onChange={(e) => { setRange(e.target.value); setOffset(0); }}>
              <option value="24h">Next 24 hours</option><option value="7d">Next 7 days</option><option value="30d">Next 30 days</option><option value="any">Any time</option>
            </select>
          )}
          <select aria-label="Main gateway" className={sel} value={mainGatewayId} onChange={(e) => { setMainGatewayId(e.target.value); setGatewayId(''); setOffset(0); }}>
            <option value="">All main gateways</option>
            <option value="shared">Shared main gateway</option>
            {mgOptions.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <select aria-label="Customer" className={sel} value={tenantId} onChange={(e) => { setTenantId(e.target.value); setGatewayId(''); setOffset(0); }}>
            <option value="">All customers</option>
            {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select aria-label="Substation" className={sel} value={gatewayId} onChange={(e) => { setGatewayId(e.target.value); setOffset(0); }}>
            <option value="">All substations</option>
            {subs.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <select aria-label="Job type" className={sel} value={type} onChange={(e) => { setType(e.target.value); setOffset(0); }}>
            <option value="">All job types</option>
            {JOB_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          {(tenantId || gatewayId || mainGatewayId || type) && (
            <button type="button" className="text-xs text-slate-500 underline cursor-pointer" onClick={() => { setTenantId(''); setGatewayId(''); setMainGatewayId(''); setType(''); setOffset(0); }}>Clear filters</button>
          )}
        </div>

        {view === 'stuck' && jobs.items.length > 0 && (
          <p className="mb-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5" /> These jobs are past their run time and have not started, usually because the substation is offline. Ask the customer to check the substation.
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500 border-b border-slate-200">
              <tr><th className="py-2 pr-3">Run at</th><th className="pr-3">Customer</th><th className="pr-3">Substation</th><th className="pr-3">Job</th>
                <th className="pr-3">Certificate</th><th className="pr-3">Status</th><th>Error</th></tr>
            </thead>
            <tbody>
              {jobs.items.map((x) => (
                <tr key={x.id} className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => openJob(x.id)}>
                  <td className="py-2 pr-3 whitespace-nowrap">{when(x.notBefore)}</td>
                  <td className="pr-3">{x.tenantName}</td>
                  <td className="pr-3">{x.gatewayName} {x.gatewayHealth !== 'HEALTHY' && <Badge s={x.gatewayHealth} />}</td>
                  <td className="pr-3 font-mono text-[11px]">{x.type}</td>
                  <td className="pr-3">{x.certificateDomain || '—'}</td>
                  <td className="pr-3"><Badge s={x.status} /></td>
                  <td className="text-red-700 truncate max-w-[240px]" title={x.errorMessage || ''}>{x.errorMessage || ''}</td>
                </tr>
              ))}
              {jobs.items.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-slate-400">No jobs</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between mt-3 text-xs text-slate-500">
          <span>{jobs.total === 0 ? '0 jobs' : `${offset + 1}–${Math.min(offset + PAGE, jobs.total)} of ${jobs.total}`}</span>
          <div className="flex gap-2">
            <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40 cursor-pointer">Previous</button>
            <button type="button" disabled={offset + PAGE >= jobs.total} onClick={() => setOffset(offset + PAGE)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40 cursor-pointer">Next</button>
          </div>
        </div>
      </div>

      )}

      {/* Job detail drawer */}
      {detail && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={() => setDetail(null)}>
          <div role="dialog" aria-label="Job details" className="w-full max-w-md h-full bg-white shadow-xl p-5 overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-900">Job details</h3>
              <button type="button" aria-label="Close" onClick={() => setDetail(null)} className="cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between"><span className="text-slate-500">Type</span><span className="font-mono">{detail.type}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Status</span><Badge s={detail.status} /></div>
              <div className="flex justify-between"><span className="text-slate-500">Tenant</span><span>{detail.tenantName}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Substation</span><span>{detail.gatewayName} <Badge s={detail.gatewayHealth} /></span></div>
              <div className="flex justify-between"><span className="text-slate-500">Certificate</span><span>{detail.certificateDomain || '—'}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Attempts</span><span>{detail.attempts}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Expires</span><span>{when(detail.expiresAt)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Job ID</span><span className="font-mono text-[10px]">{detail.id}</span></div>
            </div>
            <h4 className="mt-5 mb-2 text-xs font-bold text-slate-700">Timeline</h4>
            <ol className="text-xs space-y-1.5 border-l-2 border-slate-200 pl-3">
              <li>Created {when(detail.createdAt)}</li>
              <li>Scheduled to run {when(detail.notBefore)}</li>
              <li className={detail.deliveredAt ? '' : 'text-slate-400'}>Delivered to substation {when(detail.deliveredAt)}</li>
              <li className={detail.startedAt ? '' : 'text-slate-400'}>Started {when(detail.startedAt)}</li>
              <li className={detail.completedAt ? '' : 'text-slate-400'}>Finished {when(detail.completedAt)}</li>
            </ol>
            {detail.errorMessage && <p className="mt-4 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">{detail.errorMessage}</p>}
            <h4 className="mt-5 mb-2 text-xs font-bold text-slate-700">Progress events</h4>
            <ul className="text-[11px] space-y-1">
              {(detail.events || []).map((e: any, i: number) => (
                <li key={i} className={e.level === 'ERROR' ? 'text-red-700' : e.level === 'WARN' ? 'text-amber-700' : 'text-slate-600'}>
                  <span className="text-slate-400">{new Date(e.at).toLocaleTimeString()}</span> {e.message}
                </li>
              ))}
              {(detail.events || []).length === 0 && <li className="text-slate-400">No events yet</li>}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
