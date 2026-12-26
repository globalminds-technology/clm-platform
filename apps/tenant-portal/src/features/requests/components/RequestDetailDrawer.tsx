import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ban, CheckCircle2, Loader2, Play, RefreshCw, X, XCircle } from 'lucide-react';
import { Role, type CertificateRequestDetail, type Product } from '@clm/shared-types';
import { toast, SkeletonLines, SkeletonList } from '@clm/ui';
import { api } from '../../../config/api';
import { useAuth } from '../../../context/AuthContext';
import { RequestTimeline } from './RequestTimeline';
import { PLACEMENT_STATUS_STYLE, REQUEST_STATUS_STYLE, errMsg, fmt, label, money, pill } from './shared';

interface Props {
  requestId: string;
  onClose: () => void;
  onChanged: () => void;
}

const ACTIVE = ['APPROVED', 'ISSUING'];

export const RequestDetailDrawer: React.FC<Props> = ({ requestId, onClose, onChanged }) => {
  const { currentUser, isRole, can } = useAuth();
  const [d, setD] = useState<CertificateRequestDetail | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [assignTo, setAssignTo] = useState('');
  const isAdmin = isRole(Role.TENANT_ADMIN, Role.SUPER_ADMIN);

  const load = useCallback(async () => {
    try {
      setD(await api.workflow.getRequest(requestId));
    } catch (e) {
      toast.error('Could not load request', errMsg(e));
    }
  }, [requestId]);

  useEffect(() => {
    load();
  }, [load]);

  // Follow progress while the request or a placement is still moving.
  useEffect(() => {
    if (!d) return;
    const moving = ACTIVE.includes(d.status) || d.placements.some((p) => ['KEY_PENDING', 'ISSUING', 'DEPLOYING', 'SCHEDULED'].includes(p.status));
    if (!moving) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [d, load]);

  useEffect(() => {
    if (d?.status === 'PENDING_ASSIGNMENT' && isAdmin) api.workflow.listProducts().then(setProducts).catch(() => undefined);
  }, [d?.status, isAdmin]);

  const act = async (name: string, fn: () => Promise<CertificateRequestDetail>, ok: string) => {
    setBusy(name);
    try {
      setD(await fn());
      toast.success(ok);
      setComment('');
      onChanged();
    } catch (e) {
      toast.error(`${label(name)} failed`, errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const canCancel = d && ['PENDING_ASSIGNMENT', 'PENDING_APPROVAL', 'APPROVED'].includes(d.status) && (isAdmin || d.requestedByEmail === currentUser?.email);

  // Rendered on <body> so no animated or scrolled parent can offset the overlay (that left a white strip at the top).
  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end" onClick={onClose}>
      <div className="w-full max-w-2xl h-full bg-white p-6 overflow-y-auto space-y-5" onClick={(e) => e.stopPropagation()} data-testid="request-detail">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">{d ? `${label(d.requestType)} · ${d.certType}` : 'Request'}</div>
            <h3 className="text-base font-extrabold text-slate-900 break-all">{d?.commonName || '…'}</h3>
            {d && d.sans.length > 0 && <div className="text-xs text-slate-500 break-all">+ {d.sans.join(', ')}</div>}
          </div>
          <div className="flex items-center gap-2">
            {d && <span className={pill(REQUEST_STATUS_STYLE[d.status])} data-testid="request-status">{label(d.status)}</span>}
            <button type="button" onClick={load} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Refresh"><RefreshCw className="h-4 w-4" /></button>
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
        </div>

        {!d ? (
          <div className="space-y-6"><SkeletonLines lines={6} /><SkeletonList rows={3} /></div>
        ) : (
          <>
            {d.errorMessage && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{d.errorMessage}</div>}

            <RequestTimeline d={d} />

            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              <dt className="text-slate-500">Product</dt><dd className="font-semibold">{d.productName || 'Unassigned'}</dd>
              <dt className="text-slate-500">Issuer</dt><dd className="font-semibold">{d.issuer === 'INTERNAL' ? 'Internal CA' : d.issuer === 'IMPORTED' ? 'Imported' : d.issuer}</dd>
              <dt className="text-slate-500">Key</dt><dd className="font-semibold">{d.keyAlgorithm}</dd>
              <dt className="text-slate-500">{d.placements.length ? 'Apply' : 'Target'}</dt><dd className="font-semibold">{d.placements.length ? `${label(d.applyMode)}${d.applyAt ? ` · ${fmt(d.applyAt)}` : ''}` : 'None: CertFlow installs nothing'}</dd>
              <dt className="text-slate-500">Requested by</dt><dd className="font-semibold">{d.requestedByEmail || 'system'} · {fmt(d.createdAt)}</dd>
              <dt className="text-slate-500">Estimated cost</dt><dd className="font-semibold">{money(d.estimatedCostCents)}</dd>
              {d.budget && (
                <>
                  <dt className="text-slate-500">Budget ({d.budget.period.toLowerCase()})</dt>
                  <dd className="font-semibold">{d.budget.budgetCents === null ? 'No limit' : `${money(d.budget.spentCents)} of ${money(d.budget.budgetCents)} used`}</dd>
                </>
              )}
              {d.justification && (<><dt className="text-slate-500">Justification</dt><dd>{d.justification}</dd></>)}
            </dl>

            <section className="space-y-2">
              <h4 className="text-xs font-extrabold text-slate-900">Policy check</h4>
              <ul className="space-y-1" data-testid="policy-checks">
                {d.policy.checks.map((c, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs">
                    {c.passed ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 mt-0.5" /> : <XCircle className={`h-3.5 w-3.5 mt-0.5 ${c.severity === 'WARN' ? 'text-amber-500' : 'text-rose-600'}`} />}
                    <span><span className="font-semibold">{c.name}</span> <span className="text-slate-500">— {c.detail}</span></span>
                  </li>
                ))}
                {!d.policy.checks.length && <li className="text-xs text-slate-500">No checks recorded.</li>}
              </ul>
            </section>

            <section className="space-y-2">
              <h4 className="text-xs font-extrabold text-slate-900">Approvals ({d.approvalsReceived} of {d.approvalsRequired})</h4>
              {d.approvers.length > 0 && (
                <div className="text-[11px] text-slate-500">Approvers: {d.approvers.map((a) => `${a.email} (${a.role.toLowerCase()})`).join(', ')}</div>
              )}
              {d.approvals.map((a, i) => (
                <div key={i} className="text-xs flex gap-2">
                  <span className={pill(a.decision === 'REJECT' ? REQUEST_STATUS_STYLE.REJECTED : REQUEST_STATUS_STYLE.ISSUED)}>{a.decision === 'AUTO' ? 'Auto' : label(a.decision)}</span>
                  <span className="font-semibold">{a.approverEmail}</span>
                  <span className="text-slate-500">{fmt(a.createdAt)}{a.comment ? ` — ${a.comment}` : ''}</span>
                </div>
              ))}
              {d.canDecide && (
                <div className="space-y-2 pt-1">
                  <textarea className="input-sm h-16 w-full text-xs" placeholder="Comment (required to reject)" value={comment} onChange={(e) => setComment(e.target.value)} />
                  <div className="flex gap-2">
                    <button type="button" disabled={!!busy} onClick={() => act('approve', () => api.workflow.approve(d.id, comment || undefined), 'Request approved')}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                      {busy === 'approve' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Approve
                    </button>
                    <button type="button" disabled={!!busy || !comment.trim()} onClick={() => act('reject', () => api.workflow.reject(d.id, comment), 'Request rejected')}
                      className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                </div>
              )}
              {d.status === 'PENDING_APPROVAL' && !d.canDecide && d.requestedByEmail === currentUser?.email && (
                <p className="text-[11px] text-slate-500">You cannot approve your own request.</p>
              )}
            </section>

            {d.status === 'PENDING_ASSIGNMENT' && (
              <section className="p-3 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
                <p className="text-xs text-amber-800">Some names are not assigned to a product yet. {isAdmin ? 'Assign them to start approval.' : 'A Tenant Admin must assign them.'}</p>
                {isAdmin && (
                  <div className="flex gap-2">
                    <select className="input-sm text-xs flex-1" value={assignTo} onChange={(e) => setAssignTo(e.target.value)} aria-label="Product">
                      <option value="">Choose a product…</option>
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <button type="button" disabled={!assignTo || !!busy} onClick={() => act('assign', () => api.workflow.assignProduct(d.id, assignTo), 'Product assigned')}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50">Assign</button>
                  </div>
                )}
              </section>
            )}

            {d.placements.length > 0 && <section className="space-y-2">
              <h4 className="text-xs font-extrabold text-slate-900">Placements</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-xs" data-testid="placements-table">
                  <thead className="text-left text-slate-500">
                    <tr><th className="py-1.5 pr-3">Label</th><th className="py-1.5 pr-3">Substation</th><th className="py-1.5 pr-3">Status</th><th className="py-1.5 pr-3">Deployed</th><th /></tr>
                  </thead>
                  <tbody>
                    {d.placements.map((p) => (
                      <tr key={p.id} className="border-t border-slate-100 align-top">
                        <td className="py-2 pr-3 font-bold">{p.label}</td>
                        <td className="py-2 pr-3">{p.gatewayName || '—'}<div className="text-[11px] text-slate-500">{p.profile}</div></td>
                        <td className="py-2 pr-3">
                          <span className={pill(PLACEMENT_STATUS_STYLE[p.status])}>{label(p.status)}</span>
                          {p.errorMessage && <div className="text-[11px] text-rose-600 mt-1 max-w-xs break-words">{p.errorMessage}</div>}
                          {p.fingerprintSha256 && <div className="text-[10px] text-slate-400 font-mono mt-1">{p.fingerprintSha256.slice(0, 16)}…</div>}
                        </td>
                        <td className="py-2 pr-3 text-slate-500">{fmt(p.deployedAt)}</td>
                        <td className="py-2">
                          {can('deploy') && ['AWAITING_APPLY', 'SCHEDULED', 'FAILED'].includes(p.status) && p.fingerprintSha256 && (
                            <button type="button" disabled={!!busy} onClick={() => act('apply', () => api.workflow.applyPlacement(d.id, p.id), `Installing on ${p.label}`)}
                              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50">
                              <Play className="h-3 w-3" /> {p.status === 'SCHEDULED' ? 'Apply now' : p.status === 'FAILED' ? 'Retry' : 'Apply'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>}

            <div className="flex gap-2 pt-2 border-t border-slate-100">
              {canCancel && (
                <button type="button" disabled={!!busy} onClick={() => act('cancel', () => api.workflow.cancel(d.id), 'Request cancelled')}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"><Ban className="h-3.5 w-3.5" /> Cancel request</button>
              )}
            </div>

            {d.status === 'ISSUED' && d.certificateId && d.requestType !== 'IMPORT' && can('addCert') && (
              <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50 to-white p-4 flex items-center gap-4" data-testid="renew-card">
                <div className="h-10 w-10 shrink-0 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-lg shadow-blue-600/25"><RefreshCw className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-extrabold text-slate-900">Renew this certificate</div>
                  <p className="text-xs text-slate-600 mt-0.5">{d.placements.length ? 'Issues a fresh certificate with a new private key and installs it on every placement above, then reloads the service.' : 'Issues a fresh certificate. You install it yourself.'} An expired certificate takes the site down, so renew well before the end date.</p>
                </div>
                <button type="button" disabled={!!busy} onClick={() => act('renew', () => api.workflow.renewNow(d.certificateId!), 'Renewal requested')}
                  className="shrink-0 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-lg shadow-blue-600/25">
                  {busy === 'renew' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Renew now
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};
