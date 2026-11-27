import React from 'react';
import { StatusBadge } from '@clm/ui';
import type { CaVendorPool } from '../../../types';

interface CaVendorsViewProps {
  caVendors: CaVendorPool[];
  onSetDefault?: (id: string) => void;
  onRefresh?: () => void;
  loading?: boolean;
}

export const CaVendorsView: React.FC<CaVendorsViewProps> = ({
  caVendors,
  onSetDefault,
  onRefresh,
  loading,
}) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div>
          <h3 className="text-base font-extrabold text-[#0F172A]">Commercial SSL Certificate Authority Purchasing</h3>
          <p className="text-xs text-slate-500">Master CA accounts, API credentials, and shared balance pools for enterprise auto-issuance.</p>
        </div>
        <div className="flex items-center gap-2">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="px-3 py-1 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Refreshing...' : 'Refresh Providers'}
            </button>
          )}
          <span className="px-3 py-1 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs">
            Providers: {caVendors.length}
          </span>
        </div>
      </div>

      {loading && caVendors.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400 font-medium animate-pulse">
          Loading Certificate Authority integrations from platform registry...
        </div>
      ) : caVendors.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400 font-medium">
          No external Certificate Authorities configured.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {caVendors.map((ca) => (
            <div key={ca.id} className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-4 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex justify-between items-start">
                  <div className="font-extrabold text-sm text-[#0F172A]">{ca.name}</div>
                  <StatusBadge variant="healthy" label={ca.status} />
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 font-bold uppercase">Balance & Quota</div>
                  <div className="text-2xl font-black text-blue-600 mt-0.5">{ca.balanceRemaining}</div>
                </div>
                <div className="text-[11px] text-slate-500 font-mono truncate">{ca.apiEndpoint}</div>
              </div>
              {onSetDefault && !ca.status.includes('DEFAULT') && (
                <button
                  type="button"
                  onClick={() => onSetDefault(ca.id)}
                  className="w-full py-2 rounded-xl primary-gradient-btn text-xs font-bold transition-all cursor-pointer shadow-sm"
                >
                  Set as Default Issuance CA
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
