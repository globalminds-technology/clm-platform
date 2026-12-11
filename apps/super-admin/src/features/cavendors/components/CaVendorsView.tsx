import React from 'react';
import { CardHeaderRow, StatusBadge, InfoBubble } from '@clm/ui';
import type { AdminCaProviderHealth } from '@clm/api-client';

interface CaVendorsViewProps {
  providers: AdminCaProviderHealth[];
}

export const CaVendorsView: React.FC<CaVendorsViewProps> = ({ providers }) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-0 sm:mr-3 mb-6 space-y-5">
      <CardHeaderRow
        className="pb-4"
        heading={
          <>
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
          </>
        }
        actions={
          <span className="whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
            Direct Tenant Billing (Zero Reseller)
          </span>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {providers.map((ca) => (
          <div
            key={ca.id}
            className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3"
          >
            <div className="flex flex-wrap justify-between items-start gap-2">
              <div className="min-w-0 font-extrabold text-sm text-[#0F172A] break-words">{ca.name}</div>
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
