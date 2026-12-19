import React, { useCallback, useEffect, useState } from 'react';
import { Server, RefreshCw, CheckCircle2, Cloud, Building, AlertTriangle, CalendarClock, ShoppingCart, Gauge, LayoutGrid, Network } from 'lucide-react';
import { toast, CornerPreview, SegmentTabs, SkeletonCard, SkeletonStats, SkeletonTable } from '@clm/ui';
import { api } from '../../config/api';
import { MainGatewaysPanel, MoveSubstationModal } from './MainGatewaysPanel';
import { MainGatewayExample } from './MainGatewayExample';

/**
 * The customer's Main Gateway: one screen for certificates by location, expiries, where
 * they were bought, the plan, substations with their heartbeat, and scheduled jobs.
 * Actions stay on the Certificates and Substations pages; this page only shows.
 */

async function loadOverview(): Promise<any> {
  const res = await api.http.raw('main-gateway/overview');
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || `Request failed (${res.status})`);
  return res.json();
}

const card = 'bg-white rounded-2xl border border-slate-200 p-5';
const when = (d?: string | null) => (d ? new Date(d).toLocaleString() : '—');
const day = (d?: string | null) => (d ? new Date(d).toLocaleDateString() : '—');
const daysLeft = (d: string) => Math.floor((new Date(d).getTime() - Date.now()) / 86400000);
const ago = (d?: string | null) => {
  if (!d) return 'never';
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};

const LOCATION_LABEL: Record<string, string> = {
  AWS: 'AWS', AZURE: 'Azure', GCP: 'Google Cloud', OCI: 'Oracle Cloud', ON_PREM: 'On-premises', K8S: 'Kubernetes', NOT_DEPLOYED: 'Not deployed yet',
};
const STYLE: Record<string, string> = {
  HEALTHY: 'bg-emerald-100 text-emerald-800', LATE: 'bg-amber-100 text-amber-800', MISSED: 'bg-orange-100 text-orange-800',
  OFFLINE: 'bg-red-100 text-red-800', UNKNOWN: 'bg-slate-100 text-slate-600',
  SCHEDULED: 'bg-slate-100 text-slate-700', DELIVERED: 'bg-sky-100 text-sky-800', IN_PROGRESS: 'bg-indigo-100 text-indigo-800',
  FAILED: 'bg-red-100 text-red-800', EXPIRED: 'bg-amber-100 text-amber-800', STUCK: 'bg-red-100 text-red-800',
};
const LABEL: Record<string, string> = { STUCK: 'LATE', DELIVERED: 'ON SUBSTATION', IN_PROGRESS: 'IN PROGRESS', NOT_ENROLLED: 'NOT REGISTERED' };
type Tab = 'OVERVIEW' | 'GATEWAYS' | 'SUBSTATIONS' | 'JOBS';
const JOB_LABEL: Record<string, string> = { INSTALL_CERT: 'Install certificate', SCAN_NETWORK: 'Discover certificates', RENEW_CERT: 'Renew certificate', GENERATE_KEY: 'Create private key' };
const jobName = (t: string) => JOB_LABEL[t] || t.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (m) => m.toUpperCase());
const Badge: React.FC<{ s: string }> = ({ s }) => (
  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${STYLE[s] || 'bg-slate-100 text-slate-600'}`}>{LABEL[s] || s}</span>
);
const Tile: React.FC<{ label: string; value: React.ReactNode; tone?: string; sub?: React.ReactNode }> = ({ label, value, tone = 'text-slate-900', sub }) => (
  <div className="rounded-xl border border-slate-200 px-3 py-2 bg-slate-50/50">
    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
    <div className={`text-lg leading-tight font-bold ${tone}`}>{value}</div>
    {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
  </div>
);
const Bar: React.FC<{ used: number; max?: number | null }> = ({ used, max }) => {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div className="h-1.5 rounded bg-slate-100 overflow-hidden mt-1">
      <div className={`h-full ${pct >= 90 ? 'bg-red-500' : pct >= 75 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
    </div>
  );
};

export const MainGatewayView: React.FC<{ onOpenSubstations?: () => void; onOpenCertificates?: () => void }> = ({ onOpenSubstations, onOpenCertificates }) => {
  const [o, setO] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState<any>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [tab, setTab] = useState<Tab>('OVERVIEW');
  const [openErrors, setOpenErrors] = useState<Set<string>>(new Set());
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setO(await loadOverview());
      setUpdatedAt(new Date());
    } catch (e: any) {
      toast.error('Could not load the main gateway overview', e?.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  if (!o) {
    if (!loading) return <div className="text-sm text-slate-400 p-6">No data</div>;
    return (
      <div className="space-y-6">
        <div className={card}><SkeletonCard lines={1} className="border-0 p-0 shadow-none" /></div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className={`${card} lg:col-span-2 space-y-5`}><SkeletonStats /><SkeletonTable rows={3} columns={4} /></div>
          <SkeletonCard lines={5} />
        </div>
        <div className={card}><SkeletonTable rows={4} columns={6} /></div>
      </div>
    );
  }

  const hubUp = o.hub.state === 'UP';
  const subs: any[] = o.substations;
  const healthy = subs.filter((s) => s.healthState === 'HEALTHY').length;
  const c = o.certificates;
  const j = o.jobs;
  const attention: { text: string; tab: Tab }[] = [];
  if (!hubUp) attention.push({ tab: 'GATEWAYS', text: 'The main gateway cannot be reached. Substations keep running jobs they already have, and new jobs are delivered when the connection is back.' });
  if (subs.length > healthy) attention.push({ tab: 'SUBSTATIONS', text: `${subs.length - healthy} of ${subs.length} substations are not healthy.` });
  if (c.expired) attention.push({ tab: 'OVERVIEW', text: `${c.expired} certificate${c.expired > 1 ? 's have' : ' has'} expired.` });
  if (c.expiring7d) attention.push({ tab: 'OVERVIEW', text: `${c.expiring7d} certificate${c.expiring7d > 1 ? 's expire' : ' expires'} within 7 days.` });
  if (j.stuck) attention.push({ tab: 'JOBS', text: `${j.stuck} job${j.stuck > 1 ? 's are' : ' is'} late and has not started. The substation may be offline.` });
  if (j.failed7d) attention.push({ tab: 'JOBS', text: `${j.failed7d} job${j.failed7d > 1 ? 's' : ''} failed in the last 7 days. A failed install can be retried from its request.` });
  const expiring: any[] = c.expiring;
  const th = 'py-2 pr-3 font-semibold';
  const tabs: { id: Tab; text: string; icon: React.ReactNode; badge?: { n: number; tone: string } }[] = [
    { id: 'OVERVIEW', text: 'Overview', icon: <LayoutGrid className="h-3.5 w-3.5" /> },
    { id: 'GATEWAYS', text: 'Main gateways', icon: <Network className="h-3.5 w-3.5" /> },
    { id: 'SUBSTATIONS', text: 'Substations', icon: <Server className="h-3.5 w-3.5" />, badge: { n: subs.length, tone: 'bg-slate-200 text-slate-700' } },
    { id: 'JOBS', text: 'Scheduled jobs', icon: <CalendarClock className="h-3.5 w-3.5" />, badge: j.failed7d || j.stuck ? { n: j.failed7d + j.stuck, tone: 'bg-red-100 text-red-700' } : undefined },
  ];
  const intro: Record<Tab, string> = {
    OVERVIEW: 'Your certificates by location and source, and what is about to expire.',
    GATEWAYS: 'The main gateways your substations connect through, and your plan limits.',
    SUBSTATIONS: 'The agents installed in your network, and whether each is healthy.',
    JOBS: 'Work sent to your substations: installs, scans and renewals, and anything that failed.',
  };

  return (
    <div className="space-y-4">
      {/* Always visible: the numbers and what needs attention */}
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-500">{updatedAt ? `Updated ${ago(updatedAt.toISOString())}. Refreshes every minute.` : ''}</p>
        <button type="button" onClick={() => { load(); setReloadKey((k) => k + 1); }} disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white cursor-pointer disabled:opacity-50">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Connection" value={hubUp ? 'Connected' : 'Not reachable'} tone={hubUp ? 'text-emerald-700' : 'text-red-700'} sub="Main gateway" />
        <Tile label="Substations" value={`${healthy} of ${subs.length}`} tone={subs.length > healthy ? 'text-amber-700' : 'text-slate-900'} sub="healthy right now" />
        <Tile label="Certificates" value={c.total} sub={c.expiring30d ? `${c.expiring30d} expiring in 30 days` : 'None expiring in 30 days'} tone={c.expired ? 'text-red-700' : 'text-slate-900'} />
        <Tile label="Failed jobs" value={j.failed7d} tone={j.failed7d ? 'text-red-700' : 'text-emerald-700'} sub="in the last 7 days" />
      </div>

      {attention.length > 0 ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3" data-testid="needs-attention">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-900"><AlertTriangle className="h-4 w-4" /> Needs your attention</div>
          <ul className="mt-1.5 space-y-1 text-xs text-amber-900">
            {attention.map((a) => (
              <li key={a.text} className="flex items-start justify-between gap-3">
                <span>{a.text}</span>
                <button type="button" onClick={() => setTab(a.tab)} className="shrink-0 font-semibold text-blue-700 cursor-pointer">View →</button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" /> Everything is running normally.
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <SegmentTabs
          ariaLabel="Main gateway sections"
          value={tab}
          onChange={setTab}
          tabs={tabs.map((t) => ({ id: t.id, label: t.text, icon: t.icon, badge: t.badge }))}
        />
        <p className="text-xs text-slate-500">{intro[tab]}</p>
      </div>

      {tab === 'OVERVIEW' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className={`${card} lg:col-span-2`}>
              <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-1.5"><Cloud className="h-4 w-4" /> Certificates by location</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
                <Tile label="Total" value={c.total} />
                <Tile label="Expired" value={c.expired} tone={c.expired ? 'text-red-700' : 'text-slate-900'} />
                <Tile label="Expiring in 7 days" value={c.expiring7d} tone={c.expiring7d ? 'text-red-700' : 'text-slate-900'} />
                <Tile label="Expiring in 30 days" value={c.expiring30d} tone={c.expiring30d ? 'text-amber-700' : 'text-slate-900'} sub={`${c.autoRenew} on auto-renew`} />
              </div>
              <table className="w-full text-xs">
                <thead className="text-left text-slate-500 border-b border-slate-200">
                  <tr><th className={th}>Location</th><th className={th}>Certificates</th><th className={th}>Expired</th><th className="py-2 font-semibold">Expiring in 30 days</th></tr>
                </thead>
                <tbody>
                  {c.byLocation.map((l: any) => (
                    <tr key={l.location} className="border-b border-slate-100">
                      <td className="py-2 pr-3 font-semibold">
                        <span className="inline-flex items-center gap-1.5">
                          {l.location === 'ON_PREM' ? <Building className="h-3.5 w-3.5 text-slate-400" /> : <Cloud className="h-3.5 w-3.5 text-slate-400" />}
                          {LOCATION_LABEL[l.location] || l.location}
                        </span>
                      </td>
                      <td className="pr-3">{l.count}</td>
                      <td className={`pr-3 ${l.expired ? 'text-red-700 font-semibold' : ''}`}>{l.expired}</td>
                      <td className={l.expiring30d ? 'text-amber-700 font-semibold' : ''}>{l.expiring30d}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[11px] text-slate-400 mt-2">A certificate deployed in more than one place is counted under each location.</p>
            </div>

            <div className="space-y-4">
              <div className={card}>
                <h3 className="text-sm font-bold text-slate-900 mb-2 flex items-center gap-1.5"><ShoppingCart className="h-4 w-4" /> Certificates by source</h3>
                <ul className="space-y-1.5 text-xs">
                  {c.bySource.map((x: any) => (
                    <li key={x.source} className="flex justify-between gap-2"><span className="truncate" title={x.source}>{x.source}</span><b>{x.count}</b></li>
                  ))}
                  {c.bySource.length === 0 && <li className="text-slate-400">None yet</li>}
                </ul>
              </div>
              {o.plan && (
                <div className={card}>
                  <h3 className="text-sm font-bold text-slate-900 mb-2 flex items-center gap-1.5"><Gauge className="h-4 w-4" /> {o.plan.name || o.plan.tier}</h3>
                  <div className="text-xs">Certificates <b>{o.plan.usedCertificates}</b>{o.plan.maxCertificates ? ` of ${o.plan.maxCertificates}` : ''}</div>
                  <Bar used={o.plan.usedCertificates} max={o.plan.maxCertificates} />
                  <div className="text-xs mt-3">Substations <b>{o.plan.usedSubstations}</b>{o.plan.maxGateways ? ` of ${o.plan.maxGateways}` : ''}</div>
                  <Bar used={o.plan.usedSubstations} max={o.plan.maxGateways} />
                </div>
              )}
            </div>
          </div>

          <div className={card}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><AlertTriangle className="h-4 w-4 text-amber-600" /> Expired or expiring within 30 days</h3>
              {onOpenCertificates && <button type="button" onClick={onOpenCertificates} className="text-xs text-blue-600 font-semibold cursor-pointer">All certificates →</button>}
            </div>
            <table className="w-full text-xs">
              <thead className="text-left text-slate-500 border-b border-slate-200">
                <tr><th className={th}>Domain</th><th className={th}>Expires</th><th className={th}>Location</th><th className={th}>Substations</th><th className={th}>Purchased from</th><th className="py-2 font-semibold">Auto-renew</th></tr>
              </thead>
              <tbody>
                {expiring.map((x: any) => {
                  const d = daysLeft(x.notAfter);
                  return (
                    <tr key={x.id} className="border-b border-slate-100">
                      <td className="py-2 pr-3 font-semibold">{x.domain}</td>
                      <td className={`pr-3 whitespace-nowrap ${d < 0 ? 'text-red-700 font-semibold' : d < 7 ? 'text-red-700' : 'text-amber-700'}`}>
                        {day(x.notAfter)} ({d < 0 ? `expired ${-d} d ago` : `${d} days`})
                      </td>
                      <td className="pr-3">{(x.locations || []).map((l: string) => LOCATION_LABEL[l] || l).join(', ') || 'Not deployed yet'}</td>
                      <td className="pr-3">{x.substations || '—'}</td>
                      <td className="pr-3">{x.purchasedFrom || '—'}</td>
                      <td>{x.autoRenew ? 'Yes' : <span className="text-red-700 font-semibold">No</span>}</td>
                    </tr>
                  );
                })}
                {expiring.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-slate-400">Nothing expires in the next 30 days</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'GATEWAYS' && <MainGatewaysPanel onChanged={load} reloadKey={reloadKey} />}

      {tab === 'SUBSTATIONS' && (
        <div className={`${card} ${subs.length === 0 ? 'relative overflow-hidden xl:min-h-[420px]' : ''}`}>
          {subs.length === 0 && <CornerPreview><MainGatewayExample /></CornerPreview>}
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><Server className="h-4 w-4" /> Substations</h3>
            {onOpenSubstations && <button type="button" onClick={onOpenSubstations} className="text-xs text-blue-600 font-semibold cursor-pointer">Manage substations →</button>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-slate-500 border-b border-slate-200">
                <tr><th className={th}>Name</th><th className={th}>Environment</th><th className={th}>Location</th><th className={th}>Main gateway</th><th className={th}>Version</th><th className={th}>Health</th><th className={th}>Last heartbeat</th><th className={th}>Certificates</th><th className={th}>Pending jobs</th><th /></tr>
              </thead>
              <tbody>
                {subs.map((g) => (
                  <tr key={g.id} className="border-b border-slate-100">
                    <td className="py-2 pr-3 font-semibold">{g.name}</td>
                    <td className="pr-3">{g.environment}</td>
                    <td className="pr-3">{[LOCATION_LABEL[g.locationType] || g.locationType, g.region || g.siteLabel].filter(Boolean).join(' · ')}</td>
                    <td className="pr-3">{g.mainGatewayName}</td>
                    <td className="pr-3">{g.version || '—'}</td>
                    <td className="pr-3"><Badge s={g.enrolled ? g.healthState : 'NOT_ENROLLED'} /></td>
                    <td className="pr-3 whitespace-nowrap">{ago(g.lastPollAt)}</td>
                    <td className="pr-3">{g.certificates}</td>
                    <td className="pr-3">{g.pendingJobs}</td>
                    <td>
                      <button type="button" onClick={() => setMoving({ id: g.id, name: g.name, mainGatewayId: g.mainGatewayId ?? null })}
                        className="text-xs text-blue-600 font-semibold cursor-pointer">Move</button>
                    </td>
                  </tr>
                ))}
                {subs.length === 0 && <tr><td colSpan={10} className="py-6 text-center text-slate-400">No substations yet. Register one on the Substations page.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'JOBS' && (
        <div className={card}>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
            <Tile label="Upcoming" value={j.upcoming} />
            <Tile label="Late (not started)" value={j.stuck} tone={j.stuck ? 'text-red-700' : 'text-slate-900'} />
            <Tile label="Running" value={j.inProgress} tone="text-indigo-700" />
            <Tile label="Done (7 days)" value={j.completed7d} tone="text-emerald-700" />
            <Tile label="Failed (7 days)" value={j.failed7d} tone={j.failed7d ? 'text-red-700' : 'text-slate-900'} />
          </div>
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500 border-b border-slate-200">
              <tr><th className={th}>Run at</th><th className={th}>Job</th><th className={th}>Certificate</th><th className={th}>Substation</th><th className={th}>Status</th><th className="py-2 font-semibold">Reason</th></tr>
            </thead>
            <tbody>
              {j.schedule.map((x: any) => {
                const failed = x.status === 'FAILED';
                const long = (x.errorMessage || '').length > 110;
                const open = openErrors.has(x.id);
                return (
                  <tr key={x.id} className={`border-b border-slate-100 align-top ${failed ? 'bg-red-50/40' : ''}`}>
                    <td className="py-2 pr-3 whitespace-nowrap">{when(x.notBefore)}</td>
                    <td className="pr-3 font-semibold">{jobName(x.type)}</td>
                    <td className="pr-3">{x.certificateDomain || '—'}</td>
                    <td className="pr-3">{x.gatewayName} {x.gatewayHealth !== 'HEALTHY' && <Badge s={x.gatewayHealth} />}</td>
                    <td className="pr-3"><Badge s={x.stuck ? 'STUCK' : x.status} /></td>
                    <td className="text-red-700">
                      {x.errorMessage && (
                        <>
                          <span className={open ? 'whitespace-pre-wrap break-words' : ''}>{open || !long ? x.errorMessage : `${x.errorMessage.slice(0, 110)}…`}</span>
                          {long && (
                            <button type="button" className="ml-1 text-blue-600 font-semibold cursor-pointer" onClick={() => setOpenErrors((prev) => { const n = new Set(prev); if (n.has(x.id)) n.delete(x.id); else n.add(x.id); return n; })}>
                              {open ? 'Show less' : 'Show more'}
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {j.schedule.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-slate-400">No scheduled, running or recently failed jobs</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      <MoveSubstationModal substation={moving} onClose={() => setMoving(null)} onMoved={load} />
    </div>
  );
};
