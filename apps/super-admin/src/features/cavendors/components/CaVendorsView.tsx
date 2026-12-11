import React from 'react';
import { StatusBadge, InfoBubble } from '@clm/ui';
import type { AdminCaProviderHealth } from '@clm/api-client';

interface CaVendorsViewProps {
  providers: AdminCaProviderHealth[];
}

const VARIANT: Record<string, 'healthy' | 'warning' | 'critical' | 'default'> = {
  OPERATIONAL: 'healthy',
  DEGRADED: 'warning',
  FAILING: 'critical',
  NO_RECENT_ORDERS: 'default',
};

const LABEL: Record<string, string> = {
  OPERATIONAL: 'Operational',
  DEGRADED: 'Degraded',
  FAILING: 'Failing',
  NO_RECENT_ORDERS: 'No orders in 24h',
};

const providerName = (p: string) =>
  p
    .toLowerCase()
    .split('_')
    .map((w) => (w.length <= 3 ? w.toUpperCase() : w[0]!.toUpperCase() + w.slice(1)))
    .join(' ');

export const CaVendorsView: React.FC<CaVendorsViewProps> = ({ providers }) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-extrabold text-[#0F172A]">Certificate Provider Health</h3>
          <InfoBubble
            variant="info"
            title="Certificate Provider Health"
            content="Built from tenants' connected provider accounts and their orders in the last 24 hours. A provider appears once a tenant connects an account or places an order."
            iconClassName="h-3.5 w-3.5 text-slate-400"
            className="shrink-0"
          />
        </div>
        <span className="px-3 py-1 rounded-xl bg-slate-50 text-slate-600 font-bold text-xs border border-slate-200">
          Providers in use: {providers.length}
        </span>
      </div>

      {providers.length === 0 ? (
        <div className="p-8 text-center text-xs font-semibold text-slate-400 border border-dashed border-slate-200 rounded-2xl">
          No tenant has connected a certificate provider or placed an order yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {providers.map((ca) => (
            <div key={ca.id} className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
              <div className="flex justify-between items-start gap-2">
                <div className="font-extrabold text-sm text-[#0F172A]">{providerName(ca.provider)}</div>
                <StatusBadge variant={VARIANT[ca.status] ?? 'default'} label={LABEL[ca.status] ?? ca.status} />
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="text-lg font-black text-emerald-600">{ca.issued24h}</div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Issued 24h</div>
                </div>
                <div>
                  <div className="text-lg font-black text-rose-600">{ca.failed24h}</div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Failed 24h</div>
                </div>
                <div>
                  <div className="text-lg font-black text-slate-700">{ca.pendingOrders}</div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Pending</div>
                </div>
              </div>
              <div className="pt-3 border-t border-slate-200/60 space-y-1 text-xs font-bold">
                <div className="flex justify-between">
                  <span className="text-slate-500">Tenant accounts</span>
                  <span className="text-slate-900">
                    {ca.connectedTenantAccounts} ({ca.tenants} tenant{ca.tenants === 1 ? '' : 's'})
                  </span>
                </div>
                {ca.accountsWithErrors > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Accounts with errors</span>
                    <span className="text-amber-600">{ca.accountsWithErrors}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Last issued</span>
                  <span className="text-slate-900">
                    {ca.lastIssuedAt ? new Date(ca.lastIssuedAt).toLocaleString() : 'Never'}
                  </span>
                </div>
              </div>
              {ca.lastError && (
                <div className="text-[11px] text-rose-600 font-semibold break-words" title={ca.lastError}>
                  Last error: {ca.lastError.length > 140 ? `${ca.lastError.slice(0, 140)}…` : ca.lastError}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
