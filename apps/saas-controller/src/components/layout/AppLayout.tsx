import React, { useState, useEffect } from 'react';
import {
  Building2,
  CreditCard,
  Package,
  FileCheck2,
  Briefcase,
  Zap,
  ShieldCheck,
  Layers,
  Plus,
} from 'lucide-react';
import { Sidebar, TopHeader } from '@clm/ui';
import type { TabType } from '../../types';

interface AppLayoutProps {
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  pendingCount: number;
  onOpenAddOrg: () => void;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  activeTab,
  setActiveTab,
  searchTerm,
  setSearchTerm,
  pendingCount,
  onOpenAddOrg,
  children,
}) => {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [currentUser, setCurrentUser] = useState<{
    name: string;
    role: string;
    initials: string;
  }>({
    name: 'Operator',
    role: 'SAAS_CONTROLLER',
    initials: 'OP',
  });

  useEffect(() => {
    // Try to load operator profile from localStorage or auth token
    try {
      const storedUser = localStorage.getItem('clm_user');
      if (storedUser) {
        const parsed = JSON.parse(storedUser);
        const fullName = `${parsed.firstName || ''} ${parsed.lastName || ''}`.trim() || parsed.email || 'Operator';
        const initials = ((parsed.firstName?.[0] || '') + (parsed.lastName?.[0] || parsed.email?.[0] || 'O')).toUpperCase();
        setCurrentUser({
          name: fullName,
          role: parsed.role || 'SAAS_CONTROLLER',
          initials,
        });
      }
    } catch {
      // Keep default
    }
  }, []);

  const navItems = [
    {
      id: 'tenants',
      label: 'Organizations & RLS',
      icon: <Building2 className="h-5 w-5" />,
      active: activeTab === 'tenants',
      onClick: () => setActiveTab('tenants'),
    },
    {
      id: 'verifications',
      label: 'Verification Queue',
      icon: <FileCheck2 className="h-5 w-5" />,
      badge: pendingCount > 0 ? `${pendingCount}` : undefined,
      active: activeTab === 'verifications',
      onClick: () => setActiveTab('verifications'),
    },
    {
      id: 'subscriptions',
      label: 'Subscription Tiers',
      icon: <Package className="h-5 w-5" />,
      active: activeTab === 'subscriptions',
      onClick: () => setActiveTab('subscriptions'),
    },
    {
      id: 'billing',
      label: 'AWS Metered Billing',
      icon: <CreditCard className="h-5 w-5" />,
      active: activeTab === 'billing',
      onClick: () => setActiveTab('billing'),
    },
    {
      id: 'releases',
      label: 'Gateway Releases',
      icon: <Zap className="h-5 w-5" />,
      active: activeTab === 'releases',
      onClick: () => setActiveTab('releases'),
    },
    {
      id: 'compliance',
      label: 'Global Audit & SOC2',
      icon: <ShieldCheck className="h-5 w-5" />,
      active: activeTab === 'compliance',
      onClick: () => setActiveTab('compliance'),
    },
  ];

  const getHeaderTitle = () => {
    switch (activeTab) {
      case 'tenants': return 'Customer Organizations & Workspace Directory';
      case 'verifications': return 'Security Verification Queue';
      case 'subscriptions': return 'Subscription Plans & Tier Quotas';
      case 'billing': return 'AWS Marketplace Metered Billing Service';
      case 'releases': return 'Gateway Daemon Binary Version Release Center';
      case 'compliance': return 'Global Legal, GDPR & SOC2 Regulatory Audit';
    }
  };

  const getHeaderSubtitle = () => {
    switch (activeTab) {
      case 'tenants': return 'Multi-tenant RLS workspace isolation, plan tiers, and active subscription MRR';
      case 'verifications': return 'Pending security review and compliance approval queue for new organizations';
      case 'subscriptions': return 'Plan limits, certificate quotas, and gateway deployment entitlement tiers';
      case 'billing': return 'Automated hourly usage metering sent to AWS Marketplace Metering Service';
      case 'releases': return 'Publish official satellite gateway runtime updates with automated checksums';
      case 'compliance': return 'Cross-tenant cryptographic governance, key residence certification, and SOC 2 / ISO 27001 packages';
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6FB] text-[#0F172A] flex p-3 font-sans selection:bg-emerald-500/20 selection:text-emerald-700">
      {/* 1. Shared Sidebar Navigation */}
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        brandName="SaaS Controller"
        brandIcon={<Briefcase className="h-6 w-6" />}
        items={navItems}
        user={currentUser}
      />

      {/* 2. Main Work Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto px-4 py-2">
        <TopHeader
          icon={<Layers className="h-5 w-5 text-emerald-600" />}
          title={getHeaderTitle()}
          subtitle={getHeaderSubtitle()}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search organizations or releases..."
          userInitials={currentUser.initials}
          actionButton={
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                Port :3001
              </span>
              <button
                type="button"
                onClick={onOpenAddOrg}
                className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-500/20 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Organization</span>
              </button>
            </div>
          }
        />

        {/* Tab View Content */}
        {children}
      </div>
    </div>
  );
};
