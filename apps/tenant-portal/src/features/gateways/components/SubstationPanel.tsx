import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Ban, Clock, Loader2, MapPin, Radar, RefreshCw, ShieldCheck, X } from 'lucide-react';
import {
  GatewayEnvironment,
  GatewayLocationType,
  type GatewayJob,
  type GatewayJobDetail,
  type GatewaySummary,
} from '@clm/shared-types';
import { toast } from '@clm/ui';
import { api } from '../../../config/api';

interface SubstationPanelProps {
  gatewayId: string;
  canOperate: boolean;
}

const HEALTH_STYLE: Record<string, string> = {
  HEALTHY: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  LATE: 'bg-amber-50 text-amber-700 border-amber-200',
  MISSED: 'bg-orange-50 text-orange-700 border-orange-200',
  OFFLINE: 'bg-rose-50 text-rose-700 border-rose-200',
  UNKNOWN: 'bg-slate-50 text-slate-600 border-slate-200',
};

const STATUS_STYLE: Record<string, string> = {
  SCHEDULED: 'bg-slate-50 text-slate-700 border-slate-200',
  DELIVERED: 'bg-blue-50 text-blue-700 border-blue-200',
  IN_PROGRESS: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  EXPIRED: 'bg-orange-50 text-orange-700 border-orange-200',
  CANCELLED: 'bg-slate-100 text-slate-500 border-slate-200',
};

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : '—');
const ago = (iso: string | null | undefined) => {
  if (!iso) return 'never';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
};
const pill = (cls: string | undefined) => `px-2 py-0.5 rounded-full text-[10px] font-bold border ${cls}`;

/** Go substation view: health from its poll interval, job counters, jobs and discovery. */
export const SubstationPanel: React.FC<SubstationPanelProps> = ({ gatewayId, canOperate }) => {
  const [summary, setSummary] = useState<GatewaySummary | null>(null);
  const [jobs, setJobs] = useState<GatewayJob[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [selected, setSelected] = useState<GatewayJobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [targets, setTargets] = useState('');
  const [paths, setPaths] = useState('');
  const [scanAt, setScanAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [editPlacement, setEditPlacement] = useState(false);
  const [placement, setPlacement] = useState<Record<string, any>>({});

  const load = useCallback(async () => {
    try {
      const [s, j] = await Promise.all([
        api.gateways.getSummary(gatewayId),
        api.gateways.listJobs(gatewayId, { status: statusFilter || undefined, limit: 100 }),
      ]);
      setSummary(s);
      setJobs(j);
    } catch (err: any) {
      toast.error('Could not load substation', err.message);
    } finally {
      setLoading(false);
    }
  }, [gatewayId, statusFilter]);

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  const openJob = async (id: string) => {
    try {
      setSelected(await api.gateways.getJob(gatewayId, id));
    } catch (err: any) {
      toast.error('Could not load job', err.message);
    }
  };

  const cancelJob = async (id: string) => {
    try {
      await api.gateways.cancelJob(gatewayId, id);
      toast.success('Job cancelled', 'The substation drops it on its next poll.');
      setSelected(null);
      load();
    } catch (err: any) {
      toast.error('Cancel failed', err.message);
    }
  };

  const submitDiscovery = async (e: React.FormEvent) => {
    e.preventDefault();
    const split = (v: string) => v.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
    setSubmitting(true);
    try {
      const created = await api.gateways.createDiscoveryJob(gatewayId, {
        targets: split(targets).length ? split(targets) : undefined,
        paths: split(paths).length ? split(paths) : undefined,
        notBefore: scanAt ? new Date(scanAt).toISOString() : undefined,
      });
      toast.success('Discovery scheduled', `${created.length} job(s). Results appear in the certificate inventory.`);
      setTargets('');
      setPaths('');
      setScanAt('');
      load();
    } catch (err: any) {
      toast.error('Could not schedule discovery', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const savePlacement = async () => {
    try {
      const body: Record<string, any> = { ...placement };
      if (body.pollIntervalSec) body.pollIntervalSec = Number(body.pollIntervalSec);
      if (body.prefetchWindowDays) body.prefetchWindowDays = Number(body.prefetchWindowDays);
      setSummary(await api.gateways.updatePlacement(gatewayId, body));
      setEditPlacement(false);
      toast.success('Saved', 'Substation settings updated.');
    } catch (err: any) {
      toast.error('Could not save', err.message);
    }
  };

  if (loading && !summary) {
    return (
      <div className="bg-white rounded-[28px] soft-card p-6 flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading substation…
      </div>
    );
  }
  if (!summary) return null;

  const c = summary.counters;
  const certDays = summary.clientCertExpiresAt
    ? Math.floor((new Date(summary.clientCertExpiresAt).getTime() - Date.now()) / 86400000)
    : null;
  const tiles = [
    { label: 'Allocated (30 d)', value: c.allocated, cls: 'text-slate-900' },
    { label: 'Pending', value: c.pending, cls: 'text-blue-700' },
    { label: 'In progress', value: c.inProgress, cls: 'text-indigo-700' },
    { label: 'Completed', value: c.completed, cls: 'text-emerald-700' },
    { label: 'Failed / expired', value: c.failed, cls: 'text-rose-700' },
  ];

  return (
    <div className="space-y-6" data-testid="substation-panel">
      {/* Identity, location, health */}
      <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            <h4 className="text-sm font-extrabold text-slate-900">Substation</h4>
            <span className={pill(HEALTH_STYLE[summary.healthState] || HEALTH_STYLE.UNKNOWN)} data-testid="health-state">
              {summary.healthState}
            </span>
            {summary.updateAvailable && (
              <span className={pill('bg-amber-50 text-amber-700 border-amber-200')}>Update to v{summary.latestVersion}</span>
            )}
          </div>
          <button
            type="button"
            onClick={load}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <Info label="Location" icon={<MapPin className="h-3.5 w-3.5" />}>
            {summary.environment} · {summary.locationType}
            {summary.region ? ` · ${summary.region}` : ''}
            {summary.siteLabel ? ` · ${summary.siteLabel}` : ''}
          </Info>
          <Info label="Version / OS">
            v{summary.version} {summary.os ? `· ${summary.os}` : ''}
          </Info>
          <Info label="Last poll" icon={<Clock className="h-3.5 w-3.5" />}>
            {ago(summary.lastPollAt)} · every {Math.round(summary.pollIntervalSec / 60)} min
          </Info>
          <Info label="Client certificate">
            {certDays === null ? '—' : certDays < 0 ? 'expired' : `${certDays} days left (auto-rotates)`}
          </Info>
        </div>

        {canOperate && !editPlacement && (
          <button
            type="button"
            onClick={() => {
              setPlacement({
                environment: summary.environment,
                locationType: summary.locationType,
                region: summary.region ?? '',
                siteLabel: summary.siteLabel ?? '',
                pollIntervalSec: summary.pollIntervalSec,
                prefetchWindowDays: summary.prefetchWindowDays,
              });
              setEditPlacement(true);
            }}
            className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
          >
            Edit location and polling
          </button>
        )}
        {editPlacement && (
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-2 text-xs items-end">
            <Field label="Environment">
              <select className="input-sm" value={placement.environment} onChange={(e) => setPlacement({ ...placement, environment: e.target.value })}>
                {Object.values(GatewayEnvironment).map((v) => <option key={v}>{v}</option>)}
              </select>
            </Field>
            <Field label="Location">
              <select className="input-sm" value={placement.locationType} onChange={(e) => setPlacement({ ...placement, locationType: e.target.value })}>
                {Object.values(GatewayLocationType).map((v) => <option key={v}>{v}</option>)}
              </select>
            </Field>
            <Field label="Region">
              <input className="input-sm" value={placement.region} onChange={(e) => setPlacement({ ...placement, region: e.target.value })} />
            </Field>
            <Field label="Site">
              <input className="input-sm" value={placement.siteLabel} onChange={(e) => setPlacement({ ...placement, siteLabel: e.target.value })} />
            </Field>
            <Field label="Poll (sec, 60–900)">
              <input className="input-sm" type="number" min={60} max={900} value={placement.pollIntervalSec} onChange={(e) => setPlacement({ ...placement, pollIntervalSec: e.target.value })} />
            </Field>
            <Field label="Prefetch (days)">
              <input className="input-sm" type="number" min={1} max={90} value={placement.prefetchWindowDays} onChange={(e) => setPlacement({ ...placement, prefetchWindowDays: e.target.value })} />
            </Field>
            <div className="col-span-2 lg:col-span-6 flex gap-2">
              <button type="button" onClick={savePlacement} className="px-3 py-1.5 rounded-xl bg-blue-600 text-white font-bold cursor-pointer">Save</button>
              <button type="button" onClick={() => setEditPlacement(false)} className="px-3 py-1.5 rounded-xl bg-slate-100 font-bold cursor-pointer">Cancel</button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3" data-testid="job-counters">
          {tiles.map((t) => (
            <div key={t.label} className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <div className={`text-xl font-extrabold ${t.cls}`}>{t.value}</div>
              <div className="text-[11px] text-slate-500 font-semibold">{t.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Discovery */}
      {canOperate && (
        <form onSubmit={submitDiscovery} className="bg-white rounded-[28px] soft-card p-6 space-y-3">
          <div className="flex items-center gap-2">
            <Radar className="h-4 w-4 text-emerald-600" />
            <h4 className="text-sm font-extrabold text-slate-900">Discover certificates</h4>
          </div>
          <p className="text-xs text-slate-500">
            The substation scans from inside your network on its next poll. Found certificates are added to the inventory as monitored.
          </p>
          <div className="grid lg:grid-cols-3 gap-3 text-xs">
            <Field label="Hosts (host or host:port, comma or newline separated)">
              <textarea className="input-sm h-20" value={targets} onChange={(e) => setTargets(e.target.value)} placeholder="10.0.1.15:443, shop.internal" />
            </Field>
            <Field label="Files or directories (absolute paths)">
              <textarea className="input-sm h-20" value={paths} onChange={(e) => setPaths(e.target.value)} placeholder="/etc/nginx/ssl" />
            </Field>
            <Field label="Run at (optional, default: next poll)">
              <input className="input-sm" type="datetime-local" value={scanAt} onChange={(e) => setScanAt(e.target.value)} />
            </Field>
          </div>
          <button
            type="submit"
            disabled={submitting || (!targets.trim() && !paths.trim())}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}
            Schedule scan
          </button>
        </form>
      )}

      {/* Jobs */}
      <div className="bg-white rounded-[28px] soft-card p-6 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h4 className="text-sm font-extrabold text-slate-900">Jobs</h4>
          <select className="input-sm w-44 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter jobs by status">
            <option value="">All statuses</option>
            {Object.keys(STATUS_STYLE).map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        {jobs.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">No jobs yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs" data-testid="jobs-table">
              <thead className="text-left text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Window</th>
                  <th className="py-2 pr-3">Completed</th>
                  <th className="py-2 pr-3">By</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id} onClick={() => openJob(j.id)} className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer">
                    <td className="py-2 pr-3 font-semibold">{j.type}</td>
                    <td className="py-2 pr-3"><span className={pill(STATUS_STYLE[j.status])}>{j.status}</span></td>
                    <td className="py-2 pr-3 text-slate-500">{fmt(j.notBefore)} → {fmt(j.expiresAt)}</td>
                    <td className="py-2 pr-3 text-slate-500">{fmt(j.completedAt)}</td>
                    <td className="py-2 pr-3 text-slate-500">{j.createdBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end" onClick={() => setSelected(null)}>
          <div className="w-full max-w-xl h-full bg-white p-6 overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()} data-testid="job-detail">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold">{selected.type}</h4>
              <button type="button" onClick={() => setSelected(null)} className="cursor-pointer" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            <div className="text-xs space-y-1">
              <div><span className={pill(STATUS_STYLE[selected.status])}>{selected.status}</span></div>
              <div>Runs between {fmt(selected.notBefore)} and {fmt(selected.expiresAt)}</div>
              <div>Delivered {fmt(selected.deliveredAt)} · Started {fmt(selected.startedAt)} · Finished {fmt(selected.completedAt)}</div>
              {selected.errorMessage && <div className="text-rose-700 font-semibold">{selected.errorMessage}</div>}
            </div>
            {canOperate && ['SCHEDULED', 'DELIVERED'].includes(selected.status) && (
              <button type="button" onClick={() => cancelJob(selected.id)} className="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-1.5 cursor-pointer">
                <Ban className="h-3.5 w-3.5" /> Cancel job
              </button>
            )}
            <div>
              <h5 className="text-xs font-extrabold mb-1">Progress</h5>
              {selected.events.length === 0 ? (
                <p className="text-xs text-slate-500">No events yet.</p>
              ) : (
                <ol className="text-xs space-y-1">
                  {selected.events.map((e) => (
                    <li key={e.id} className={e.level === 'ERROR' ? 'text-rose-700' : e.level === 'WARN' ? 'text-amber-700' : 'text-slate-700'}>
                      <span className="text-slate-400 font-mono">{new Date(e.at).toLocaleTimeString()}</span> {e.message}
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div>
              <h5 className="text-xs font-extrabold mb-1">Payload</h5>
              <pre className="text-[11px] bg-slate-50 rounded-xl p-3 overflow-x-auto">{JSON.stringify(selected.payloadSummary, null, 2)}</pre>
            </div>
            {selected.result && (
              <div>
                <h5 className="text-xs font-extrabold mb-1">Result</h5>
                <pre className="text-[11px] bg-slate-50 rounded-xl p-3 overflow-x-auto">{JSON.stringify(selected.result, null, 2)}</pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const Info: React.FC<{ label: string; icon?: React.ReactNode; children: React.ReactNode }> = ({ label, icon, children }) => (
  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
    <div className="text-[11px] text-slate-500 font-semibold flex items-center gap-1">{icon}{label}</div>
    <div className="font-bold text-slate-900 mt-0.5">{children}</div>
  </div>
);

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="flex flex-col gap-1">
    <span className="text-[11px] text-slate-500 font-semibold">{label}</span>
    {children}
  </label>
);
