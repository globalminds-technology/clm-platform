import React, { useCallback, useEffect, useState } from 'react';
import { CheckCheck, Inbox, RefreshCw } from 'lucide-react';
import type { CertificateRequestSummary } from '@clm/shared-types';
import { toast, CornerPreview, SkeletonTable } from '@clm/ui';
import { api } from '../../../config/api';
import { RequestDetailDrawer } from './RequestDetailDrawer';
import { RequestsExample } from './RequestsExample';
import { REQUEST_STATUS_STYLE, errMsg, fmt, label, pill } from './shared';

/** Requests the signed-in user can approve/reject now, plus (for admins) names awaiting a product. */
export const ApprovalInbox: React.FC = () => {
  const [items, setItems] = useState<CertificateRequestSummary[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await api.workflow.listRequests({ inbox: true }));
      setPicked(new Set());
    } catch (e) {
      toast.error('Could not load approvals', errMsg(e));
      setItems([]);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const decidable = (items || []).filter((r) => r.canDecide && r.status === 'PENDING_APPROVAL');
  const chosen = decidable.filter((r) => picked.has(r.id));
  const money = (c: number | null) => (c === null ? 'cost unknown' : c === 0 ? 'free' : `$${(c / 100).toFixed(2)}`);
  const totalCents = chosen.reduce((s, r) => s + (r.estimatedCostCents || 0), 0);
  const anyUnknown = chosen.some((r) => r.estimatedCostCents === null);
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setPicked(chosen.length === decidable.length ? new Set() : new Set(decidable.map((r) => r.id)));

  const approveChosen = async () => {
    setBusy(true);
    try {
      const r = await api.workflow.bulkApprove(chosen.map((x) => x.id));
      if (r.failed.length) toast.error(`Approved ${r.approved.length}, could not approve ${r.failed.length}`, r.failed.slice(0, 3).map((f) => f.reason).join(' | '));
      else toast.success(`Approved ${r.approved.length} request${r.approved.length === 1 ? '' : 's'}`, 'Ordering has started.');
    } catch (e) {
      toast.error('Bulk approval failed', errMsg(e));
    } finally {
      setBusy(false);
      setConfirming(false);
      load();
    }
  };

  return (
    <div className="space-y-3" data-testid="approval-inbox">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Inbox className="h-4 w-4 text-blue-600" />
          <h3 className="text-sm font-extrabold text-slate-900">Approval inbox</h3>
          {items && <span className={pill('bg-blue-50 text-blue-700 border-blue-200')}>{items.length}</span>}
        </div>
        <div className="flex items-center gap-2">
          {chosen.length > 0 && (
            <button type="button" onClick={() => setConfirming(true)} className="px-3 py-1.5 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer" data-testid="bulk-approve">
              <CheckCheck className="h-3.5 w-3.5" /> Approve selected ({chosen.length})
            </button>
          )}
          <button type="button" onClick={load} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Refresh inbox"><RefreshCw className="h-4 w-4" /></button>
        </div>
      </div>
      {confirming && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-slate-800" role="alertdialog" aria-label="Confirm bulk approval">
          <p className="font-extrabold">Approve {chosen.length} request{chosen.length === 1 ? '' : 's'}?</p>
          <p className="mt-1">Estimated cost: <b>{totalCents === 0 && !anyUnknown ? 'free' : `$${(totalCents / 100).toFixed(2)}${anyUnknown ? ' + some unknown' : ''}`}</b>. Once approved, CertFlow orders the certificates and the issuer may charge you.</p>
          <ul className="mt-1 list-disc pl-5 text-slate-600 max-h-24 overflow-y-auto">
            {chosen.map((r) => <li key={r.id}>{r.commonName} <span className="text-slate-400">({money(r.estimatedCostCents)})</span></li>)}
          </ul>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy} onClick={approveChosen} className="px-3 py-1.5 rounded-full bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50">{busy ? 'Approving...' : 'Yes, approve'}</button>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="px-3 py-1.5 rounded-full bg-white border border-slate-200 font-semibold cursor-pointer">Cancel</button>
          </div>
        </div>
      )}
      {items === null ? (
        <SkeletonTable rows={4} columns={6} />
      ) : items.length === 0 ? (
        <div className="relative overflow-hidden xl:min-h-[360px]">
          <p className="relative z-10 text-xs text-slate-500 py-6 text-center">Nothing waiting for you. Requests for products you approve appear here; you never see your own.</p>
          <CornerPreview><RequestsExample /></CornerPreview>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500">
              <tr><th className="py-2 pr-3 w-6">{decidable.length > 0 && <input type="checkbox" aria-label="Select all" checked={chosen.length === decidable.length} onChange={toggleAll} />}</th><th className="py-2 pr-3">Name</th><th className="py-2 pr-3">Cost</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Product</th><th className="py-2 pr-3">Requested by</th><th className="py-2 pr-3">Approvals</th><th className="py-2 pr-3">Status</th></tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} onClick={() => setOpen(r.id)} className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer">
                  <td className="py-2 pr-3" onClick={(e) => e.stopPropagation()}>{r.canDecide && r.status === 'PENDING_APPROVAL' ? <input type="checkbox" aria-label={`Select ${r.commonName}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /> : null}</td>
                  <td className="py-2 pr-3 font-semibold break-all">{r.commonName}{r.sans.length ? <span className="text-slate-400"> +{r.sans.length}</span> : null}</td>
                  <td className="py-2 pr-3">{money(r.estimatedCostCents)}</td>
                  <td className="py-2 pr-3">{label(r.requestType)} · {r.certType}</td>
                  <td className="py-2 pr-3">{r.productName || <span className="text-amber-600 font-semibold">Unassigned</span>}</td>
                  <td className="py-2 pr-3 text-slate-500">{r.requestedByEmail || 'system'}<div>{fmt(r.createdAt)}</div></td>
                  <td className="py-2 pr-3">{r.approvalsReceived}/{r.approvalsRequired}</td>
                  <td className="py-2 pr-3"><span className={pill(REQUEST_STATUS_STYLE[r.status])}>{label(r.status)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <RequestDetailDrawer requestId={open} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
};
