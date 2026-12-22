<<<<<<< HEAD
import React, { useState, useEffect } from 'react';
import { api } from '../../../config/api';
import type { Organization } from '../../../types';
import { RefreshCw, CheckCircle2, AlertTriangle, Layers } from 'lucide-react';

interface BillingViewProps {
  organizations: Organization[];
}

export const BillingView: React.FC<BillingViewProps> = ({ organizations }) => {
  const [metrics, setMetrics] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const fetchMetrics = async () => {
    setLoading(true);
    try {
      const data = await api.tenants.getMetrics();
      setMetrics(data);
    } catch (err) {
      console.warn('Could not load billing metrics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMetrics();
  }, []);

  const totalCertificates = metrics?.totalCertificates ?? 
    organizations.reduce((acc, org) => acc + (org.activeCerts || 0), 0);
  
  const activeTenantsCount = metrics?.activeTenants ?? 
    organizations.filter((o) => o.status === 'ACTIVE').length;

  const totalMrr = organizations.reduce((acc, org) => {
    const rawNum = parseInt(org.mrr.replace(/[^0-9]/g, ''), 10);
    return acc + (isNaN(rawNum) ? 0 : rawNum);
  }, 0);

  // Calculate quota overages dynamically based on current certificates vs maxCertificates
  const overageCount = metrics?.usageByTenant?.reduce((acc: number, t: any) => {
    if (t.currentCertificates > t.maxCertificates) {
      return acc + (t.currentCertificates - t.maxCertificates);
    }
    return acc;
  }, 0) ?? 0;

  const estimatedOverageCost = overageCount * 2.5; // e.g. $2.50 per additional metered certificate

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-[28px] soft-card p-6 mr-3 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">AWS Marketplace Metered Invoicing</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Live telemetry aggregation reported to AWS Marketplace Metering Service for customer certificate volume and overages.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchMetrics}
            disabled={loading}
            className="p-2 border border-slate-200 rounded-xl hover:bg-slate-50 text-slate-600 transition-colors cursor-pointer"
            title="Refresh Metering Telemetry"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-emerald-600' : ''}`} />
=======
import React, { useState } from 'react';
import { Receipt } from 'lucide-react';
import { InfoBubble, StatusBadge } from '@clm/ui';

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
    <div className="space-y-6 mr-3">
      <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <h3 className="text-base font-bold text-slate-900">AWS Marketplace Metered Invoicing</h3>
            <InfoBubble
              variant="info"
              title="AWS Marketplace Metered Invoicing"
              content="Live metered usage computed from PostgreSQL certificates, online gateways, and paid CA orders, with persisted billing_invoices."
              iconClassName="h-3.5 w-3.5 text-slate-400"
              className="shrink-0"
            />
          </div>
          <button
            type="button"
            disabled={isGenerating}
            onClick={handleGenerate}
            className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>{isGenerating ? 'Generating...' : 'Generate Monthly Invoices'}</span>
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
<<<<<<< HEAD
            <div className="text-xs font-bold text-slate-500">Billed Volume (Current Month)</div>
            <div className="text-2xl font-black text-slate-900 mt-1">
              {totalCertificates} Active Certs
            </div>
            <div className="text-xs text-emerald-600 font-medium mt-1 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Synced from Tenant Fleet Datastores</span>
=======
            <div className="text-xs font-bold text-slate-500">Metered Volume (Current Month)</div>
            <div className="text-2xl font-black text-slate-900 mt-1">
              {summary?.totalActiveCerts ?? 0} Active Certs
            </div>
            <div className="text-xs text-emerald-600 font-medium mt-1">
              {summary?.totalOnlineGateways ?? 0} Online Gateways • {summary?.totalPaidCaOrders ?? 0} Paid CA Orders
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-500">Platform MRR</div>
            <div className="text-2xl font-black text-emerald-600 mt-1">
<<<<<<< HEAD
              ${totalMrr.toLocaleString()}
            </div>
            <div className="text-xs text-slate-500 font-medium mt-1">
              Across {activeTenantsCount} active tenant subscriptions
=======
              ${(summary?.platformMrr ?? 0).toLocaleString('en-US')}
            </div>
            <div className="text-xs text-slate-500 font-medium mt-1">
              Across {summary?.activeSubscriptions ?? 0} active subscriptions
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
<<<<<<< HEAD
            <div className="text-xs font-bold text-slate-500">Overages Reported</div>
            <div className="text-2xl font-black text-slate-900 mt-1">
              ${estimatedOverageCost.toFixed(2)}
            </div>
            <div className="text-xs text-slate-500 font-medium mt-1">
              {overageCount === 0 ? (
                <span className="text-emerald-600">All tenants within allocated plan quotas</span>
              ) : (
                <span className="text-amber-600 flex items-center gap-1 font-semibold">
                  <AlertTriangle className="w-3 h-3" />
                  {overageCount} certs billed as metered overage
                </span>
              )}
            </div>
=======
            <div className="text-xs font-bold text-slate-500">Overages Calculated</div>
            <div className="text-2xl font-black text-slate-900 mt-1">
              ${((summary?.totalOverageCents ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
            <div className="text-xs text-slate-400 font-medium mt-1">Computed from plan quotas</div>
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
          </div>
        </div>

        {/* Breakdown table if usage data is available */}
        {metrics?.usageByTenant && metrics.usageByTenant.length > 0 && (
          <div className="pt-2">
            <div className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-emerald-600" />
              <span>Tenant Metering & AWS Marketplace Identifiers</span>
            </div>
            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Tenant Organization</th>
                    <th className="py-2.5 px-3">Subscription Tier</th>
                    <th className="py-2.5 px-3">Active Certificates</th>
                    <th className="py-2.5 px-3">Gateways Connected</th>
                    <th className="py-2.5 px-3">AWS Account ID</th>
                    <th className="py-2.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {metrics.usageByTenant.map((row: any) => (
                    <tr key={row.id} className="hover:bg-slate-50/50">
                      <td className="py-2 px-3 font-bold text-slate-900">{row.name}</td>
                      <td className="py-2 px-3">{row.tier}</td>
                      <td className="py-2 px-3">
                        <span className="font-bold">{row.currentCertificates}</span>
                        <span className="text-slate-400 text-[10px]"> / {row.maxCertificates}</span>
                      </td>
                      <td className="py-2 px-3 font-semibold">{row.currentGateways}</td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                        {row.awsAccountId || 'DIRECT'}
                      </td>
                      <td className="py-2 px-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          row.status === 'ACTIVE' 
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}>
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
        <h4 className="text-sm font-bold text-slate-900">Persisted Billing Invoices (PostgreSQL)</h4>
        {invoices.length === 0 ? (
          <div className="py-8 text-center text-xs font-semibold text-slate-400">
            No invoices generated yet. Click &quot;Generate Monthly Invoices&quot; to snapshot current metered usage.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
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
