import React from 'react';
import { StatusBadge, InfoBubble } from '@clm/ui';
import type { CaVendorPool } from '../../../types';

interface CaVendorsViewProps {
  caVendors: CaVendorPool[];
  onTopUp: (id: string) => void;
}

export const CaVendorsView: React.FC<CaVendorsViewProps> = ({ caVendors, onTopUp }) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-extrabold text-[#0F172A]">Commercial SSL Certificate Authority Purchasing</h3>
          <InfoBubble
            variant="info"
            title="CA Vendor Purchasing"
            content="Master CA accounts, API credentials, and shared balance pools for enterprise auto-issuance. Supports DigiCert, Sectigo, Let's Encrypt, and custom ACME providers with automatic balance top-up."
            iconClassName="h-3.5 w-3.5 text-slate-400"
            className="shrink-0"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {caVendors.map((ca) => (
          <div key={ca.id} className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-4 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex justify-between items-start">
                <div className="font-extrabold text-sm text-[#0F172A]">{ca.name}</div>
                <StatusBadge variant="healthy" label={ca.status} />
              </div>
              <div>
                <div className="text-[11px] text-slate-400 font-bold uppercase">Balance Remaining</div>
                <div className="text-2xl font-black text-blue-600 mt-0.5">{ca.balanceRemaining}</div>
              </div>
              <div className="text-[11px] text-slate-500 font-mono truncate">{ca.apiEndpoint}</div>
            </div>
            {ca.balanceRemaining.startsWith('$') && (
              <button
                type="button"
                onClick={() => onTopUp(ca.id)}
                className="w-full py-2 rounded-xl primary-gradient-btn text-xs font-bold transition-all cursor-pointer shadow-sm"
              >
                Top-up Balance (+$5,000)
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
