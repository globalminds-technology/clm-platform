import React from 'react';
import { StatusBadge, InfoBubble } from '@clm/ui';
import type { CloudAccountEndpoint } from '../../../types';

interface CloudEndpointsViewProps {
  cloudAccounts: CloudAccountEndpoint[];
}

export const CloudEndpointsView: React.FC<CloudEndpointsViewProps> = ({ cloudAccounts }) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-extrabold text-[#0F172A]">Connected Cloud Accounts (Multi-Cloud Orchestration)</h3>
          <InfoBubble
            variant="info"
            title="Connected Cloud Accounts"
            content="Cross-account IAM role assumptions for automated certificate binding and DNS validation across AWS, GCP, and Azure. Enables zero-touch certificate deployment to cloud load balancers and CDNs."
            iconClassName="h-3.5 w-3.5 text-slate-400"
            className="shrink-0"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {cloudAccounts.map((acc) => (
          <div key={acc.id} className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
            <div className="flex justify-between items-center">
              <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-800 font-black text-xs">
                {acc.provider}
              </span>
              <StatusBadge variant="healthy" label={acc.status} />
            </div>
            <div>
              <div className="text-[11px] text-slate-400 font-bold uppercase">Account Identifier</div>
              <div className="text-sm font-extrabold text-[#0F172A] font-mono mt-0.5">{acc.accountId}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400 font-bold uppercase">Role ARN / Service Account</div>
              <div className="text-xs text-slate-600 font-mono truncate">{acc.roleArn}</div>
            </div>
            <div className="pt-2 border-t border-slate-200/60 flex justify-between text-xs font-bold">
              <span className="text-slate-500">Region: {acc.region}</span>
              <span className="text-blue-600">{acc.endpointsCount} Target Endpoints</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
