import React, { useState } from 'react';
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
import { Sidebar, TopHeader, InfoBubble } from '@clm/ui';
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

  const getHeaderInfoIcon = () => {
    const infoMap: Record<SuperAdminTab, { title: string; content: string }> = {
      fleet: {
        title: 'Satellite Gateway Fleet',
        content: 'Active daemon beacons, latency metrics, and version distribution across client VPCs. Each gateway maintains an outbound mTLS tunnel to the control plane for zero-touch certificate deployment.',
      },
      'cloud-endpoints': {
        title: 'Multi-Cloud Endpoints',
        content: 'IAM cross-account roles and direct API endpoints for AWS, GCP, and Azure. Enables zero-touch certificate deployment to cloud load balancers, CDNs, and managed services.',
      },
      'on-prem': {
        title: 'On-Premises Endpoints',
        content: 'Dedicated datacenter bastions and virtual satellite runtimes. Secure IP/SSH subnet peering for legacy financial and hospital server clusters without public internet exposure.',
      },
      'ca-vendors': {
        title: 'CA Purchasing Pools',
        content: 'Master purchasing accounts and automated top-up pools for commercial CAs (DigiCert, Sectigo, Let\'s Encrypt). Shared balance pools enable enterprise auto-issuance across all tenants.',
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
    <div className="min-h-screen bg-[#F4F6FB] text-[#0F172A] flex p-3 font-sans selection:bg-blue-500/20 selection:text-blue-600">
      {/* 1. Shared Sidebar Navigation */}
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        brandName="Super Admin"
        brandIcon={<ShieldCheck className="h-6 w-6" />}
        items={navItems}
        user={{
          name: 'Platform Super Admin',
          role: 'SUPER_ADMIN',
          initials: 'SA',
        }}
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
          userInitials="SA"
          actionButton={
            <button
              type="button"
              className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Add Cloud Endpoint</span>
            </button>
          }
        />

        {/* Tab View Content */}
        {children}
      </div>
    </div>
  );
};
