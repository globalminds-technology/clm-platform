import React from 'react';
import { CardHeaderRow, StatusBadge, InfoBubble } from '@clm/ui';
import type { AdminFleetGateway } from '@clm/api-client';

interface OnPremViewProps {
  onPremGateways: AdminFleetGateway[];
}

export const OnPremView: React.FC<OnPremViewProps> = ({ onPremGateways }) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-0 sm:mr-3 mb-6 space-y-5">
      <CardHeaderRow
        className="pb-4"
        heading={
          <>
            <h3 className="text-base font-extrabold text-[#0F172A]">On-Premises Datacenters &amp; VMs</h3>
            <InfoBubble
              variant="info"
              title="On-Premises Datacenters"
              content="On-premises and VM-hosted satellite gateways registered in PostgreSQL across all tenants."
              iconClassName="h-3.5 w-3.5 text-slate-400"
              className="shrink-0"
            />
          </>
        }
        actions={
          <span className="whitespace-nowrap rounded-xl bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
            On-Prem Nodes: {onPremGateways.length}
          </span>
        }
      />

      {onPremGateways.length === 0 ? (
        <div className="py-12 text-center text-xs font-semibold text-slate-400">
          No on-premises VM gateways enrolled across any tenant yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {onPremGateways.map((op) => (
            <div key={op.id} className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
              <div className="flex justify-between items-center">
                <div>
                  <div className="text-sm font-extrabold text-[#0F172A]">{op.name}</div>
                  <div className="text-[11px] text-slate-500 font-semibold">{op.tenantName}</div>
                </div>
                <StatusBadge variant={op.status === 'ONLINE' ? 'healthy' : 'warning'} label={op.status} />
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-400">IP Address: </span>
                  <span className="font-mono font-bold text-slate-700">{op.ip}</span>
                </div>
                <div>
                  <span className="text-slate-400">Managed Certs: </span>
                  <span className="font-bold text-blue-600">{op.certsCount} Active</span>
                </div>
              </div>
              <div className="text-xs font-mono text-slate-500 bg-white p-2.5 rounded-xl border border-slate-200/60">
                Host: {op.hostname} • v{op.version}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
