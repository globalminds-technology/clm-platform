import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, FilePlus2, Inbox, List, Loader2, Package, Upload } from 'lucide-react';
import type { CertificateRequestSummary } from '@clm/shared-types';
import { EmptyState, toast } from '@clm/ui';
import { api } from '../../../config/api';
import { useAuth } from '../../../context/AuthContext';
import { ApprovalInbox } from './ApprovalInbox';
import { NewRequestForm } from './NewRequestForm';
import { ProductsPanel } from './ProductsPanel';
import { RequestDetailDrawer } from './RequestDetailDrawer';
import { RequestsIntro } from './RequestsIntro';
import { REQUEST_STATUS_STYLE, errMsg, fmt, label, pill } from './shared';

type Sub = 'INBOX' | 'ALL' | 'NEW' | 'IMPORT' | 'PRODUCTS';

export const RequestsView: React.FC<{ initialSub?: Sub }> = ({ initialSub }) => {
  const { can } = useAuth();
  const [sub, setSub] = useState<Sub>(initialSub || 'INBOX');
  const [rows, setRows] = useState<CertificateRequestSummary[] | null>(null);
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  // Does the company have any request at all? Until it does, the inbox and list show an intro.
  const [hasAny, setHasAny] = useState<boolean | null>(null);
  useEffect(() => {
    api.workflow
      .listRequests({})
      .then((r) => setHasAny(r.length > 0))
      .catch(() => setHasAny(true));
  }, [sub]);

  const load = useCallback(async () => {
    try {
      setRows(await api.workflow.listRequests({ status: status || undefined }));
    } catch (e) {
      toast.error('Could not load requests', errMsg(e));
      setRows([]);
    }
  }, [status]);
  useEffect(() => {
    if (sub === 'ALL') load();
  }, [sub, load]);

  const tabs: { id: Sub; text: string; icon: React.ReactNode; show: boolean }[] = [
    { id: 'INBOX', text: 'Approval inbox', icon: <Inbox className="h-3.5 w-3.5" />, show: true },
    { id: 'ALL', text: 'All requests', icon: <List className="h-3.5 w-3.5" />, show: true },
    { id: 'NEW', text: 'New request', icon: <FilePlus2 className="h-3.5 w-3.5" />, show: can('addCert') },
    { id: 'IMPORT', text: 'Import', icon: <Upload className="h-3.5 w-3.5" />, show: can('addCert') },
    { id: 'PRODUCTS', text: 'Products & domains', icon: <Package className="h-3.5 w-3.5" />, show: true },
  ];

  if (hasAny === false && (sub === 'INBOX' || sub === 'ALL')) {
    return (
      <div className="mr-3 mb-6" data-testid="requests-view">
        <RequestsIntro canRequest={can('addCert')} onRequest={() => setSub('NEW')} onProducts={() => setSub('PRODUCTS')} />
      </div>
    );
  }

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-6" data-testid="requests-view">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">Certificate requests</h3>
          <p className="text-xs text-slate-500">Request, approve, issue and place certificates on your substations. Product owners approve; renewals can approve themselves.</p>
        </div>
        <div className="flex items-center gap-1.5 bg-slate-100/80 p-1 rounded-2xl border border-slate-200/60 flex-wrap">
          {tabs.filter((t) => t.show).map((t) => (
            <button key={t.id} type="button" onClick={() => setSub(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${sub === t.id ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
              {t.icon}<span>{t.text}</span>
            </button>
          ))}
        </div>
      </div>

      {sub === 'INBOX' && <ApprovalInbox />}
      {sub === 'NEW' && <NewRequestForm mode="NEW" onCreated={(id) => { setSub('ALL'); setOpen(id); }} />}
      {sub === 'IMPORT' && <NewRequestForm mode="IMPORT" onCreated={(id) => { setSub('ALL'); setOpen(id); }} />}
      {sub === 'PRODUCTS' && <ProductsPanel canManage={can('manageSettings')} />}
      {sub === 'ALL' && (
        <div className="space-y-3">
          <select className="input-sm w-52 text-xs" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            {Object.keys(REQUEST_STATUS_STYLE).map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
          {rows === null ? <Loader2 className="h-5 w-5 animate-spin text-slate-400" /> : rows.length === 0 ? (
            <EmptyState
              size="compact"
              icon={<ClipboardCheck className="h-7 w-7" />}
              title={status ? 'No requests with this status' : 'No certificate requests yet'}
              description="Requests let your team ask for a certificate, get it approved by the product owner, and have it installed where it belongs."
              action={can('addCert') ? { label: 'Request a certificate', onClick: () => setSub('NEW'), icon: <FilePlus2 className="h-4 w-4" /> } : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="requests-table">
                <thead className="text-left text-slate-500"><tr><th className="py-2 pr-3">Name</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Product</th><th className="py-2 pr-3">Apply</th><th className="py-2 pr-3">Requested</th><th className="py-2 pr-3">Status</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} onClick={() => setOpen(r.id)} className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer">
                      <td className="py-2 pr-3 font-semibold break-all">{r.commonName}{r.sans.length ? <span className="text-slate-400"> +{r.sans.length}</span> : null}</td>
                      <td className="py-2 pr-3">{label(r.requestType)} · {r.certType}</td>
                      <td className="py-2 pr-3">{r.productName || '—'}</td>
                      <td className="py-2 pr-3">{label(r.applyMode)}{r.applyAt ? <div className="text-slate-500">{fmt(r.applyAt)}</div> : null}</td>
                      <td className="py-2 pr-3 text-slate-500">{r.requestedByEmail || 'system'}<div>{fmt(r.createdAt)}</div></td>
                      <td className="py-2 pr-3"><span className={pill(REQUEST_STATUS_STYLE[r.status])}>{label(r.status)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {open && <RequestDetailDrawer requestId={open} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
};
