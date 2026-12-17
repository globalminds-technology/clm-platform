import React, { useCallback, useEffect, useState } from 'react';
import { Inbox, Loader2, RefreshCw } from 'lucide-react';
import type { CertificateRequestSummary } from '@clm/shared-types';
import { toast, CornerPreview } from '@clm/ui';
import { api } from '../../../config/api';
import { RequestDetailDrawer } from './RequestDetailDrawer';
import { RequestsExample } from './RequestsExample';
import { REQUEST_STATUS_STYLE, errMsg, fmt, label, pill } from './shared';

/** Requests the signed-in user can approve/reject now, plus (for admins) names awaiting a product. */
export const ApprovalInbox: React.FC = () => {
  const [items, setItems] = useState<CertificateRequestSummary[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await api.workflow.listRequests({ inbox: true }));
    } catch (e) {
      toast.error('Could not load approvals', errMsg(e));
      setItems([]);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-3" data-testid="approval-inbox">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Inbox className="h-4 w-4 text-blue-600" />
          <h3 className="text-sm font-extrabold text-slate-900">Approval inbox</h3>
          {items && <span className={pill('bg-blue-50 text-blue-700 border-blue-200')}>{items.length}</span>}
        </div>
        <button type="button" onClick={load} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Refresh inbox"><RefreshCw className="h-4 w-4" /></button>
      </div>
      {items === null ? (
        <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
      ) : items.length === 0 ? (
        <div className="relative overflow-hidden xl:min-h-[360px]">
          <p className="relative z-10 text-xs text-slate-500 py-6 text-center">Nothing waiting for you. Requests for products you approve appear here; you never see your own.</p>
          <CornerPreview><RequestsExample /></CornerPreview>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500">
              <tr><th className="py-2 pr-3">Name</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Product</th><th className="py-2 pr-3">Requested by</th><th className="py-2 pr-3">Approvals</th><th className="py-2 pr-3">Status</th></tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} onClick={() => setOpen(r.id)} className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer">
                  <td className="py-2 pr-3 font-semibold break-all">{r.commonName}{r.sans.length ? <span className="text-slate-400"> +{r.sans.length}</span> : null}</td>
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
