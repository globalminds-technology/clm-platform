import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { StatusBadge, InfoBubble } from '@clm/ui';
import type { Organization } from '../../../types';

interface VerificationsViewProps {
  organizations: Organization[];
  onApproveTenant: (tenantId: string) => void;
}

export const VerificationsView: React.FC<VerificationsViewProps> = ({
  organizations,
  onApproveTenant,
}) => {
  const pending = organizations.filter((o) => o.status === 'PENDING_APPROVAL');

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-[28px] soft-card p-6 mr-3 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <h3 className="text-base font-bold text-slate-900">Enterprise Tenant Approvals</h3>
            <InfoBubble
              variant="info"
              title="Enterprise Tenant Approvals"
              content="Review and approve incoming customer workspaces requesting Dedicated VPC Gateways and Cloud KMS bindings. 4-Eyes approval workflow ensures compliance before provisioning."
              iconClassName="h-3.5 w-3.5 text-slate-400"
              className="shrink-0"
            />
          </div>
        </div>

        {pending.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-xs font-medium">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
            No pending tenant approvals in queue. All customer workspaces are active.
          </div>
        ) : (
          <div className="space-y-3">
            {pending.map((org) => (
              <div key={org.id} className="p-4 rounded-2xl border border-amber-200 bg-amber-50/40 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900">{org.name}</span>
                    <StatusBadge variant="warning" label="PENDING VERIFICATION" />
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    Requested Tier: <strong>{org.tier}</strong> • Joined: {org.joinedAt}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onApproveTenant(org.id)}
                    className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold"
                  >
                    Approve Tenant
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
