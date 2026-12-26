import React, { useState } from 'react';
import {
  ShieldCheck,
  FileText,
  Server,
  Zap,
  Bell,
  Settings,
  Plus,
  RefreshCw,
  ShieldAlert,
  AlertCircle,
  LayoutDashboard,
  Building2,
  Boxes,
  ArrowLeft, CircleHelp, ClipboardCheck, Globe2, Network } from 'lucide-react';
import { TenantStatus } from '@clm/shared-types';
import { Sidebar, TopHeader, InfoBubble } from '@clm/ui';
import { useAuth } from '../../context/AuthContext';
import { NotificationBell } from '../../features/notifications/NotificationBell';

export type AppTab =
  | 'dashboard'
  | 'certificates'
  | 'add-certificate'
  | 'main-gateway'
  | 'gateways'
  | 'requests'
  | 'issuance'
  | 'compliance'
  | 'integrations'
  | 'audit'
  | 'alerts'
  | 'account'
  | 'settings'
  | 'help';

interface AppLayoutProps {
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  criticalCount: number;
  dbError: string | null;
  onRetryConnection: () => void;
  onSyncDb: () => void;
  isSyncing: boolean;
  onOpenAddCert: () => void;
  onOpenEnrollGateway?: () => void;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  activeTab,
  setActiveTab,
  searchTerm,
  setSearchTerm,
  criticalCount,
  dbError,
  onRetryConnection,
  onSyncDb,
  isSyncing,
  children,
}) => {
  const { currentUser, currentTenant, logout, can, hasProduct } =
    useAuth();
  const clm = hasProduct('CLM');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Ordered by what a new company does first: see certificates, get alerts, then automate.
  const allNavItems = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="h-5 w-5" />,
      active: activeTab === 'dashboard',
      onClick: () => setActiveTab('dashboard'),
    },
    {
      id: 'certificates',
      label: 'Certificates',
      icon: <FileText className="h-5 w-5" />,
      active: activeTab === 'certificates',
      onClick: () => setActiveTab('certificates'),
      hidden: !clm,
    },
    {
      id: 'alerts',
      label: 'Alerts',
      icon: <Bell className="h-5 w-5" />,
      active: activeTab === 'alerts',
      badge: criticalCount > 0 ? `${criticalCount}` : undefined,
      onClick: () => setActiveTab('alerts'),
      hidden: !clm,
    },
    {
      id: 'requests',
      label: 'Requests & Approvals',
      icon: <ClipboardCheck className="h-5 w-5" />,
      active: activeTab === 'requests',
      onClick: () => setActiveTab('requests'),
      hidden: !clm,
    },
    {
      id: 'gateways',
      label: 'Substations',
      icon: <Server className="h-5 w-5" />,
      active: activeTab === 'gateways',
      onClick: () => setActiveTab('gateways'),
      hidden: !can('viewGateways'),
    },
    {
      id: 'main-gateway',
      label: 'Main Gateway',
      icon: <Network className="h-5 w-5" />,
      active: activeTab === 'main-gateway',
      onClick: () => setActiveTab('main-gateway'),
      hidden: !can('viewGateways'),
    },
    {
      id: 'issuance',
      label: 'Issuance & ACME',
      icon: <Globe2 className="h-5 w-5" />,
      active: activeTab === 'issuance',
      onClick: () => setActiveTab('issuance'),
      hidden: !clm,
    },
    {
      id: 'integrations',
      label: 'Integrations',
      icon: <Boxes className="h-5 w-5" />,
      active: activeTab === 'integrations',
      onClick: () => setActiveTab('integrations'),
      hidden: !clm || !can('manageSettings'),
    },
    {
      id: 'compliance',
      label: 'Compliance',
      icon: <ShieldCheck className="h-5 w-5" />,
      active: activeTab === 'compliance',
      onClick: () => setActiveTab('compliance'),
      hidden: !clm || !can('viewCompliance'),
    },
    {
      id: 'audit',
      label: 'Audit Logs',
      icon: <Zap className="h-5 w-5" />,
      active: activeTab === 'audit',
      onClick: () => setActiveTab('audit'),
      hidden: !can('viewAudit'),
    },
    {
      id: 'account',
      label: 'Account',
      icon: <Building2 className="h-5 w-5" />,
      active: activeTab === 'account',
      onClick: () => setActiveTab('account'),
      hidden: !can('manageSettings'),
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="h-5 w-5" />,
      active: activeTab === 'settings',
      onClick: () => setActiveTab('settings'),
      hidden: !can('manageSettings'),
    },
    {
      id: 'help',
      label: 'Help',
      icon: <CircleHelp className="h-5 w-5" />,
      active: activeTab === 'help',
      onClick: () => setActiveTab('help'),
      hidden: !clm,
    },
  ];

  const navItems = allNavItems.filter((item) => !item.hidden);

  const getInfoIcon = (tab: AppTab) => {
    const infoMap: Record<AppTab, { title: string; content: string }> = {
      dashboard: {
        title: 'Cryptographic Posture & Security',
        content: 'Executive overview of cryptographic health, PQC readiness, and automated zero-outage SLA. All metrics are computed in real-time from the tenant PostgreSQL database.',
      },
      certificates: {
        title: 'Certificates',
        content: 'Manage, renew and monitor SSL certificates across your infrastructure. View expiry timelines, issuer details, and deployment status.',
      },
      'add-certificate': {
        title: 'Issue Certificate',
        content: 'Issue fresh production certificates with automated DCV, or via CLM Internal Private CA.',
      },
      gateways: {
        title: 'Substations',
        content: 'Agents installed inside your data centres and clouds. They check the main gateway for jobs and run them locally.',
      },
      'main-gateway': {
        title: 'Main Gateway',
        content: 'One view of your certificates by location, expiries, where they were purchased, your plan, your substations and their heartbeat, and every scheduled job.',
      },
      issuance: {
        title: 'Issuance & ACME',
        content: 'DNS validation automation, orders with public CAs and clouds (cost, purchased from / issued by), cloud locations, and ACME keys for cert-manager and certbot.',
      },
      requests: {
        title: 'Certificate Requests',
        content: 'Request certificates, approve requests for your products, and place certificates on your substations (DC, DR, ...) now, on a schedule, or with the Apply button.',
      },
      compliance: {
        title: 'Compliance Audits',
        content: 'Compliance checks run against your live inventory.',
      },
      integrations: {
        title: 'Integrations & Certificate Authorities',
        content: 'Configure CA integrations, cloud accounts, and certificate automation workflows.',
      },
      audit: {
        title: 'Activity Logs',
        content: 'Immutable audit trail of certificate lifecycle events and gateway operations.',
      },
      alerts: {
        title: 'Security Alerts',
        content: 'Automated X.509 expiration alerts, SMTP notifications, and zero-trust policies.',
      },
      account: {
        title: 'Account',
        content: 'Organization, products per substation, company SSO, users & roles, plan & billing and security.',
      },
      settings: {
        title: 'Tenant Settings',
        content: 'Organization details and cloud providers. Certificate authorities are under Integrations.',
      },
      help: {
        title: 'Help',
        content: 'What CertFlow does with each kind of certificate, and which servers it can install on.',
      },
    };

    const info = infoMap[tab];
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
      {/* 1. Collapsible Sidebar */}
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        brandName={currentTenant?.name || 'CertFlow'}
        brandIcon={
          currentTenant?.settings?.logoUrl ? (
            <img
              src={currentTenant.settings.logoUrl}
              alt={currentTenant.name}
              className="h-full w-full object-contain p-1 rounded-2xl bg-white"
            />
          ) : (
            <ShieldCheck className="h-6 w-6" />
          )
        }
        items={navItems}
        user={{
          name: currentUser
            ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || 'Admin User'
            : 'Guest User',
          role: currentUser?.role || 'Sign In',
          initials: currentUser
            ? `${currentUser.firstName?.[0] || 'U'}${currentUser.lastName?.[0] || ''}`.toUpperCase()
            : 'GU',
          email: currentUser?.email,
        }}
        onLogout={logout}
        onOpenProfile={() => setActiveTab('settings')}
      />

      {/* 2. Main Workspace */}
      <main className="flex-1 flex flex-col min-w-0 pl-5 overflow-y-auto transition-all duration-300 ease-in-out">
        <TopHeader
          icon={
            activeTab === 'dashboard' ? (
              <LayoutDashboard className="h-5 w-5 text-blue-600" />
            ) : activeTab === 'compliance' ? (
              <ShieldCheck className="h-5 w-5 text-blue-600" />
            ) : activeTab === 'integrations' ? (
              <Boxes className="h-5 w-5 text-blue-600" />
            ) : activeTab === 'gateways' ? (
              <Server className="h-5 w-5 text-blue-600" />
            ) : activeTab === 'main-gateway' ? (
              <Network className="h-5 w-5 text-blue-600" />
            ) : activeTab === 'audit' ? (
              <Zap className="h-5 w-5 text-blue-600" />
            ) : activeTab === 'alerts' ? (
              <Bell className="h-5 w-5 text-blue-600" />
            ) : activeTab === 'account' ? (
              <Building2 className="h-5 w-5 text-blue-600" />
            ) : activeTab === 'settings' ? (
              <Settings className="h-5 w-5 text-blue-600" />
            ) : activeTab === 'help' ? (
              <CircleHelp className="h-5 w-5 text-blue-600" />
            ) : (
              <FileText className="h-5 w-5 text-blue-600" />
            )
          }
          title={
            activeTab === 'dashboard'
              ? 'Cryptographic Posture & Security'
              : activeTab === 'compliance'
                ? 'Compliance Audits'
                : activeTab === 'integrations'
                  ? 'Integrations & Certificate Authorities'
                  : activeTab === 'gateways'
                    ? 'Substations'
                  : activeTab === 'main-gateway'
                    ? 'Main Gateway'
                  : activeTab === 'requests'
                    ? 'Requests & Approvals'
                  : activeTab === 'issuance'
                    ? 'Issuance & ACME'
                        : activeTab === 'audit'
                          ? 'Activity Logs'
                          : activeTab === 'alerts'
                            ? 'Security Alerts'
                            : activeTab === 'account'
                              ? 'Account'
                            : activeTab === 'settings'
                              ? 'Tenant Settings'
                            : activeTab === 'help'
                              ? 'Help'
                              : activeTab === 'add-certificate'
                                ? 'Issue Certificate'
                                : 'Certificates'
          }
          infoIcon={getInfoIcon(activeTab)}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search certificates, domains, issuers..."
          unreadNotifications={criticalCount > 0}
          notificationSlot={<NotificationBell onOpenTab={(t) => setActiveTab(t as AppTab)} />}
          userInitials={
            currentUser
              ? `${currentUser.firstName?.[0] || 'U'}${currentUser.lastName?.[0] || ''}`.toUpperCase()
              : 'GU'
          }
          actionButton={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onSyncDb}
                disabled={isSyncing}
                title="Refresh from PostgreSQL database"
                className="px-3 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-blue-600 ${isSyncing ? 'animate-spin' : ''}`}
                />
                <span className="hidden sm:inline">Sync DB</span>
              </button>

              {activeTab === 'add-certificate' ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('certificates')}
                  className="px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors shadow-sm cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4 text-slate-500" />
                  <span>Back to Certificates</span>
                </button>
              ) : activeTab !== 'certificates' ? null : (
                can('addCert') ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('requests')}
                    title="Certificates are requested, approved and installed from Requests & Approvals"
                    className="primary-gradient-btn px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Request Certificate</span>
                  </button>
                ) : null
              )}
            </div>
          }
        />

        {/* Global Database Error Banner */}
        {dbError && (
          <div className="mb-4 mr-3 p-4 bg-red-50 border-l-4 border-red-500 rounded-r-xl flex items-start justify-between shadow-sm">
            <div className="flex items-start gap-3">
              <ShieldAlert className="h-5 w-5 text-red-600 mt-0.5 shrink-0" />
              <div>
                <h4 className="text-sm font-bold text-red-800">Database Connection Error</h4>
                <p className="text-xs text-red-600 mt-0.5 font-medium">{dbError}</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Make sure PostgreSQL is running on port 5432 and the backend is active at port 4000.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onRetryConnection}
              className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg transition-colors shadow-sm shrink-0 cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        )}

        {currentTenant?.status === TenantStatus.REJECTED ? (
          <div className="bg-white rounded-[28px] soft-card p-8 mr-3 mb-6 space-y-4 text-center">
            <div className="h-12 w-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h3 className="text-base font-extrabold text-rose-700">Registration Verification Declined</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Your organization verification could not be approved at this time. Please contact compliance@clm-platform.com for assistance.
            </p>
          </div>
        ) : null}

        {/* Tab View Content */}
        {children}
      </main>
    </div>
  );
};
