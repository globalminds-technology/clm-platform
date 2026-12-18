import React, { useCallback, useEffect, useState } from 'react';
import { Server, RefreshCw, CheckCircle2, XCircle, Cloud, Building, AlertTriangle, CalendarClock, ShoppingCart, Gauge } from 'lucide-react';
import { toast, CornerPreview, SkeletonCard, SkeletonStats, SkeletonTable } from '@clm/ui';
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
const Badge: React.FC<{ s: string }> = ({ s }) => (
  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${STYLE[s] || 'bg-slate-100 text-slate-600'}`}>{LABEL[s] || s}</span>
);
const Tile: React.FC<{ label: string; value: React.ReactNode; tone?: string; sub?: React.ReactNode }> = ({ label, value, tone = 'text-slate-900', sub }) => (
  <div className="rounded-xl border border-slate-200 px-3 py-2.5 bg-slate-50/50">
    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
    <div className={`text-xl font-bold ${tone}`}>{value}</div>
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
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setO(await loadOverview());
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

  return (
    <div className="space-y-6">
      {/* Status strip */}
      <div className={`${card} flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-3">
          <div className={`p-2.5 rounded-xl ${hubUp ? 'bg-emerald-100' : 'bg-red-100'}`}>
            <Server className={`h-6 w-6 ${hubUp ? 'text-emerald-700' : 'text-red-700'}`} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Main Gateway</h3>
            <div className="text-xs mt-0.5">
              {hubUp ? (
                <span className="inline-flex items-center gap-1 font-bold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> Connected</span>
              ) : (
                <span className="inline-flex items-center gap-1 font-bold text-red-700"><XCircle className="h-3.5 w-3.5" /> Not reachable</span>
              )}
              <span className="text-slate-500"> · {healthy} of {subs.length} substations healthy</span>
            </div>
            {!hubUp && (
              <p className="text-[11px] text-slate-500 mt-1">Substations keep running jobs they already received. New jobs are delivered when the connection is back.</p>
            )}
          </div>
        </div>
        <button type="button" onClick={() => { load(); setReloadKey((k) => k + 1); }} disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white cursor-pointer disabled:opacity-50">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <MainGatewaysPanel onChanged={load} reloadKey={reloadKey} />

      {/* Certificates */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className={`${card} lg:col-span-2`}>
          <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-1.5"><Cloud className="h-4 w-4" /> Certificates by location</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <Tile label="Total" value={c.total} />
            <Tile label="Expired" value={c.expired} tone={c.expired ? 'text-red-700' : 'text-slate-900'} />
            <Tile label="Expiring in 7 days" value={c.expiring7d} tone={c.expiring7d ? 'text-red-700' : 'text-slate-900'} />
            <Tile label="Expiring in 30 days" value={c.expiring30d} tone={c.expiring30d ? 'text-amber-700' : 'text-slate-900'} sub={`${c.autoRenew} on auto-renew`} />
          </div>
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500 border-b border-slate-200">
              <tr><th className="py-2 pr-3">Location</th><th className="pr-3">Certificates</th><th className="pr-3">Expired</th><th>Expiring in 30 days</th></tr>
            </thead>
            <tbody>
              {c.byLocation.map((l: any) => (
                <tr key={l.location} className="border-b border-slate-100">
                  <td className="py-2 pr-3 font-semibold flex items-center gap-1.5">
                    {l.location === 'ON_PREM' ? <Building className="h-3.5 w-3.5 text-slate-400" /> : <Cloud className="h-3.5 w-3.5 text-slate-400" />}
                    {LOCATION_LABEL[l.location] || l.location}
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

        <div className="space-y-6">
          <div className={card}>
            <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-1.5"><ShoppingCart className="h-4 w-4" /> Where they were purchased</h3>
            <ul className="space-y-1.5 text-xs">
              {c.bySource.map((s: any) => (
                <li key={s.source} className="flex justify-between gap-2"><span className="truncate" title={s.source}>{s.source}</span><b>{s.count}</b></li>
              ))}
            </ul>
          </div>
          {o.plan && (
            <div className={card}>
              <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-1.5"><Gauge className="h-4 w-4" /> Current plan</h3>
              <div className="text-sm font-semibold">{o.plan.name || o.plan.tier}</div>
              <div className="text-xs text-slate-500 mb-3">{o.plan.tier}</div>
              <div className="text-xs">Certificates <b>{o.plan.usedCertificates}</b>{o.plan.maxCertificates ? ` of ${o.plan.maxCertificates}` : ''}</div>
              <Bar used={o.plan.usedCertificates} max={o.plan.maxCertificates} />
              <div className="text-xs mt-3">Substations <b>{o.plan.usedSubstations}</b>{o.plan.maxGateways ? ` of ${o.plan.maxGateways}` : ''}</div>
              <Bar used={o.plan.usedSubstations} max={o.plan.maxGateways} />
            </div>
          )}
        </div>
      </div>

      {/* Expiring */}
      <div className={card}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><AlertTriangle className="h-4 w-4 text-amber-600" /> Expired or expiring within 30 days</h3>
          {onOpenCertificates && <button type="button" onClick={onOpenCertificates} className="text-xs text-blue-600 font-semibold cursor-pointer">All certificates →</button>}
        </div>
        <table className="w-full text-xs">
          <thead className="text-left text-slate-500 border-b border-slate-200">
            <tr><th className="py-2 pr-3">Domain</th><th className="pr-3">Expires</th><th className="pr-3">Location</th><th className="pr-3">Substations</th><th className="pr-3">Purchased from</th><th>Auto-renew</th></tr>
          </thead>
          <tbody>
            {c.expiring.map((x: any) => {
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
            {c.expiring.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-slate-400">Nothing expires in the next 30 days</td></tr>}
          </tbody>
        </table>
      </div>

      {/* Substations */}
      <div className={`${card} ${subs.length === 0 ? 'relative overflow-hidden xl:min-h-[420px]' : ''}`}>
        {subs.length === 0 && <CornerPreview><MainGatewayExample /></CornerPreview>}
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><Server className="h-4 w-4" /> Substations</h3>
          {onOpenSubstations && <button type="button" onClick={onOpenSubstations} className="text-xs text-blue-600 font-semibold cursor-pointer">Manage substations →</button>}
        </div>
        <table className="w-full text-xs">
          <thead className="text-left text-slate-500 border-b border-slate-200">
            <tr><th className="py-2 pr-3">Name</th><th className="pr-3">Environment</th><th className="pr-3">Location</th><th className="pr-3">Main gateway</th><th className="pr-3">Version</th><th className="pr-3">Health</th><th className="pr-3">Last heartbeat</th><th className="pr-3">Certificates</th><th className="pr-3">Pending jobs</th><th></th></tr>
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
                <td className="pr-3">{ago(g.lastPollAt)}</td>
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

      <MoveSubstationModal substation={moving} onClose={() => setMoving(null)} onMoved={load} />

      {/* Scheduled jobs */}
      <div className={card}>
        <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-1.5"><CalendarClock className="h-4 w-4" /> Scheduled jobs</h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
          <Tile label="Upcoming" value={j.upcoming} />
          <Tile label="Late (not started)" value={j.stuck} tone={j.stuck ? 'text-red-700' : 'text-slate-900'} />
          <Tile label="Running" value={j.inProgress} tone="text-indigo-700" />
          <Tile label="Done (7 days)" value={j.completed7d} tone="text-emerald-700" />
          <Tile label="Failed (7 days)" value={j.failed7d} tone={j.failed7d ? 'text-red-700' : 'text-slate-900'} />
        </div>
        <table className="w-full text-xs">
          <thead className="text-left text-slate-500 border-b border-slate-200">
            <tr><th className="py-2 pr-3">Run at</th><th className="pr-3">Job</th><th className="pr-3">Certificate</th><th className="pr-3">Substation</th><th className="pr-3">Status</th><th>Error</th></tr>
          </thead>
          <tbody>
            {j.schedule.map((x: any) => (
              <tr key={x.id} className="border-b border-slate-100">
                <td className="py-2 pr-3 whitespace-nowrap">{when(x.notBefore)}</td>
                <td className="pr-3 font-mono text-[11px]">{x.type}</td>
                <td className="pr-3">{x.certificateDomain || '—'}</td>
                <td className="pr-3">{x.gatewayName} {x.gatewayHealth !== 'HEALTHY' && <Badge s={x.gatewayHealth} />}</td>
                <td className="pr-3"><Badge s={x.stuck ? 'STUCK' : x.status} /></td>
                <td className="text-red-700 truncate max-w-[240px]" title={x.errorMessage || ''}>{x.errorMessage || ''}</td>
              </tr>
            ))}
            {j.schedule.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-slate-400">No scheduled, running or recently failed jobs</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
};
