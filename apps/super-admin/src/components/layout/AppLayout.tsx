import React, { useState, useEffect } from 'react';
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
import { Sidebar, TopHeader, InfoBubble } from '@clm/ui';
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
<<<<<<< HEAD
  const [currentUser, setCurrentUser] = useState<{
    name: string;
    role: string;
    initials: string;
  }>({
    name: 'Platform Super Admin',
    role: 'SUPER_ADMIN',
    initials: 'SA',
  });

  useEffect(() => {
    try {
      const storedUser = localStorage.getItem('clm_user');
      if (storedUser) {
        const parsed = JSON.parse(storedUser);
        const fullName = `${parsed.firstName || ''} ${parsed.lastName || ''}`.trim() || parsed.email || 'Super Admin';
        const initials = ((parsed.firstName?.[0] || '') + (parsed.lastName?.[0] || parsed.email?.[0] || 'S')).toUpperCase();
        setCurrentUser({
          name: fullName,
          role: parsed.role || 'SUPER_ADMIN',
          initials,
        });
      }
    } catch {
      // Keep fallback
    }
  }, []);
=======
  const { currentUser, logout } = useAuth();

  const userName = currentUser
    ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.email
    : 'Platform Super Admin';
  const userInitials = currentUser
    ? `${currentUser.firstName?.[0] || ''}${currentUser.lastName?.[0] || ''}`.toUpperCase() ||
      currentUser.email.slice(0, 2).toUpperCase()
    : 'SA';
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b

  const navItems = [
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
      case 'ca-vendors': return 'Certificate Provider Health';
      case 'health': return 'Platform PostgreSQL & Service Mesh Health';
      case 'audit': return 'Operational Technical Audit Trail';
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
        content: 'Built from tenants\' connected provider accounts and their orders in the last 24 hours.',
      },
      health: {
        title: 'Platform Health',
        content: 'Live PostgreSQL connection pool, query latency, RLS status and fleet counts.',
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
    <div className="min-h-screen bg-[#F4F6FB] text-[#0F172A] flex p-3 font-sans selection:bg-blue-500/20 selection:text-blue-600">
      {/* 1. Shared Sidebar Navigation */}
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        brandName="Super Admin"
        brandIcon={<ShieldCheck className="h-6 w-6" />}
        items={navItems}
<<<<<<< HEAD
        user={currentUser}
=======
        user={{
          name: userName,
          role: currentUser?.role || 'SUPER_ADMIN',
          initials: userInitials,
          email: currentUser?.email,
        }}
        onLogout={logout}
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
      />

      {/* 2. Main Work Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto px-4 py-2 transition-all duration-300 ease-in-out">
        <TopHeader
          icon={<Server className="h-5 w-5 text-blue-600" />}
          title={getHeaderTitle()}
          infoIcon={getHeaderInfoIcon()}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search infrastructure endpoints..."
<<<<<<< HEAD
          userInitials={currentUser.initials}
=======
          userInitials={userInitials}
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
          actionButton={
            onRefresh ? (
              <button
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>{isRefreshing ? 'Syncing...' : 'Refresh Telemetry'}</span>
              </button>
            ) : undefined
          }
        />

        {/* Tab View Content */}
        {children}
      </div>
    </div>
  );
};
