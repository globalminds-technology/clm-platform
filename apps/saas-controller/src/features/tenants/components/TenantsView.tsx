import React, { useState } from 'react';
import { StatusBadge, InfoBubble, Modal } from '@clm/ui';
import type { Organization } from '../../../types';
import { TenantProducts } from './TenantProducts';

interface TenantsViewProps {
  organizations: Organization[];
  onUpdateTier: (
    tenantId: string,
    tier: string,
    maxCertificates?: number,
    maxGateways?: number,
  ) => Promise<void>;
  onUpdateStatus: (tenantId: string, status: string) => Promise<void>;
  /** Open the Main Gateway page. */
  onOpenMainGateways?: () => void;
}

const TIERS = ['COMMUNITY', 'AWS_MARKETPLACE_PAYGO', 'PROFESSIONAL', 'ENTERPRISE'];

export const TenantsView: React.FC<TenantsViewProps> = ({
  organizations,
  onUpdateTier,
  onUpdateStatus,
  onOpenMainGateways,
}) => {
  const [editingOrg, setEditingOrg] = useState<Organization | null>(null);
  const [tier, setTier] = useState('COMMUNITY');
  const [maxCerts, setMaxCerts] = useState(50);
  const [maxGateways, setMaxGateways] = useState(2);
  const [status, setStatus] = useState('ACTIVE');
  const [isSaving, setIsSaving] = useState(false);

  const openManage = (org: Organization) => {
    setEditingOrg(org);
    setTier(org.tier);
    setMaxCerts(org.maxCertificates ?? 50);
    setMaxGateways(org.maxGateways ?? 2);
    setStatus(org.status);
  };

  const handleSave = async () => {
    if (!editingOrg) return;
    setIsSaving(true);
    try {
      await onUpdateTier(editingOrg.id, tier, maxCerts, maxGateways);
      if (status !== editingOrg.status) {
        await onUpdateStatus(editingOrg.id, status);
      }
      setEditingOrg(null);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-[28px] soft-card p-6 mr-3 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <h3 className="text-base font-bold text-slate-900">Tenant Organizations &amp; Workspaces</h3>
            <InfoBubble
              variant="info"
              title="Tenant Organizations"
              content="PostgreSQL Row-Level Security (RLS) ensures absolute data segregation between customer workspaces. Manage subscription tiers, quotas, and suspension state."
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
                <th className="py-3 px-4">Tenant UUID &amp; RLS</th>
                <th className="py-3 px-4">Tier &amp; Quotas</th>
                <th className="py-3 px-4">Inventory</th>
                <th className="py-3 px-4">Main gateway</th>
                <th className="py-3 px-4">Products</th>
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
                    <div className="text-[10px] text-slate-400 mt-1">
                      Max {org.maxCertificates ?? 50} Certs • {org.maxGateways ?? 2} GWs
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="text-slate-900 font-bold">{org.activeCerts} Certs</div>
                    <div className="text-slate-400 text-[10px]">{org.activeGateways} Gateways</div>
                  </td>
                  <td className="py-3.5 px-4 text-[11px]">
                    <div className="font-bold text-slate-900">Shared</div>
                    {((org.dedicatedMainGateways ?? 0) > 0 || (org.onPremMainGateways ?? 0) > 0) && (
                      <div className="text-slate-500">
                        {[(org.dedicatedMainGateways ?? 0) > 0 && `${org.dedicatedMainGateways} dedicated`, (org.onPremMainGateways ?? 0) > 0 && `${org.onPremMainGateways} on-premises`].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    {onOpenMainGateways && (
                      <button type="button" onClick={onOpenMainGateways} className="text-blue-600 font-semibold cursor-pointer">View</button>
                    )}
                  </td>
                  <td className="py-3.5 px-4"><TenantProducts tenantId={org.id} /></td>
                  <td className="py-3.5 px-4 font-bold text-slate-900">{org.mrr}</td>
                  <td className="py-3.5 px-4">
                    <StatusBadge
                      variant={
                        org.status === 'ACTIVE'
                          ? 'healthy'
                          : org.status === 'SUSPENDED'
                          ? 'critical'
                          : 'warning'
                      }
                      label={org.status}
                    />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => openManage(org)}
                      className="px-3 py-1 text-xs font-bold text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors border border-emerald-200 cursor-pointer"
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

      <Modal
        isOpen={Boolean(editingOrg)}
        onClose={() => setEditingOrg(null)}
        title={`Manage ${editingOrg?.name || 'Organization'}`}
      >
        <div className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700">Subscription Tier</label>
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value)}
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
            >
              {TIERS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700">Max Certificates</label>
              <input
                type="number"
                value={maxCerts}
                onChange={(e) => setMaxCerts(Number(e.target.value))}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700">Max Gateways</label>
              <input
                type="number"
                value={maxGateways}
                onChange={(e) => setMaxGateways(Number(e.target.value))}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700">Workspace Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="SUSPENDED">SUSPENDED</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingOrg(null)}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSave}
              className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {isSaving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
