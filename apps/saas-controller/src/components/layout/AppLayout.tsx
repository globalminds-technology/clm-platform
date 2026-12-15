import React, { useState } from 'react';
import {
  Building2,
  CreditCard,
  Package,
  Briefcase,
  Zap,
  ShieldCheck,
  Layers,
  Plus,
  Server,
} from 'lucide-react';
import { Sidebar, TopHeader, InfoBubble } from '@clm/ui';
import { useAuth } from '../../context/AuthContext';
import type { TabType } from '../../types';
import { Permission } from '@clm/shared-types';

/** Owner tabs by permission: Operators run tenants and releases, Billing runs plans and invoices. */
export const OWNER_TAB_PERMISSION: Record<TabType, Permission> = {
  tenants: Permission.TENANT_MANAGE,
  gateway: Permission.TENANT_MANAGE, // Operators and Super Admin, view only
  subscriptions: Permission.PLAN_MANAGE,
  billing: Permission.PLATFORM_BILLING,
  releases: Permission.RELEASE_MANAGE,
  compliance: Permission.PLATFORM_ADMIN,
};

interface AppLayoutProps {
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  onOpenAddOrg: () => void;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  activeTab,
  setActiveTab,
  searchTerm,
  setSearchTerm,
  onOpenAddOrg,
  children,
}) => {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const { currentUser, logout, can } = useAuth();

  const userName = currentUser
    ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.email
    : 'Business Ops Admin';
  const userInitials = currentUser
    ? `${currentUser.firstName?.[0] || ''}${currentUser.lastName?.[0] || ''}`.toUpperCase() ||
      currentUser.email.slice(0, 2).toUpperCase()
    : 'BO';

  const navItems = ([
    {
      id: 'tenants',
      label: 'Organizations & RLS',
      icon: <Building2 className="h-5 w-5" />,
      active: activeTab === 'tenants',
      onClick: () => setActiveTab('tenants'),
    },
    {
      id: 'gateway',
      label: 'Main Gateway',
      icon: <Server className="h-5 w-5" />,
      active: activeTab === 'gateway',
      onClick: () => setActiveTab('gateway'),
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
  ]).filter((item) => can(OWNER_TAB_PERMISSION[item.id as TabType]));

  const getHeaderTitle = () => {
    switch (activeTab) {
      case 'tenants': return 'Customer Organizations & Workspace Directory';
      case 'gateway': return 'Main Gateway (Hub), Substations & Job Queue';
      case 'subscriptions': return 'Subscription Plans & Tier Quotas';
      case 'billing': return 'AWS Marketplace Metered Billing Service';
      case 'releases': return 'Gateway Daemon Binary Version Release Center';
      case 'compliance': return 'Global Legal, GDPR & SOC2 Regulatory Audit';
    }
  };

  const getHeaderInfoIcon = () => {
    const infoMap: Record<TabType, { title: string; content: string }> = {
      tenants: {
        title: 'Customer Organizations & Workspace Directory',
        content: 'Multi-tenant RLS workspace isolation, plan tiers, and active subscription MRR. Each tenant has isolated certificate inventory, gateway fleet, and billing.',
      },
      gateway: {
        title: 'Main Gateway (Hub), Substations & Job Queue',
        content: 'Health of the main gateway that substations connect to, every tenant\'s substations, and all scheduled, waiting, failed and stuck jobs. View only: customers manage their jobs in the Tenant Portal.',
      },
      subscriptions: {
        title: 'Subscription Plans & Tier Quotas',
        content: 'Plan limits, certificate quotas, and gateway deployment entitlement tiers. Four tiers from Starter PAYG to Enterprise Plus with PQC readiness.',
      },
      billing: {
        title: 'AWS Marketplace Metered Billing Service',
        content: 'Automated hourly usage metering sent to AWS Marketplace Metering Service. Tracks overages, MRR, and volume across all active subscriptions.',
      },
      releases: {
        title: 'Gateway Daemon Binary Version Release Center',
        content: 'Publish official satellite gateway runtime updates with automated checksums. Tracks adoption rates and SHA256 verification across connected gateways.',
      },
      compliance: {
        title: 'Global Legal, GDPR & SOC2 Regulatory Audit',
        content: 'Cross-tenant cryptographic governance, key residence certification, and SOC 2 / ISO 27001 packages. Automated audit package export with cryptographic signatures.',
      },
    };

    const info = infoMap[activeTab];
    if (!info) return null;

    return (
      <InfoBubble
        variant="info"
        title={info.title}
        content={info.content}
        iconClassName="h-3.5 w-3.5 text-slate-400"
        className="ml-1 shrink-0"
      />
    );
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
        user={{
          name: userName,
          role: currentUser?.role || 'SAAS_OPERATOR',
          initials: userInitials,
          email: currentUser?.email,
        }}
        onLogout={logout}
      />

      {/* 2. Main Work Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto px-4 py-2 transition-all duration-300 ease-in-out">
        <TopHeader
          icon={<Layers className="h-5 w-5 text-emerald-600" />}
          title={getHeaderTitle()}
          infoIcon={getHeaderInfoIcon()}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search organizations or releases..."
          userInitials={userInitials}
          actionButton={
            <button
              type="button"
              onClick={onOpenAddOrg}
              className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-500/20 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Add Organization</span>
            </button>
          }
        />

        {/* Tab View Content */}
        {children}
      </div>
    </div>
  );
};
