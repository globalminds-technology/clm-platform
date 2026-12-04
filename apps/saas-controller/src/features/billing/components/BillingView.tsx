import React from 'react';
import { InfoBubble } from '@clm/ui';

export const BillingView: React.FC = () => {
  return (
    <div className="space-y-6">
      <div className="bg-white rounded-[28px] soft-card p-6 mr-3 space-y-4">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-bold text-slate-900">AWS Marketplace Metered Invoicing</h3>
          <InfoBubble
            variant="info"
            title="AWS Marketplace Metered Invoicing"
            content="Automated telemetry reporting to AWS Marketplace Metering Service for customer certificate volume overages. Tracks usage across all subscriptions and reports to AWS for accurate billing."
            iconClassName="h-3.5 w-3.5 text-slate-400"
            className="shrink-0"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-500">Billed Volume (Current Month)</div>
            <div className="text-2xl font-black text-slate-900 mt-1">83 Active Certs</div>
            <div className="text-xs text-emerald-600 font-medium mt-1">Synced to AWS Metering API</div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-500">Platform MRR</div>
            <div className="text-2xl font-black text-emerald-600 mt-1">$10,400</div>
            <div className="text-xs text-slate-500 font-medium mt-1">Across 4 active subscriptions</div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-500">Overages Reported</div>
            <div className="text-2xl font-black text-slate-900 mt-1">$0.00</div>
            <div className="text-xs text-slate-400 font-medium mt-1">All tenants within plan quotas</div>
          </div>
        </div>
      </div>
    </div>
  );
};
