import React, { useState } from 'react';
import {
  Server,
  Network,
  FileText,
  Key,
  Cpu,
  Radio,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import {
  Sidebar,
  TopHeader,
  InfoBubble,
  MobileNav,
  usePhoneLayout,
  type SidebarNavItem,
} from '@clm/ui';
import { useAuth } from '../../context/AuthContext';
import type { SuperAdminTab } from '../../types';

interface AppLayoutProps {
  activeTab: SuperAdminTab;
  setActiveTab: (tab: SuperAdminTab) => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  gatewayCount: number;
  onPremCount: number;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  activeTab,
  setActiveTab,
  searchTerm,
  setSearchTerm,
  gatewayCount,
  onPremCount,
  onRefresh,
  isRefreshing,
  children,
}) => {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const { currentUser, logout } = useAuth();
  const isPhone = usePhoneLayout();

  const userName = currentUser
    ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.email
    : 'Platform Super Admin';
  const userInitials = currentUser
    ? `${currentUser.firstName?.[0] || ''}${currentUser.lastName?.[0] || ''}`.toUpperCase() ||
      currentUser.email.slice(0, 2).toUpperCase()
    : 'SA';

  const navItems: SidebarNavItem[] = [
    {
      id: 'fleet',
      label: 'Fleet Gateways',
      icon: <Radio className="h-5 w-5" />,
      badge: `${gatewayCount}`,
      active: activeTab === 'fleet',
      onClick: () => setActiveTab('fleet'),
    },
    {
      id: 'on-prem',
      label: 'On-Premises VMs',
      icon: <Network className="h-5 w-5" />,
      badge: `${onPremCount}`,
      active: activeTab === 'on-prem',
      onClick: () => setActiveTab('on-prem'),
    },
    {
      id: 'ca-vendors',
      label: 'CA Provider Health',
      icon: <Key className="h-5 w-5" />,
      active: activeTab === 'ca-vendors',
      onClick: () => setActiveTab('ca-vendors'),
    },
    {
      id: 'health',
      label: 'Platform Health',
      icon: <Cpu className="h-5 w-5" />,
      badge: 'OK',
      active: activeTab === 'health',
      onClick: () => setActiveTab('health'),
    },
    {
      id: 'audit',
      label: 'Operational Audit',
      icon: <FileText className="h-5 w-5" />,
      active: activeTab === 'audit',
      onClick: () => setActiveTab('audit'),
    },
  ];

  const getHeaderTitle = () => {
    switch (activeTab) {
      case 'fleet': return 'Satellite Gateway Fleet Telemetry';
      case 'on-prem': return 'On-Premises Bastions & VM Endpoints';
      case 'ca-vendors': return 'Upstream Certificate Authority API Health';
      case 'health': return 'Platform PostgreSQL & Service Mesh Health';
      case 'audit': return 'Operational Technical Audit Trail';
    }
  };

  const getMobileTitle = () => {
    switch (activeTab) {
      case 'fleet': return 'Fleet Telemetry';
      case 'on-prem': return 'On-Prem VMs';
      case 'ca-vendors': return 'CA API Health';
      case 'health': return 'Platform Health';
      case 'audit': return 'Audit Trail';
    }
  };

  const getHeaderInfoIcon = () => {
    const infoMap: Record<SuperAdminTab, { title: string; content: string }> = {
      fleet: {
        title: 'Satellite Gateway Fleet',
        content: 'Active daemon beacons, latency metrics, and version distribution across client VPCs. Each gateway maintains an outbound mTLS tunnel to the control plane for zero-touch certificate deployment.',
      },
      'on-prem': {
        title: 'On-Premises Endpoints',
        content: 'On-premises and VM-hosted satellite gateways registered across tenants.',
      },
      'ca-vendors': {
        title: 'CA Provider API Health (BYO-CA)',
        content: 'Health and reachability of supported upstream Certificate Authority APIs. Tenants bring and pay for their own CA accounts directly in Tenant Portal.',
      },
      health: {
        title: 'Platform Health',
        content: 'PostgreSQL RLS connection pools, Redis cache status, and queue telemetry. Real-time monitoring of database replication lag, connection pools, and event broker uptime.',
      },
      audit: {
        title: 'Operational Audit Trail',
        content: 'Immutable platform-level administrative event logging. Tamper-proof append-only log for compliance, forensic investigation, and KMS rotation tracking.',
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
    <div className="min-h-dvh bg-[#F4F6FB] text-[#0F172A] flex p-3 font-sans selection:bg-blue-500/20 selection:text-blue-600">
      {/* 1. Shared Sidebar Navigation */}
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        brandName="Super Admin"
        brandIcon={<ShieldCheck className="h-6 w-6" />}
        items={navItems}
        user={{
          name: userName,
          role: currentUser?.role || 'SUPER_ADMIN',
          initials: userInitials,
          email: currentUser?.email,
        }}
        onLogout={logout}
      />

      {/* 2. Main Work Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 overflow-y-auto px-3 sm:px-4 py-2 transition-all duration-300 ease-in-out ${
          isPhone ? 'pb-[calc(74px+env(safe-area-inset-bottom))]' : 'pb-2'
        }`}
      >
        <TopHeader
          icon={<Server className="h-5 w-5 text-blue-600" />}
          title={getHeaderTitle()}
          mobileTitle={getMobileTitle()}
          infoIcon={getHeaderInfoIcon()}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search infrastructure endpoints..."
          profile={{
            name: userName,
            role: currentUser?.role || 'SUPER_ADMIN',
            initials: userInitials,
            email: currentUser?.email,
          }}
          onLogout={logout}
          userInitials={userInitials}
          actionButton={
            onRefresh ? (
              <button
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                aria-label="Refresh telemetry"
                className="primary-gradient-btn px-3 sm:px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isRefreshing ? 'Syncing...' : 'Refresh Telemetry'}</span>
              </button>
            ) : undefined
          }
        />

        {/* Tab View Content */}
        {children}
      </div>

      <MobileNav
        primary={navItems.map((item) => ({
          id: item.id,
          label:
            item.id === 'fleet'
              ? 'Fleet'
              : item.id === 'on-prem'
                ? 'VMs'
                : item.id === 'ca-vendors'
                  ? 'CA health'
                  : item.id === 'health'
                    ? 'Health'
                    : 'Audit',
          fullLabel: item.label,
          icon: item.icon,
          badge: item.badge,
          active: item.active,
          onClick: item.onClick,
        }))}
        accent="blue"
        user={{
          name: userName,
          role: currentUser?.role || 'SUPER_ADMIN',
          initials: userInitials,
          email: currentUser?.email,
        }}
        onLogout={logout}
      />
    </div>
  );
};
