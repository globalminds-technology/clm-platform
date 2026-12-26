import { useState, useEffect, useCallback, useRef } from 'react';
import { Toaster, toast } from '@clm/ui';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppLayout, type AppTab } from './components/layout/AppLayout';
import { PublicHome, PublicAuth, SsoCallback, isSsoCallback, MarketplaceOnboarding, isMarketplaceOnboarding } from './features/public';
import { MainGatewayView } from './features/main-gateway';
import { DashboardView } from './features/dashboard';
import { CertificatesView, AddCertificatePage, useCertificates } from './features/certificates';
import { GatewaysView, useGateways } from './features/gateways';
import { ComplianceView } from './features/compliance';
import { RequestsView } from './features/requests';
import { IssuanceView } from './features/issuance';
import { IntegrationsCatalogView } from './features/integrations';
import { SettingsView, useSettings } from './features/settings';
import { AuditLogTable } from './features/audit';
import { AlertsView } from './features/alerts';
import { AccountView } from './features/account';
import { HelpView } from './features/help';
import { useOnboarding, WelcomeWizard, GettingStarted, RoleWelcome, peekJustSignedUp, takeJustSignedUp, type GettingStartedTarget } from './features/onboarding';
import { api } from './config/api';
import { type AuditLog } from '@clm/shared-types';

function AuthenticatedApp() {
  const { currentUser, currentTenant, setCurrentTenant, can, hasProduct } = useAuth();
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [activityLogs, setActivityLogs] = useState<AuditLog[]>([]);
  // First-run guide. `deepLink` opens a page on a given section (e.g. Account > Users);
  // its counter remounts the page so the same link works twice.
  const onboarding = useOnboarding();
  // Right after sign-up the setup page is the first thing shown, not the dashboard.
  const [showWizard, setShowWizard] = useState(() => peekJustSignedUp() && onboarding.isSetupOwner);
  const [initialSyncDone, setInitialSyncDone] = useState(false);
  const wizardAutoOpened = useRef(false);
  // Read once at start: did this tab just finish signing up a new company?
  const [justSignedUp] = useState(peekJustSignedUp);
  const [deepLink, setDeepLink] = useState<{ requests?: 'PRODUCTS' | 'INBOX' | 'NEW'; account?: 'users'; n: number }>({ n: 0 });

  // Guard against forbidden tabs when role switches or page loads
  useEffect(() => {
    const isForbidden =
      (activeTab === 'settings' && !can('manageSettings')) ||
      (activeTab === 'account' && !can('manageSettings')) ||
      (activeTab === 'integrations' && !can('manageSettings')) ||
      (activeTab === 'audit' && !can('viewAudit')) ||
      (activeTab === 'compliance' && !can('viewCompliance')) ||
    (activeTab === 'gateways' && !can('viewGateways')) ||
    (activeTab === 'main-gateway' && !can('viewGateways')) ||
      // CLM screens disappear when the tenant does not have CLM enabled
      (!hasProduct('CLM') && ['requests', 'issuance', 'integrations', 'compliance', 'certificates', 'alerts', 'help'].includes(activeTab));

    if (isForbidden) {
      setActiveTab('dashboard');
    }
  }, [activeTab, can, hasProduct]);

  // Certificates Feature Hook
  const certsHook = useCertificates();

  // Gateways Feature Hook
  const gatewaysHook = useGateways();

  // Settings Feature Hook (Cloud Accounts, CAs, Members)
  const settingsHook = useSettings();

  // Synchronize all tenant data from PostgreSQL
  const syncAllData = useCallback(async () => {
    await Promise.all([
      certsHook.fetchCertificates(),
      gatewaysHook.fetchGateways(),
      settingsHook.fetchAllSettings(can('manageTeam')),
      can('viewAudit') ? api.audit.list().then(setActivityLogs).catch(() => []) : Promise.resolve(),
    ]);
  }, [certsHook.fetchCertificates, gatewaysHook.fetchGateways, settingsHook.fetchAllSettings, can]);

  useEffect(() => {
    if (currentUser) {
      syncAllData().finally(() => setInitialSyncDone(true));
    }
  }, [currentUser]);

  // The setup wizard opens by itself only right after sign-up. Later sign-ins go straight
  // to the dashboard; the Getting started list can still open it.
  useEffect(() => {
    if (!justSignedUp || wizardAutoOpened.current || !onboarding.loaded) return;
    wizardAutoOpened.current = true;
    takeJustSignedUp(); // used up: a reload or later sign-in will not open it again
    setShowWizard(onboarding.isSetupOwner && !onboarding.wizardDone);
  }, [justSignedUp, onboarding.loaded, onboarding.isSetupOwner, onboarding.wizardDone]);

  // Back on the dashboard: re-read what the checklist ticks off from (products, alert email).
  useEffect(() => {
    if (activeTab === 'dashboard' && initialSyncDone) onboarding.refresh();
  }, [activeTab, initialSyncDone, onboarding.refresh]);

  const openFromGuide = (target: GettingStartedTarget | 'requests' | 'certificates' | 'audit') => {
    switch (target) {
      case 'wizard':
        setShowWizard(true);
        break;
      case 'alerts':
        setActiveTab('alerts');
        break;
      case 'substation':
        setActiveTab('gateways');
        gatewaysHook.handleOpenEnrollModal();
        break;
      case 'invite':
        setDeepLink((d) => ({ account: 'users', n: d.n + 1 }));
        setActiveTab('account');
        break;
      case 'product':
        setDeepLink((d) => ({ requests: 'PRODUCTS', n: d.n + 1 }));
        setActiveTab('requests');
        break;
      case 'requests':
        setDeepLink((d) => ({ requests: 'INBOX', n: d.n + 1 }));
        setActiveTab('requests');
        break;
      default:
        setActiveTab(target);
    }
  };

  useEffect(() => {
    if (!currentUser) return;
    if (activeTab === 'certificates' || activeTab === 'alerts' || activeTab === 'compliance') {
      certsHook.fetchCertificates();
    }
  }, [activeTab, currentUser, certsHook.fetchCertificates]);

  const handleManualSync = async () => {
    try {
      const stats = await api.scheduler?.evaluateNow();
      await syncAllData();
      if (stats && stats.autoRenewedCerts > 0) {
        toast.success(
          'Autonomous Renewal Executed',
          `Engine evaluated infrastructure: ${stats.autoRenewedCerts} expiring certificate(s) auto-renewed in database.`
        );
      } else {
        toast.info(
          'Database Synchronized',
          'Fetched latest certificates and gateway telemetry from PostgreSQL.'
        );
      }
    } catch {
      await syncAllData();
    }
  };

  const criticalCount = certsHook.certs.filter(
    (c) => (c.daysRemaining ?? Infinity) <= 7 || c.status === 'EXPIRED'
  ).length;

  return (
    <AppLayout
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      searchTerm={certsHook.searchTerm}
      setSearchTerm={certsHook.setSearchTerm}
      criticalCount={criticalCount}
      dbError={certsHook.dbError}
      onRetryConnection={syncAllData}
      onSyncDb={handleManualSync}
      isSyncing={certsHook.isLoading}
      onOpenAddCert={() => setActiveTab('add-certificate')}
      onOpenEnrollGateway={gatewaysHook.handleOpenEnrollModal}
    >
      {showWizard && (
        <WelcomeWizard
          onboarding={onboarding}
          certs={certsHook.certs}
          onCertificateAdded={(cert) => certsHook.setCerts((prev) => [cert, ...prev.filter((c) => c.id !== cert.id)])}
          onClose={() => {
            setShowWizard(false);
            setActiveTab('dashboard');
          }}
          onAddSubstation={() => {
            setShowWizard(false);
            openFromGuide('substation');
          }}
        />
      )}

      {activeTab === 'dashboard' && (
        <div className="space-y-5 mb-6 pr-2 sm:pr-3 empty:hidden">
          <RoleWelcome onOpen={openFromGuide} />
          <GettingStarted
            onboarding={onboarding}
            certs={certsHook.certs}
            gateways={gatewaysHook.gateways}
            members={settingsHook.members}
            onGo={openFromGuide}
          />
        </div>
      )}

      {activeTab === 'dashboard' && (
        <DashboardView
          certs={certsHook.certs}
          gateways={gatewaysHook.gateways}
          currentTenant={currentTenant}
          onOpenAddCert={() => setActiveTab('add-certificate')}
          onNavigateToCerts={(filter) => {
            if (filter) certsHook.setStatusFilter(filter);
            setActiveTab('certificates');
          }}
          onNavigateToGateways={() => setActiveTab('gateways')}
        />
      )}

      {activeTab === 'add-certificate' && (
        <AddCertificatePage
          onBack={() => setActiveTab('certificates')}
          onCreated={(newCert) => {
            certsHook.setCerts((prev) => [newCert, ...prev]);
            certsHook.setSelectedCertId(newCert.id);
            setActiveTab('certificates');
          }}
          gateways={gatewaysHook.gateways}
          cloudAccounts={settingsHook.cloudAccounts}
          caIntegrations={settingsHook.caIntegrations}
          currentTenant={currentTenant}
          onNavigateToIntegrations={() => setActiveTab('integrations')}
        />
      )}

      {activeTab === 'certificates' && (
        <CertificatesView
          certs={certsHook.certs}
          setCerts={certsHook.setCerts}
          selectedCertId={certsHook.selectedCertId}
          setSelectedCertId={certsHook.setSelectedCertId}
          selectedCert={certsHook.selectedCert}
          gateways={gatewaysHook.gateways}
          cloudAccounts={settingsHook.cloudAccounts}
          caIntegrations={settingsHook.caIntegrations}
          isReprobingCertId={certsHook.isReprobingCertId}
          searchTerm={certsHook.searchTerm}
          setSearchTerm={certsHook.setSearchTerm}
          statusFilter={certsHook.statusFilter}
          setStatusFilter={certsHook.setStatusFilter}
          coverageFilters={certsHook.coverageFilters}
          setCoverageFilters={certsHook.setCoverageFilters}
          expiryHistogram={certsHook.expiryHistogram}
          onReprobe={certsHook.handleReprobe}
          onDelete={certsHook.handleDelete}
          onDownloadPem={certsHook.handleDownloadPem}
          exportAsJson={certsHook.exportAsJson}
          exportAsCsv={certsHook.exportAsCsv}
          isAddModalOpen={isAddModalOpen}
          setIsAddModalOpen={setIsAddModalOpen}
          currentTenant={currentTenant}
          onNavigateToIntegrations={() => setActiveTab('integrations')}
          onStartSetup={onboarding.isSetupOwner ? () => setShowWizard(true) : undefined}
        />
      )}

      {activeTab === 'main-gateway' && (
        <MainGatewayView onOpenSubstations={() => setActiveTab('gateways')} onOpenCertificates={() => setActiveTab('certificates')} />
      )}

      {activeTab === 'gateways' && (
        <GatewaysView
          gateways={gatewaysHook.gateways}
          showEnrollModal={gatewaysHook.showEnrollModal}
          setShowEnrollModal={(open) => {
            gatewaysHook.setShowEnrollModal(open);
            if (!open) {
              gatewaysHook.fetchGateways();
            }
          }}
          onOpenEnroll={gatewaysHook.handleOpenEnrollModal}
          currentTenant={currentTenant}
          onDeleteGateway={gatewaysHook.handleDeleteGateway}
          onDeleteOfflineGateways={gatewaysHook.handleDeleteOfflineGateways}
          isDeleting={gatewaysHook.isDeleting}
          selectedGatewayForCerts={gatewaysHook.selectedGatewayForCerts}
          setSelectedGatewayForCerts={gatewaysHook.setSelectedGatewayForCerts}
          gatewayCerts={gatewaysHook.gatewayCerts}
          isLoadingCerts={gatewaysHook.isLoadingCerts}
          loadGatewayCerts={gatewaysHook.loadGatewayCerts}
          onNavigateToCertificates={() => setActiveTab('certificates')}
          onRefreshGateways={async () => {
            await Promise.all([gatewaysHook.fetchGateways(), certsHook.fetchCertificates()]);
          }}
        />
      )}

      {activeTab === 'requests' && <RequestsView key={`requests-${deepLink.n}`} initialSub={deepLink.requests} />}

      {activeTab === 'issuance' && <IssuanceView />}

      {activeTab === 'compliance' && <ComplianceView certs={certsHook.certs} />}

      {activeTab === 'integrations' && (
        <IntegrationsCatalogView
          caIntegrations={settingsHook.caIntegrations}
          cloudAccounts={settingsHook.cloudAccounts}
          onIntegrationsUpdated={settingsHook.fetchCaIntegrations}
        />
      )}

      {activeTab === 'audit' && <AuditLogTable logs={activityLogs} />}

      {activeTab === 'alerts' && (
        <AlertsView
          certs={certsHook.certs}
          onRenewCert={(c) => {
            certsHook.setSelectedCertId(c.id);
            setActiveTab('certificates');
          }}
          onCertUpdated={(updated) => {
            certsHook.setCerts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
          }}
        />
      )}

      {activeTab === 'account' && <AccountView key={`account-${deepLink.n}`} initialSection={deepLink.account} />}

      {activeTab === 'help' && <HelpView />}

      {activeTab === 'settings' && (
        <SettingsView
          currentTenant={currentTenant}
          onTenantUpdated={setCurrentTenant}
          settingsSubTab={settingsHook.settingsSubTab}
          setSettingsSubTab={settingsHook.setSettingsSubTab}
          cloudAccounts={settingsHook.cloudAccounts}
          onCloudAccountsUpdated={settingsHook.fetchCloudAccounts}
        />
      )}
    </AppLayout>
  );
}

function MainContent() {
  const { currentUser, currentTenant, setCurrentUser, setCurrentTenant } = useAuth();
  const [publicView, setPublicView] = useState<'home' | 'auth'>('home');
  const [initialAuthMode, setInitialAuthMode] = useState<'signin' | 'signup'>('signin');

  if (isMarketplaceOnboarding()) {
    return (
      <MarketplaceOnboarding
        onDone={(user, tenant) => {
          setCurrentUser(user);
          setCurrentTenant(tenant);
          window.location.reload();
        }}
      />
    );
  }

  if (isSsoCallback()) {
    return (
      <SsoCallback
        onDone={(user, tenant) => {
          setCurrentUser(user);
          setCurrentTenant(tenant);
          window.location.reload();
        }}
      />
    );
  }

  if (!currentUser || !currentTenant) {
    if (publicView === 'auth') {
      return (
        <PublicAuth
          initialMode={initialAuthMode}
          onBackToHome={() => setPublicView('home')}
          onAuthenticated={(user, tenant) => {
            setCurrentUser(user);
            setCurrentTenant(tenant);
          }}
        />
      );
    }

    return (
      <PublicHome
        onNavigateToAuth={(mode = 'signin') => {
          setInitialAuthMode(mode);
          setPublicView('auth');
        }}
        onLoadDemoSandbox={async () => {
          setInitialAuthMode('signin');
          setPublicView('auth');
        }}
      />
    );
  }

  return <AuthenticatedApp />;
}

export function App() {
  return (
    <AuthProvider>
      <Toaster position="bottom-right" />
      <MainContent />
    </AuthProvider>
  );
}

export default App;
