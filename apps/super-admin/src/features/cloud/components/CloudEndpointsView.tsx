import React from 'react';
import { StatusBadge } from '@clm/ui';
import type { CloudAccountEndpoint } from '../../../types';

interface CloudEndpointsViewProps {
  cloudAccounts: CloudAccountEndpoint[];
  onTestConnection?: (id: string) => void;
  testingId?: string | null;
  onRefresh?: () => void;
  loading?: boolean;
}

export const CloudEndpointsView: React.FC<CloudEndpointsViewProps> = ({
  cloudAccounts,
  onTestConnection,
  testingId,
  onRefresh,
  loading,
}) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div>
          <h3 className="text-base font-extrabold text-[#0F172A]">Connected Cloud Accounts (Multi-Cloud Orchestration)</h3>
          <p className="text-xs text-slate-500">Cross-account IAM role assumptions for automated certificate binding and DNS validation.</p>
        </div>
        <div className="flex items-center gap-2">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="px-3 py-1 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Refreshing...' : 'Refresh Accounts'}
            </button>
          )}
          <span className="px-3 py-1 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs">
            Accounts: {cloudAccounts.length}
          </span>
        </div>
      </div>

      {loading && cloudAccounts.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400 font-medium animate-pulse">
          Loading connected cloud accounts from IAM registry...
        </div>
      ) : cloudAccounts.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400 font-medium">
          No cloud accounts currently connected.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {cloudAccounts.map((acc) => (
            <div key={acc.id} className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
              <div className="flex justify-between items-center">
                <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-800 font-black text-xs">
                  {acc.provider}
                </span>
                <StatusBadge variant={acc.status === 'ACTIVE' ? 'healthy' : 'critical'} label={acc.status} />
              </div>
              <div>
                <div className="text-[11px] text-slate-400 font-bold uppercase">Account Identifier</div>
                <div className="text-sm font-extrabold text-[#0F172A] font-mono mt-0.5 truncate">{acc.accountId}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400 font-bold uppercase">Role ARN / Service Account</div>
                <div className="text-xs text-slate-600 font-mono truncate">{acc.roleArn}</div>
              </div>
              <div className="pt-2 border-t border-slate-200/60 flex justify-between items-center text-xs font-bold">
                <span className="text-slate-500">Region: {acc.region}</span>
                {onTestConnection && (
                  <button
                    type="button"
                    onClick={() => onTestConnection(acc.id)}
                    disabled={testingId === acc.id}
                    className="px-2 py-0.5 rounded text-[10px] font-bold text-blue-600 hover:bg-blue-50 border border-blue-200 cursor-pointer disabled:opacity-50"
                  >
                    {testingId === acc.id ? 'Testing...' : 'Test Connection'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
