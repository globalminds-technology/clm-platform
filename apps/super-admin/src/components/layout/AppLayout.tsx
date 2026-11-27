import React, { useState, useEffect } from 'react';
import {
  Server,
  Cloud,
  Network,
  FileText,
  Key,
  Cpu,
  Radio,
  ShieldCheck,
  Plus,
} from 'lucide-react';
import { Sidebar, TopHeader } from '@clm/ui';
import type { SuperAdminTab } from '../../types';

interface AppLayoutProps {
  activeTab: SuperAdminTab;
  setActiveTab: (tab: SuperAdminTab) => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  gatewayCount: number;
  cloudCount: number;
  onPremCount: number;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  activeTab,
  setActiveTab,
  searchTerm,
  setSearchTerm,
  gatewayCount,
  cloudCount,
  onPremCount,
  children,
}) => {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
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
      id: 'cloud-endpoints',
      label: 'Cloud Endpoints',
      icon: <Cloud className="h-5 w-5" />,
      badge: `${cloudCount}`,
      active: activeTab === 'cloud-endpoints',
      onClick: () => setActiveTab('cloud-endpoints'),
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
      label: 'CA Purchasing Pools',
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
      case 'cloud-endpoints': return 'Multi-Cloud Cross-Account Endpoints';
      case 'on-prem': return 'On-Premises Bastions & VM Endpoints';
      case 'ca-vendors': return 'Commercial Certificate Authority Purchasing';
      case 'health': return 'Platform PostgreSQL & Service Mesh Health';
      case 'audit': return 'Operational Technical Audit Trail';
    }
  };

  const getHeaderSubtitle = () => {
    switch (activeTab) {
      case 'fleet': return 'Active daemon beacons, latency metrics, and version distribution across client VPCs';
      case 'cloud-endpoints': return 'IAM cross-account roles and direct API endpoints for AWS, GCP, and Azure';
      case 'on-prem': return 'Dedicated datacenter bastions and virtual satellite runtimes';
      case 'ca-vendors': return 'Master purchasing accounts and automated top-up pools for commercial CAs';
      case 'health': return 'PostgreSQL RLS connection pools, Redis cache status, and queue telemetry';
      case 'audit': return 'Immutable platform-level administrative event logging';
    }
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
        user={currentUser}
      />

      {/* 2. Main Work Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto px-4 py-2">
        <TopHeader
          icon={<Server className="h-5 w-5 text-blue-600" />}
          title={getHeaderTitle()}
          subtitle={getHeaderSubtitle()}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search infrastructure endpoints..."
          userInitials={currentUser.initials}
          actionButton={
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                Port :3002
              </span>
              <button
                type="button"
                className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Cloud Endpoint</span>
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
