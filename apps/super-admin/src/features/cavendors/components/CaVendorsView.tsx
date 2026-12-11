import React from 'react';
import { StatusBadge, InfoBubble } from '@clm/ui';
import type { AdminCaProviderHealth } from '@clm/api-client';

interface CaVendorsViewProps {
  providers: AdminCaProviderHealth[];
}

export const CaVendorsView: React.FC<CaVendorsViewProps> = ({ providers }) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-extrabold text-[#0F172A]">
            Upstream Certificate Authority API Health (BYO-CA Model)
          </h3>
          <InfoBubble
            variant="info"
            title="BYO-CA Model"
            content="Tenants manage and pay for their own CA accounts directly with DigiCert, Sectigo, Entrust, or Let's Encrypt and configure encrypted API credentials in Tenant Portal. Super Admin monitors upstream CA driver health only."
            iconClassName="h-3.5 w-3.5 text-slate-400"
            className="shrink-0"
          />
        </div>
        <span className="px-3 py-1 rounded-xl bg-emerald-50 text-emerald-700 font-bold text-xs border border-emerald-200">
          Direct Tenant Billing (Zero Reseller)
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {providers.map((ca) => (
          <div
            key={ca.id}
            className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3"
          >
            <div className="flex justify-between items-start gap-2">
              <div className="font-extrabold text-sm text-[#0F172A]">{ca.name}</div>
              <StatusBadge variant="healthy" label={ca.status} />
            </div>
            <div>
              <div className="text-[11px] text-slate-400 font-bold uppercase">Credential Model</div>
              <div className="text-xs font-mono font-bold text-blue-700 mt-0.5">{ca.authModel}</div>
            </div>
            <div className="text-[11px] text-slate-500 font-mono truncate">{ca.apiEndpoint}</div>
            <div className="pt-2 border-t border-slate-200/60 flex justify-between text-xs font-bold">
              <span className="text-slate-500">Tenant BYO-CA Accounts</span>
              <span className="text-slate-900">{ca.connectedTenantAccounts}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
