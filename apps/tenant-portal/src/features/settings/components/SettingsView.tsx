import React from 'react';
import { type Tenant, type CloudAccount } from '@clm/shared-types';
import { GeneralSettings } from './GeneralSettings';
import { CloudAccounts } from './CloudAccounts';
import { AnimatedPillTabs } from '@clm/ui';

interface SettingsViewProps {
  currentTenant: Tenant | null;
  onTenantUpdated: (tenant: Tenant) => void;
  settingsSubTab: 'general' | 'cloud-accounts';
  setSettingsSubTab: (subTab: 'general' | 'cloud-accounts') => void;
  cloudAccounts: CloudAccount[];
  onCloudAccountsUpdated: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentTenant,
  onTenantUpdated,
  settingsSubTab,
  setSettingsSubTab,
  cloudAccounts,
  onCloudAccountsUpdated,
}) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-6">
      {/* Header and Sub-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
        <div>
          <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">Tenant Settings</h3>
          <p className="text-xs text-slate-500">Organization details and cloud providers. Certificate authorities are under Integrations; users, roles and SSO are under Account.</p>
        </div>
        <AnimatedPillTabs
          options={[
            { value: 'general' as const, label: 'General' },
            { value: 'cloud-accounts' as const, label: `Cloud Providers (${cloudAccounts.length})` },
          ]}
          value={settingsSubTab}
          onChange={setSettingsSubTab}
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
    </div>
  );
};
