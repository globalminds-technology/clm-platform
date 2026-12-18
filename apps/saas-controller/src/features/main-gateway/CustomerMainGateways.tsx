import React, { useCallback, useEffect, useState } from 'react';
import { Building, Cloud, Check, X, Rocket, Loader2, MapPin } from 'lucide-react';
import { Modal, toast, Skeleton } from '@clm/ui';
import { api } from '../../config/api';

/**
 * Main gateways customers own (staff side). Requests wait here: staff approve or reject
 * them, and after setting up a dedicated hub record its address to make it Active.
 * On-premises gateways activate themselves with their setup token.
 */

async function call(path: string, init: RequestInit = {}): Promise<any> {
  const res = await api.http.raw(`admin/main-gateways${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const m = body?.message;
    throw new Error(Array.isArray(m) ? m.join(', ') : m || `Request failed (${res.status})`);
  }
  return body;
}

const card = 'bg-white rounded-2xl border border-slate-200 p-5';
const STYLE: Record<string, string> = {
  REQUESTED: 'bg-amber-100 text-amber-800',
  PROVISIONING: 'bg-indigo-100 text-indigo-800',
  AWAITING_SETUP: 'bg-sky-100 text-sky-800',
  ACTIVE: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-red-100 text-red-800',
  DECOMMISSIONED: 'bg-slate-100 text-slate-500',
};
const LABEL: Record<string, string> = { AWAITING_SETUP: 'CUSTOMER SETUP', PROVISIONING: 'PROVISIONING', DECOMMISSIONED: 'RETIRED' };
const FILTERS = ['ALL', 'REQUESTED', 'PROVISIONING', 'AWAITING_SETUP', 'ACTIVE', 'REJECTED', 'DECOMMISSIONED'];
const HUB: Record<string, [string, string]> = {
  UP: ['Connected', 'text-emerald-700'],
  DOWN: ['Not reachable', 'text-red-700'],
  NOT_REPORTING: ['Not reporting', 'text-slate-400'],
};

type Action = { kind: 'approve' | 'reject' | 'activate'; mg: any } | null;

export const CustomerMainGateways: React.FC = () => {
  const [d, setD] = useState<any>(null);
  const [filter, setFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<Action>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setD(await call(filter === 'ALL' ? '' : `?status=${filter}`));
    } catch (e: any) {
      toast.error('Could not load customer main gateways', e?.message);
    } finally {
      setLoading(false);
    }
  }, [filter]);
  useEffect(() => {
    load();
  }, [load]);

  const open = (kind: 'approve' | 'reject' | 'activate', mg: any) => {
    setAction({ kind, mg });
    setText(kind === 'activate' ? mg.publicUrl || `https://${mg.region}.hub.certflow.example:8443` : '');
    setError('');
  };

  const submit = async () => {
    if (!action) return;
    if (action.kind === 'reject' && !text.trim()) return setError('Give the customer a reason.');
    if (action.kind === 'activate' && !/^https:\/\/\S+$/.test(text.trim())) return setError('Enter the hub address, starting with https://');
    setBusy(true);
    setError('');
    try {
      const body = action.kind === 'activate' ? { publicUrl: text.trim() } : { note: text.trim() || undefined };
      await call(`/${action.mg.id}/${action.kind}`, { method: 'POST', body: JSON.stringify(body) });
      toast.success('Saved', `${action.mg.name} for ${action.mg.tenantName} updated.`);
      setAction(null);
      load();
    } catch (e: any) {
      setError(e?.message || 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const rows: any[] = d?.mainGateways || [];
  const counts = d?.counts || {};

  return (
    <div className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Customer main gateways</h3>
          <p className="text-xs text-slate-500">
            Dedicated and on-premises main gateways customers own.
            {counts.REQUESTED ? <b className="text-amber-700"> {counts.REQUESTED} waiting for approval.</b> : ' No requests waiting.'}
          </p>
        </div>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white">
          {FILTERS.map((f) => (
            <option key={f} value={f}>{f === 'ALL' ? 'All statuses' : `${LABEL[f] || f} (${counts[f] || 0})`}</option>
          ))}
        </select>
      </div>
      <table className="w-full text-xs">
        <thead className="text-left text-slate-500 border-b border-slate-200">
          <tr>
            <th className="py-2 pr-3">Customer</th><th className="pr-3">Main gateway</th><th className="pr-3">Region / location</th>
            <th className="pr-3">Status</th><th className="pr-3">Hub</th><th className="pr-3">Substations</th><th className="pr-3">Requested</th><th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id} className="border-b border-slate-100 align-top">
              <td className="py-2 pr-3">
                <div className="font-semibold">{m.tenantName}</div>
                <div className="text-[11px] text-slate-500">{m.tier} · plan includes {m.included}</div>
              </td>
              <td className="pr-3">
                <div className="font-semibold flex items-center gap-1">
                  {m.hosting === 'ON_PREM' ? <Building className="h-3.5 w-3.5 text-slate-400" /> : <Cloud className="h-3.5 w-3.5 text-slate-400" />}
                  {m.name}
                </div>
                <div className="text-[11px] text-slate-500">
                  {m.hosting === 'ON_PREM' ? 'On-premises' : 'Dedicated'}
                  {m.isAddon && <span className="ml-1 px-1 rounded bg-violet-100 text-violet-800 text-[10px] font-bold">ADD-ON</span>}
                </div>
              </td>
              <td className="pr-3"><span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3 text-slate-400" />{m.regionName ? `${m.regionName} (${m.region})` : m.region}</span></td>
              <td className="pr-3">
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${STYLE[m.status] || ''}`}>{LABEL[m.status] || m.status}</span>
                {m.decisionNote && <div className="text-[11px] text-slate-500 mt-1 max-w-[200px] truncate" title={m.decisionNote}>{m.decisionNote}</div>}
              </td>
              <td className="pr-3">
                {m.status === 'ACTIVE' ? <span className={`font-semibold ${(HUB[m.hub.state] ?? HUB.NOT_REPORTING!)[1]}`}>{(HUB[m.hub.state] ?? HUB.NOT_REPORTING!)[0]}</span> : '—'}
                {m.publicUrl && <div className="font-mono text-[10px] text-slate-500 max-w-[180px] truncate" title={m.publicUrl}>{m.publicUrl}</div>}
              </td>
              <td className="pr-3">{m.substations}</td>
              <td className="pr-3 whitespace-nowrap">
                {new Date(m.createdAt).toLocaleDateString()}
                {m.requestedBy && <div className="text-[11px] text-slate-500">{m.requestedBy}</div>}
              </td>
              <td className="whitespace-nowrap text-right">
                {m.status === 'REQUESTED' && (
                  <span className="inline-flex gap-2">
                    <button type="button" onClick={() => open('approve', m)} className="inline-flex items-center gap-1 font-semibold text-emerald-700 cursor-pointer"><Check className="h-3.5 w-3.5" /> Approve</button>
                    <button type="button" onClick={() => open('reject', m)} className="inline-flex items-center gap-1 font-semibold text-red-600 cursor-pointer"><X className="h-3.5 w-3.5" /> Reject</button>
                  </span>
                )}
                {m.hosting === 'DEDICATED' && ['PROVISIONING', 'ACTIVE'].includes(m.status) && (
                  <button type="button" onClick={() => open('activate', m)} className="inline-flex items-center gap-1 font-semibold text-blue-600 cursor-pointer">
                    <Rocket className="h-3.5 w-3.5" /> {m.status === 'ACTIVE' ? 'Change address' : 'Mark active'}
                  </button>
                )}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            loading ? [0, 1, 2, 3].map((i) => (
              <tr key={i} className="border-b border-slate-100"><td colSpan={8} className="py-3"><Skeleton className="h-3 w-full" /></td></tr>
            )) : <tr><td colSpan={8} className="py-6 text-center text-slate-400">No customer main gateways yet</td></tr>
          )}
        </tbody>
      </table>

      <Modal
        isOpen={!!action}
        onClose={() => setAction(null)}
        title={action ? `${action.kind === 'approve' ? 'Approve' : action.kind === 'reject' ? 'Reject' : 'Activate'} ${action.mg.name}` : ''}
        maxWidth="md"
      >
        {action && (
          <div className="space-y-3">
            <p className="text-xs text-slate-600">
              {action.mg.tenantName} · {action.mg.hosting === 'ON_PREM' ? 'On-premises' : 'Dedicated'} · {action.mg.regionName || action.mg.region}
            </p>
            {action.kind === 'approve' && (
              <p className="text-xs text-slate-600">
                {action.mg.hosting === 'DEDICATED'
                  ? 'It moves to Provisioning. Set up the hub in this region, then mark it active with its address.'
                  : 'The customer can then create the setup command and run it in their network.'}
                {action.mg.isAddon && <b> This is an add-on: the customer's main gateway limit goes up by one and it is billed on top of the plan.</b>}
              </p>
            )}
            <label className="block text-xs font-semibold text-slate-700">
              {action.kind === 'activate' ? 'Hub address substations will use' : action.kind === 'reject' ? 'Reason (shown to the customer)' : 'Note (optional)'}
              <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={text}
                onChange={(e) => { setText(e.target.value); setError(''); }} />
            </label>
            {error && <p className="text-[13px] text-red-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAction(null)} className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 cursor-pointer">Cancel</button>
              <button type="button" onClick={submit} disabled={busy}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${action.kind === 'reject' ? 'bg-red-600' : 'bg-slate-900'}`}>
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {action.kind === 'approve' ? 'Approve' : action.kind === 'reject' ? 'Reject' : 'Mark active'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
