import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, FilePlus2, Inbox, List, Package, Rocket, Upload } from 'lucide-react';
import type { CertificateRequestSummary } from '@clm/shared-types';
import { EmptyState, toast, SkeletonTable, SegmentTabs } from '@clm/ui';
import { api } from '../../../config/api';
import { useAuth } from '../../../context/AuthContext';
import { ApprovalInbox } from './ApprovalInbox';
import { NewRequestForm } from './NewRequestForm';
import { ProductsPanel } from './ProductsPanel';
import { ReadyToDeploy } from './ReadyToDeploy';
import { RequestDetailDrawer } from './RequestDetailDrawer';
import { RequestsExample } from './RequestsExample';
import { REQUEST_STATUS_STYLE, errMsg, fmt, label, pill } from './shared';

type Sub = 'INBOX' | 'DEPLOY' | 'ALL' | 'NEW' | 'IMPORT' | 'PRODUCTS';

export const RequestsView: React.FC<{ initialSub?: Sub }> = ({ initialSub }) => {
  const { can } = useAuth();
  const [sub, setSub] = useState<Sub>(initialSub || 'INBOX');
  const [rows, setRows] = useState<CertificateRequestSummary[] | null>(null);
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [deployCount, setDeployCount] = useState<number | null>(null);

  // People who can deploy see how many certificates wait for them, even before they open the tab.
  useEffect(() => {
    if (!can('deploy')) return;
    api.workflow.listRequests({ awaitingApply: true }).then((r) => setDeployCount(r.length)).catch(() => undefined);
  }, [can]);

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
    { id: 'DEPLOY', text: deployCount ? `Ready to deploy (${deployCount})` : 'Ready to deploy', icon: <Rocket className="h-3.5 w-3.5" />, show: can('deploy') },
    { id: 'ALL', text: 'All requests', icon: <List className="h-3.5 w-3.5" />, show: true },
    { id: 'NEW', text: 'New request', icon: <FilePlus2 className="h-3.5 w-3.5" />, show: can('addCert') },
    { id: 'IMPORT', text: 'Import', icon: <Upload className="h-3.5 w-3.5" />, show: can('addCert') },
    { id: 'PRODUCTS', text: 'Products & domains', icon: <Package className="h-3.5 w-3.5" />, show: true },
  ];

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-6" data-testid="requests-view">
      <div className="flex flex-col min-[1700px]:flex-row min-[1700px]:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="min-w-0 max-w-2xl">
          <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">Certificate requests</h3>
          <p className="text-xs text-slate-500">Request, approve, issue and place certificates on your substations. Product owners approve; renewals can approve themselves.</p>
        </div>
        <SegmentTabs
          className="shrink-0 self-start"
          ariaLabel="Request sections"
          value={sub}
          onChange={setSub}
          tabs={tabs.filter((t) => t.show).map((t) => ({ id: t.id, label: t.text, icon: t.icon }))}
        />
      </div>

      {sub === 'INBOX' && <ApprovalInbox />}
      {sub === 'DEPLOY' && <ReadyToDeploy onCount={setDeployCount} />}
      {sub === 'NEW' && <NewRequestForm mode="NEW" onCreated={(id) => { setSub('ALL'); setOpen(id); }} />}
      {sub === 'IMPORT' && <NewRequestForm mode="IMPORT" onCreated={(id) => { setSub('ALL'); setOpen(id); }} />}
      {sub === 'PRODUCTS' && <ProductsPanel canManage={can('manageSettings')} />}
      {sub === 'ALL' && (
        <div className="space-y-3">
          <select className="input-sm w-52 text-xs" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            {Object.keys(REQUEST_STATUS_STYLE).map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
          {rows === null ? <SkeletonTable rows={5} columns={6} /> : rows.length === 0 ? (
            <EmptyState
              size="compact"
              preview={status ? undefined : <RequestsExample />}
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
