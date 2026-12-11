import React from 'react';
import { type Tenant, type CloudAccount, type CaIntegration, type User } from '@clm/shared-types';
import { useAuth } from '../../../context/AuthContext';
import { GeneralSettings } from './GeneralSettings';
import { CloudAccounts } from './CloudAccounts';
import { TeamRbac } from './TeamRbac';
import { CaIntegrations } from './CaIntegrations';
import { AnimatedPillTabs } from '@clm/ui';

interface SettingsViewProps {
  currentTenant: Tenant | null;
  onTenantUpdated: (tenant: Tenant) => void;
  settingsSubTab: 'general' | 'cloud-accounts' | 'team' | 'ca-integrations';
  setSettingsSubTab: (subTab: 'general' | 'cloud-accounts' | 'team' | 'ca-integrations') => void;
  cloudAccounts: CloudAccount[];
  onCloudAccountsUpdated: () => void;
  caIntegrations: CaIntegration[];
  onCaIntegrationsUpdated: () => void;
  members: User[];
  onMembersUpdated: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentTenant,
  onTenantUpdated,
  settingsSubTab,
  setSettingsSubTab,
  cloudAccounts,
  onCloudAccountsUpdated,
  caIntegrations,
  onCaIntegrationsUpdated,
  members,
  onMembersUpdated,
}) => {
  const { can } = useAuth();
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-0 sm:mr-3 mb-6 space-y-6">
      {/* Header and Sub-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
        <div>
          <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">Tenant Settings</h3>
          <p className="text-xs text-slate-500">Configure team access, RBAC permissions, and organization security.</p>
        </div>
        <AnimatedPillTabs
          options={[
            { value: 'general' as const, label: 'General' },
            { value: 'cloud-accounts' as const, label: `Cloud Providers (${cloudAccounts.length})` },
            ...(can('manageTeam')
              ? [{ value: 'team' as const, label: `Team & RBAC (${members.length})` }]
              : []),
            { value: 'ca-integrations' as const, label: `Certificate Authorities (${caIntegrations.length})` },
          ]}
          value={settingsSubTab}
          onChange={setSettingsSubTab}
          className="bg-[#F8FAFC] border border-slate-100"
        />
      </div>

      {settingsSubTab === 'general' && (
        <GeneralSettings
          currentTenant={currentTenant}
          onTenantUpdated={onTenantUpdated}
        />
      )}

      {settingsSubTab === 'cloud-accounts' && (
        <CloudAccounts
          cloudAccounts={cloudAccounts}
          onAccountsUpdated={onCloudAccountsUpdated}
        />
      )}

      {settingsSubTab === 'team' && (
        <TeamRbac
          members={members}
          onMembersUpdated={onMembersUpdated}
        />
      )}

      {settingsSubTab === 'ca-integrations' && (
        <CaIntegrations
          caIntegrations={caIntegrations}
          onCAsUpdated={onCaIntegrationsUpdated}
        />
      )}
    </div>
  );
};
