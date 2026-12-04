import React from 'react';
import { StatusBadge, InfoBubble } from '@clm/ui';
import type { Organization } from '../../../types';

interface TenantsViewProps {
  organizations: Organization[];
}

export const TenantsView: React.FC<TenantsViewProps> = ({ organizations }) => {
  return (
    <div className="space-y-6">
      <div className="bg-white rounded-[28px] soft-card p-6 mr-3 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <h3 className="text-base font-bold text-slate-900">Tenant Organizations & Workspaces</h3>
            <InfoBubble
              variant="info"
              title="Tenant Organizations"
              content="PostgreSQL Row-Level Security (RLS) ensures absolute data segregation between customer workspaces. Each tenant has isolated certificate inventory, gateway fleet, and billing."
              iconClassName="h-3.5 w-3.5 text-slate-400"
              className="shrink-0"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 bg-emerald-50 text-emerald-700 rounded-full text-xs font-bold border border-emerald-200">
              {organizations.filter((o) => o.status === 'ACTIVE').length} Active Organizations
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/75 text-slate-500 font-semibold uppercase tracking-wider border-y border-slate-100">
              <tr>
                <th className="py-3 px-4">Organization / Tenant</th>
                <th className="py-3 px-4">Tenant UUID & RLS</th>
                <th className="py-3 px-4">Tier</th>
                <th className="py-3 px-4">Inventory</th>
                <th className="py-3 px-4">MRR</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {organizations.map((org) => (
                <tr key={org.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-slate-900 text-sm">{org.name}</div>
                    <div className="text-[11px] text-slate-400 font-mono">slug: {org.slug}</div>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                    <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200 block max-w-xs truncate">
                      {org.id}
                    </span>
                    <span className="text-[10px] text-emerald-600 font-semibold mt-0.5 block">RLS Enforced: YES</span>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="px-2 py-1 bg-slate-100 text-slate-800 rounded-md font-bold text-[10px]">
                      {org.tier}
                    </span>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="text-slate-900 font-bold">{org.activeCerts} Certs</div>
                    <div className="text-slate-400 text-[10px]">{org.activeGateways} Gateways Connected</div>
                  </td>
                  <td className="py-3.5 px-4 font-bold text-slate-900">{org.mrr}</td>
                  <td className="py-3.5 px-4">
                    <StatusBadge
                      variant={org.status === 'ACTIVE' ? 'healthy' : 'warning'}
                      label={org.status}
                    />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <button
                      type="button"
                      className="px-3 py-1 text-xs font-bold text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors border border-emerald-200"
                    >
                      Manage
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
