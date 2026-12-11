import React, { useState } from 'react';
import { Receipt } from 'lucide-react';
import { CardHeaderRow, InfoBubble, StatusBadge } from '@clm/ui';

interface BillingViewProps {
  billingOverview: any | null;
  onGenerateInvoices: () => Promise<void>;
}

export const BillingView: React.FC<BillingViewProps> = ({
  billingOverview,
  onGenerateInvoices,
}) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const summary = billingOverview?.summary;
  const invoices = billingOverview?.invoices || [];

  const handleGenerate = async () => {
    setIsGenerating(true);
    try {
      await onGenerateInvoices();
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="space-y-6 mr-0 sm:mr-3">
      <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
        <CardHeaderRow
          heading={
            <>
              <h3 className="text-base font-bold text-slate-900">AWS Marketplace Metered Invoicing</h3>
              <InfoBubble
                variant="info"
                title="AWS Marketplace Metered Invoicing"
                content="Live metered usage computed from PostgreSQL certificates, online gateways, and paid CA orders, with persisted billing_invoices."
                iconClassName="h-3.5 w-3.5 text-slate-400"
                className="shrink-0"
              />
            </>
          }
          actions={
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleGenerate}
              className="primary-gradient-btn whitespace-nowrap px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span>{isGenerating ? 'Generating...' : 'Generate Monthly Invoices'}</span>
            </button>
          }
        />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-500">Metered Volume (Current Month)</div>
            <div className="text-2xl font-black text-slate-900 mt-1">
              {summary?.totalActiveCerts ?? 0} Active Certs
            </div>
            <div className="text-xs text-emerald-600 font-medium mt-1">
              {summary?.totalOnlineGateways ?? 0} Online Gateways • {summary?.totalPaidCaOrders ?? 0} Paid CA Orders
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-500">Platform MRR</div>
            <div className="text-2xl font-black text-emerald-600 mt-1">
              ${(summary?.platformMrr ?? 0).toLocaleString('en-US')}
            </div>
            <div className="text-xs text-slate-500 font-medium mt-1">
              Across {summary?.activeSubscriptions ?? 0} active subscriptions
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-500">Overages Calculated</div>
            <div className="text-2xl font-black text-slate-900 mt-1">
              ${((summary?.totalOverageCents ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
            <div className="text-xs text-slate-400 font-medium mt-1">Computed from plan quotas</div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
        <h4 className="text-sm font-bold text-slate-900">Persisted Billing Invoices (PostgreSQL)</h4>
        {invoices.length === 0 ? (
          <div className="py-8 text-center text-xs font-semibold text-slate-400">
            No invoices generated yet. Click &quot;Generate Monthly Invoices&quot; to snapshot current metered usage.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-semibold uppercase border-y border-slate-100">
                <tr>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Organization</th>
                  <th className="py-3 px-4">Usage Snapshot</th>
                  <th className="py-3 px-4">Metering Ref</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {invoices.map((inv: any) => (
                  <tr key={inv.id} className="hover:bg-slate-50/50">
                    <td className="py-3 px-4 font-mono text-slate-500">
                      {new Date(inv.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900">{inv.tenantName}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {inv.activeCerts} Certs • {inv.onlineGateways} GWs • {inv.paidCaOrders} CA Orders
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500">{inv.awsMeteringRecordId}</td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      ${(inv.amountCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <StatusBadge variant="healthy" label={inv.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
