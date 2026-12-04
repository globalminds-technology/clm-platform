import React from 'react';
import { StatusBadge, InfoBubble } from '@clm/ui';
import type { OnPremEndpoint } from '../../../types';

interface OnPremViewProps {
  onPremEndpoints: OnPremEndpoint[];
}

export const OnPremView: React.FC<OnPremViewProps> = ({ onPremEndpoints }) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-extrabold text-[#0F172A]">On-Premises Datacenters & VMs</h3>
          <InfoBubble
            variant="info"
            title="On-Premises Datacenters"
            content="Direct IP/SSH subnet peering for legacy financial and hospital server clusters. Secure tunnels enable certificate lifecycle management without exposing on-prem infrastructure to the public internet."
            iconClassName="h-3.5 w-3.5 text-slate-400"
            className="shrink-0"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {onPremEndpoints.map((op) => (
          <div key={op.id} className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
            <div className="flex justify-between items-center">
              <div className="text-sm font-extrabold text-[#0F172A]">{op.name}</div>
              <StatusBadge variant="healthy" label={op.status} />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-slate-400">Subnet CIDR: </span>
                <span className="font-mono font-bold text-slate-700">{op.subnetCidr}</span>
              </div>
              <div>
                <span className="text-slate-400">Satellites: </span>
                <span className="font-bold text-blue-600">{op.vSatelliteCount} Active</span>
              </div>
            </div>
            <div className="text-xs font-mono text-slate-500 bg-white p-2.5 rounded-xl border border-slate-200/60">
              Bastion: {op.bastionHost}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
