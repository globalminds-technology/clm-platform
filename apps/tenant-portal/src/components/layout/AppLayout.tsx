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
  Boxes,
  ArrowLeft,
} from 'lucide-react';
import { TenantStatus } from '@clm/shared-types';
import {
  Sidebar,
  TopHeader,
  InfoBubble,
  MobileNav,
  usePhoneLayout,
  type SidebarNavItem,
} from '@clm/ui';
import { useAuth } from '../../context/AuthContext';

export type AppTab =
  | 'dashboard'
  | 'certificates'
  | 'add-certificate'
  | 'gateways'
  | 'compliance'
  | 'integrations'
  | 'audit'
  | 'alerts'
  | 'settings';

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
  onOpenAddCert,
  children,
}) => {
  const { currentUser, currentTenant, logout, can } =
    useAuth();
  const isPhone = usePhoneLayout();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  const allNavItems: SidebarNavItem[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="h-5 w-5" />,
      active: activeTab === 'dashboard',
      onClick: () => setActiveTab('dashboard'),
    },
    {
      id: 'gateways',
      label: 'Gateways',
      icon: <Server className="h-5 w-5" />,
      active: activeTab === 'gateways',
      onClick: () => setActiveTab('gateways'),
      hidden: !can('viewGateways'),
    },
    {
      id: 'integrations',
      label: 'Integrations',
      icon: <Boxes className="h-5 w-5" />,
      active: activeTab === 'integrations',
      onClick: () => setActiveTab('integrations'),
      hidden: !can('manageSettings'),
    },
    {
      id: 'compliance',
      label: 'Compliance & Policy',
      icon: <ShieldCheck className="h-5 w-5" />,
      active: activeTab === 'compliance',
      onClick: () => setActiveTab('compliance'),
      hidden: !can('viewCompliance'),
    },
    {
      id: 'certificates',
      label: 'Certificates',
      icon: <FileText className="h-5 w-5" />,
      active: activeTab === 'certificates',
      onClick: () => setActiveTab('certificates'),
    },
    {
      id: 'alerts',
      label: 'Alerts',
      icon: <Bell className="h-5 w-5" />,
      active: activeTab === 'alerts',
      badge: criticalCount > 0 ? `${criticalCount}` : undefined,
      onClick: () => setActiveTab('alerts'),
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
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="h-5 w-5" />,
      active: activeTab === 'settings',
      onClick: () => setActiveTab('settings'),
      hidden: !can('manageSettings'),
    },
  ];

  const navItems = allNavItems.filter((item) => !item.hidden);

  // Phone tab bar: the four pages people open daily, plus a "More" sheet.
  const PRIMARY_TABS = ['dashboard', 'certificates', 'gateways', 'alerts'];
  const TAB_LABELS: Record<string, string> = {
    dashboard: 'Home',
    certificates: 'Certs',
    gateways: 'Gateways',
    alerts: 'Alerts',
    integrations: 'Integrations',
    compliance: 'Compliance',
    audit: 'Audit logs',
    settings: 'Settings',
  };
  const toMobileItem = (item: SidebarNavItem) => ({
    id: item.id,
    label: TAB_LABELS[item.id] ?? item.label,
    fullLabel: item.label,
    icon: item.icon,
    badge: item.badge,
    active: item.active,
    onClick: item.onClick,
  });
  const primaryNav = PRIMARY_TABS.map((id) => navItems.find((item) => item.id === id)).filter(
    (item): item is SidebarNavItem => Boolean(item),
  );
  const overflowNav = navItems.filter((item) => !PRIMARY_TABS.includes(item.id));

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
        title: 'Local Gateways',
        content: 'Zero-trust agent daemons installed inside your VPC or on-prem networks.',
      },
      compliance: {
        title: 'Policy Governance & Compliance Audits',
        content: 'Cryptographic guardrails, 4-Eyes dual-approval queue, and continuous PCI-DSS / NIST audit reports.',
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
      settings: {
        title: 'Tenant Settings',
        content: 'Configure team access, RBAC permissions, and organization security.',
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
    <div className="min-h-dvh bg-[#F4F6FB] text-[#0F172A] flex p-3 font-sans selection:bg-blue-500/20 selection:text-blue-600">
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
      <main
        className={`flex-1 flex flex-col min-w-0 overflow-y-auto transition-all duration-300 ease-in-out ${
          isPhone ? 'pl-0 pb-[calc(74px+env(safe-area-inset-bottom))]' : 'pl-5 pb-0'
        }`}
      >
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
            ) : activeTab === 'audit' ? (
              <Zap className="h-5 w-5 text-blue-600" />
            ) : activeTab === 'alerts' ? (
              <Bell className="h-5 w-5 text-blue-600" />
            ) : activeTab === 'settings' ? (
              <Settings className="h-5 w-5 text-blue-600" />
            ) : (
              <FileText className="h-5 w-5 text-blue-600" />
            )
          }
          title={
            activeTab === 'dashboard'
              ? 'Cryptographic Posture & Security'
              : activeTab === 'compliance'
                ? 'Policy Governance & Compliance Audits'
                : activeTab === 'integrations'
                  ? 'Integrations & Certificate Authorities'
                  : activeTab === 'gateways'
                    ? 'Local Gateways'
                        : activeTab === 'audit'
                          ? 'Activity Logs'
                          : activeTab === 'alerts'
                            ? 'Security Alerts'
                            : activeTab === 'settings'
                              ? 'Tenant Settings'
                              : activeTab === 'add-certificate'
                                ? 'Issue Certificate'
                                : 'Certificates'
          }
          infoIcon={getInfoIcon(activeTab)}
          mobileTitle={
            activeTab === 'dashboard'
              ? 'Security Posture'
              : activeTab === 'compliance'
                ? 'Compliance'
                : activeTab === 'integrations'
                  ? 'Integrations'
                  : activeTab === 'gateways'
                    ? 'Gateways'
                    : activeTab === 'audit'
                      ? 'Activity Logs'
                      : activeTab === 'alerts'
                        ? 'Security Alerts'
                        : activeTab === 'settings'
                          ? 'Settings'
                          : activeTab === 'add-certificate'
                            ? 'Issue Certificate'
                            : 'Certificates'
          }
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search certificates, domains, issuers..."
          unreadNotifications={criticalCount > 0}
          profile={
            currentUser
              ? {
                  name:
                    `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() ||
                    currentUser.email,
                  role: currentUser.role || 'TENANT_ADMIN',
                  initials: `${currentUser.firstName?.[0] || 'U'}${currentUser.lastName?.[0] || ''}`.toUpperCase(),
                  email: currentUser.email,
                }
              : undefined
          }
          onOpenProfile={() => setActiveTab('settings')}
          onLogout={logout}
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
                  aria-label="Back to certificates"
                  className="px-3 sm:px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors shadow-sm cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4 text-slate-500" />
                  <span className="hidden sm:inline">Back to Certificates</span>
                </button>
              ) : activeTab !== 'certificates' ? null : (
                can('addCert') ? (
                  <button
                    type="button"
                    onClick={onOpenAddCert}
                    aria-label="Issue certificate"
                    className="primary-gradient-btn px-3 sm:px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span className="hidden sm:inline">Issue Certificate</span>
                  </button>
                ) : null
              )}
            </div>
          }
        />

        {/* Global Database Error Banner */}
        {dbError && (
          <div className="mb-4 mr-0 p-4 bg-red-50 sm:mr-3 border-l-4 border-red-500 rounded-r-xl flex items-start justify-between shadow-sm">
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
          <div className="bg-white rounded-[28px] soft-card p-8 mr-0 sm:mr-3 mb-6 space-y-4 text-center">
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

      {/* Phone / tablet bottom navigation */}
      <MobileNav
        primary={primaryNav.map(toMobileItem)}
        overflow={overflowNav.map(toMobileItem)}
        accent="blue"
        user={
          currentUser
            ? {
                name:
                  `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() ||
                  currentUser.email,
                role: currentUser.role || 'TENANT_ADMIN',
                initials: `${currentUser.firstName?.[0] || 'U'}${currentUser.lastName?.[0] || ''}`.toUpperCase(),
                email: currentUser.email,
              }
            : undefined
        }
        onLogout={logout}
      />
    </div>
  );
};
