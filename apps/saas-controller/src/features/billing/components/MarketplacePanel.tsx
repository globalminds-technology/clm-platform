import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Play, Save } from 'lucide-react';
import { toast, SkeletonStats, SkeletonTable } from '@clm/ui';
import type { BillingChangeRequest, MarketplaceDimension, MarketplaceOverview } from '@clm/shared-types';
import { api } from '../../../config/api';

const card = 'bg-white rounded-2xl border border-slate-200 p-5';
const btn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50';
const input = 'w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white';
const when = (d: string | null) => (d ? new Date(d).toLocaleString() : '—');
const fail = (t: string) => (e: any) => toast.error(t, e?.message || 'Request failed');

/** Owner billing: AWS Marketplace subscriptions, hourly metering health, dimensions, change requests. */
export const MarketplacePanel: React.FC = () => {
  const [o, setO] = useState<MarketplaceOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.marketplace.overview().then(setO).catch(fail('Could not load AWS Marketplace data')), []);
  useEffect(() => {
    load();
  }, [load]);

  const meterNow = async () => {
    setBusy(true);
    try {
      const r = await api.marketplace.runMetering();
      toast.success('Metering run', r.skipped ? r.skipped : `${r.recorded} recorded, ${r.sent} accepted${r.failed ? `, ${r.failed} rejected` : ''}`);
      await load();
    } catch (e: any) {
      fail('Metering failed')(e);
    } finally {
      setBusy(false);
    }
  };

  if (!o) return <div className="space-y-4"><SkeletonStats count={4} /><SkeletonTable rows={3} columns={4} /></div>;
  const c = o.metering.last24h;
  return (
    <div className="space-y-4 mt-6">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-base font-bold">AWS Marketplace</h2>
          <p className="text-xs text-slate-500">
            {o.configured ? `Product ${o.productCode}` : 'Not configured: set AWS_MARKETPLACE_PRODUCT_CODE on the backend.'} · Fulfillment URL{' '}
            <code className="bg-slate-50 px-1 rounded">/api/v1/marketplace/aws/register</code>
          </p>
        </div>
        <button className={`${btn} bg-slate-900 text-white`} disabled={busy} onClick={meterNow}>
          <Play className="h-3.5 w-3.5" /> Meter now
        </button>
      </div>

      <div className="grid md:grid-cols-4 gap-3">
        {[
          ['Subscriptions', o.subscriptions.length],
          ['Accepted (24h)', (c.ACCEPTED || 0) + (c.DUPLICATE || 0)],
          ['Waiting / retrying (24h)', c.PENDING || 0],
          ['Rejected or expired (24h)', (c.FAILED || 0) + (c.EXPIRED || 0)],
        ].map(([k, v]) => (
          <div key={k as string} className={card}>
            <p className="text-[11px] text-slate-500">{k}</p>
            <p className="text-2xl font-bold">{v}</p>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-slate-500">Last record accepted by AWS: {when(o.metering.lastAcceptedAt)}</p>

      <div className={card}>
        <h3 className="text-sm font-bold mb-2">Subscriptions</h3>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1.5">Organization</th>
              <th>AWS account</th>
              <th>Status</th>
              <th>Model</th>
              <th>Entitlements</th>
              <th>Contract end</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {o.subscriptions.map((s) => (
              <tr key={s.id} className="border-t border-slate-100" title={s.lastError || ''}>
                <td className="py-1.5 font-semibold">{s.tenantName || <span className="text-amber-600">waiting for sign-up</span>}</td>
                <td className="font-mono">{s.customerAwsAccountId || '—'}</td>
                <td>{s.status}</td>
                <td>{s.pricingModel}</td>
                <td>{s.entitlements.map((e) => `${e.dimension}=${String(e.value)}`).join(', ') || '—'}</td>
                <td>{s.contractExpiresAt ? new Date(s.contractExpiresAt).toLocaleDateString() : '—'}</td>
                <td className="text-right">
                  <button className="text-blue-600" title="Refresh entitlements from AWS" onClick={() => api.marketplace.syncSubscription(s.id).then(load).catch(fail('Sync failed'))}>
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {o.subscriptions.length === 0 && (
              <tr>
                <td className="py-2 text-slate-500" colSpan={7}>
                  No marketplace subscriptions yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {o.metering.failing.length > 0 && (
        <div className={card}>
          <h3 className="text-sm font-bold mb-2">Metering problems</h3>
          <table className="w-full text-xs">
            <tbody>
              {o.metering.failing.map((m) => (
                <tr key={m.id} className="border-t border-slate-100">
                  <td className="py-1.5">{m.tenantName}</td>
                  <td>{new Date(m.usageHour).toISOString().slice(0, 13).replace('T', ' ')}:00</td>
                  <td>{m.dimension}</td>
                  <td>{m.quantity}</td>
                  <td>{m.status}</td>
                  <td className="text-red-700">{m.error}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ChangeRequests requests={o.changeRequests} onChange={load} />
      <Dimensions dims={o.dimensions} onChange={load} />

      <div className={card}>
        <h3 className="text-sm font-bold mb-2">Recent AWS events</h3>
        <table className="w-full text-xs">
          <tbody>
            {o.events.map((e) => (
              <tr key={e.id} className="border-t border-slate-100">
                <td className="py-1.5">{when(e.receivedAt)}</td>
                <td>{e.source}</td>
                <td>{e.eventType}</td>
                <td className="font-mono">{e.customerAwsAccountId || ''}</td>
                <td className={e.error ? 'text-amber-700' : 'text-emerald-700'}>{e.error || (e.processedAt ? 'processed' : 'pending')}</td>
              </tr>
            ))}
            {o.events.length === 0 && (
              <tr>
                <td className="py-2 text-slate-500">No events received yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const ChangeRequests: React.FC<{ requests: BillingChangeRequest[]; onChange: () => void }> = ({ requests, onChange }) => {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const set = (r: BillingChangeRequest, status: BillingChangeRequest['status']) =>
    api.marketplace
      .updateChange(r.id, { status, ownerNote: notes[r.id] || undefined })
      .then(onChange)
      .catch(fail('Could not update the request'));
  return (
    <div className={card}>
      <h3 className="text-sm font-bold mb-1">Plan change requests</h3>
      <p className="text-[11px] text-slate-500 mb-2">Send the customer an AWS private offer (Marketplace Management Portal), then mark the request.</p>
      <table className="w-full text-xs">
        <tbody>
          {requests.map((r) => (
            <tr key={r.id} className="border-t border-slate-100 align-top">
              <td className="py-1.5 font-semibold">{r.tenantName}</td>
              <td>
                {r.kind}
                {r.requestedTier ? ` → ${r.requestedTier}` : ''}
                {r.term ? ` (${r.term})` : ''}
                {r.message && <div className="text-slate-500">{r.message}</div>}
              </td>
              <td>{r.status}</td>
              <td className="w-56">
                <input className={input} placeholder={r.ownerNote || 'Note to customer'} value={notes[r.id] || ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
              </td>
              <td className="text-right whitespace-nowrap space-x-1">
                {['OPEN', 'OFFER_SENT'].includes(r.status) && (
                  <>
                    <button className={`${btn} bg-slate-100`} onClick={() => set(r, 'OFFER_SENT')}>Offer sent</button>
                    <button className={`${btn} bg-emerald-50 text-emerald-700`} onClick={() => set(r, 'DONE')}>Done</button>
                    <button className={`${btn} bg-red-50 text-red-700`} onClick={() => set(r, 'DECLINED')}>Decline</button>
                  </>
                )}
              </td>
            </tr>
          ))}
          {requests.length === 0 && (
            <tr>
              <td className="py-2 text-slate-500">No requests.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};

const Dimensions: React.FC<{ dims: MarketplaceDimension[]; onChange: () => void }> = ({ dims, onChange }) => {
  const [edit, setEdit] = useState<Record<string, MarketplaceDimension>>({});
  const blank: MarketplaceDimension = { dimension: '', name: '', kind: 'METERED', tier: null, maxCertificates: null, maxGateways: null, metric: 'CERTIFICATES', includedUnits: 0, enabled: true };
  const rows = [...dims, edit.__new || blank];
  const val = (d: MarketplaceDimension, i: number) => edit[i === dims.length ? '__new' : d.dimension] || d;
  const upd = (d: MarketplaceDimension, i: number, patch: Partial<MarketplaceDimension>) =>
    setEdit({ ...edit, [i === dims.length ? '__new' : d.dimension]: { ...val(d, i), ...patch } });
  const save = (d: MarketplaceDimension, i: number) =>
    api.marketplace
      .upsertDimension(val(d, i))
      .then(() => {
        setEdit({});
        onChange();
        toast.success('Dimension saved', d.dimension || 'new');
      })
      .catch(fail('Could not save'));
  return (
    <div className={card}>
      <h3 className="text-sm font-bold mb-1">Listing dimensions</h3>
      <p className="text-[11px] text-slate-500 mb-2">
        Use the API names from your AWS listing. Contract dimensions set the plan; metered dimensions are counted every hour (above the included units).
      </p>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-slate-500">
            <th>API name</th>
            <th>Label</th>
            <th>Kind</th>
            <th>Plan / metric</th>
            <th>Certs</th>
            <th>Substations</th>
            <th>Included</th>
            <th>On</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((d0, i) => {
            const d = val(d0, i);
            const isNew = i === dims.length;
            return (
              <tr key={isNew ? '__new' : d0.dimension} className="border-t border-slate-100">
                <td className="py-1">
                  <input className={input} disabled={!isNew} placeholder="new_dimension" value={d.dimension} onChange={(e) => upd(d0, i, { dimension: e.target.value })} />
                </td>
                <td>
                  <input className={input} value={d.name} onChange={(e) => upd(d0, i, { name: e.target.value })} />
                </td>
                <td>
                  <select className={input} value={d.kind} onChange={(e) => upd(d0, i, { kind: e.target.value as any })}>
                    <option>CONTRACT</option>
                    <option>METERED</option>
                  </select>
                </td>
                <td>
                  {d.kind === 'CONTRACT' ? (
                    <select className={input} value={d.tier || ''} onChange={(e) => upd(d0, i, { tier: e.target.value })}>
                      <option value="">plan...</option>
                      {['AWS_MARKETPLACE_PAYGO', 'PROFESSIONAL', 'ENTERPRISE'].map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  ) : (
                    <select className={input} value={d.metric || ''} onChange={(e) => upd(d0, i, { metric: e.target.value as any })}>
                      <option value="CERTIFICATES">Managed certificates</option>
                      <option value="SUBSTATIONS">Online substations</option>
                      <option value="PAID_CA_ORDERS">Paid CA orders</option>
                    </select>
                  )}
                </td>
                <td>
                  <input className={input} type="number" disabled={d.kind !== 'CONTRACT'} value={d.maxCertificates ?? ''} onChange={(e) => upd(d0, i, { maxCertificates: e.target.value ? Number(e.target.value) : null })} />
                </td>
                <td>
                  <input className={input} type="number" disabled={d.kind !== 'CONTRACT'} value={d.maxGateways ?? ''} onChange={(e) => upd(d0, i, { maxGateways: e.target.value ? Number(e.target.value) : null })} />
                </td>
                <td>
                  <input className={input} type="number" disabled={d.kind !== 'METERED'} value={d.includedUnits} onChange={(e) => upd(d0, i, { includedUnits: Number(e.target.value) || 0 })} />
                </td>
                <td>
                  <input type="checkbox" checked={d.enabled} onChange={(e) => upd(d0, i, { enabled: e.target.checked })} />
                </td>
                <td className="text-right">
                  <button className="text-blue-600" title="Save" onClick={() => save(d0, i)}>
                    <Save className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
