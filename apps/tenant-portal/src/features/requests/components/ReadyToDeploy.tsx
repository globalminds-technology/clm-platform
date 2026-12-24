import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Rocket } from 'lucide-react';
import type { CertificateRequestSummary } from '@clm/shared-types';
import { toast, SkeletonTable } from '@clm/ui';
import { api } from '../../../config/api';
import { RequestDetailDrawer } from './RequestDetailDrawer';
import { errMsg, fmt, label } from './shared';

/** Approved and issued, waiting for a person to press Apply (the step after the approver). */
export const ReadyToDeploy: React.FC<{ onCount?: (n: number) => void }> = ({ onCount }) => {
  const [items, setItems] = useState<CertificateRequestSummary[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.workflow.listRequests({ awaitingApply: true });
      setItems(r);
      onCount?.(r.length);
    } catch (e) {
      toast.error('Could not load the deploy list', errMsg(e));
      setItems([]);
    }
  }, [onCount]);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-3" data-testid="ready-to-deploy">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Rocket className="h-4 w-4 text-blue-600" />
          <h3 className="text-sm font-extrabold text-slate-900">Ready to deploy</h3>
          {items && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-blue-50 text-blue-700 border-blue-200">{items.length}</span>}
        </div>
        <button type="button" onClick={load} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Refresh deploy list"><RefreshCw className="h-4 w-4" /></button>
      </div>
      <p className="text-xs text-slate-500">These certificates are approved and issued. Open one and press Apply to install it on its servers.</p>
      {items === null ? (
        <SkeletonTable rows={3} columns={5} />
      ) : items.length === 0 ? (
        <p className="text-xs text-slate-500 py-6 text-center">Nothing waits for deployment. Requests made with &quot;Manual&quot; apply show up here once they are issued.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500">
              <tr><th className="py-2 pr-3">Name</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Product</th><th className="py-2 pr-3">Requested by</th><th className="py-2 pr-3">Action</th></tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} onClick={() => setOpen(r.id)} className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer">
                  <td className="py-2 pr-3 font-semibold break-all">{r.commonName}{r.sans.length ? <span className="text-slate-400"> +{r.sans.length}</span> : null}</td>
                  <td className="py-2 pr-3">{label(r.requestType)} · {r.certType}</td>
                  <td className="py-2 pr-3">{r.productName || '—'}</td>
                  <td className="py-2 pr-3 text-slate-500">{r.requestedByEmail || 'system'}<div>{fmt(r.createdAt)}</div></td>
                  <td className="py-2 pr-3"><span className="px-3 py-1 rounded-full bg-blue-700 text-white font-bold">Open and apply</span></td>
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
