import { useState, useMemo } from 'react';
import { Toaster } from '@clm/ui';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginScreen } from './components/auth/LoginScreen';
import { AppLayout, OWNER_TAB_PERMISSION } from './components/layout/AppLayout';
import { AddOrgModal } from './components/shared/AddOrgModal';
import { TenantsView } from './features/tenants';
import { SubscriptionsView } from './features/subscriptions';
import { BillingView } from './features/billing';
import { MarketplacePanel } from './features/billing/components/MarketplacePanel';
import { SecurityPanel } from './features/security/SecurityPanel';
import { ReleasesView } from './features/releases';
import { ComplianceView } from './features/compliance';
import { MainGatewayView } from './features/main-gateway';
import { useSaasController } from './hooks/useSaasController';
import type { TabType } from './types';

function AuthenticatedSaasController() {
  const { can } = useAuth();
  // Owner roles see only their tabs; start on the first one they may open.
  const [activeTab, setActiveTab] = useState<TabType>(
    () => (Object.keys(OWNER_TAB_PERMISSION) as TabType[]).find((t) => can(OWNER_TAB_PERMISSION[t])) || 'tenants',
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [showAddOrgModal, setShowAddOrgModal] = useState(false);

  const {
    organizations,
    releases,
    plans,
    billingOverview,
    regulatoryLogs,
    publishRelease,
    updateTenantStatus,
    updateTenantTier,
    createOrganization,
    updatePlan,
    createPlan,
    generateInvoices,
  } = useSaasController();

  const q = searchTerm.trim().toLowerCase();

  const filteredOrgs = useMemo(() => {
    if (!q) return organizations;
    return organizations.filter(
      (o) =>
        o.name.toLowerCase().includes(q) ||
        o.slug.toLowerCase().includes(q) ||
        o.tier.toLowerCase().includes(q),
    );
  }, [organizations, q]);

  const filteredReleases = useMemo(() => {
    if (!q) return releases;
    return releases.filter(
      (r) => r.version.toLowerCase().includes(q) || r.summary.toLowerCase().includes(q),
    );
  }, [releases, q]);

  return (
    <div>
      <AppLayout
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        onOpenAddOrg={() => setShowAddOrgModal(true)}
      >
        {activeTab === 'tenants' && (
          <TenantsView
            organizations={filteredOrgs}
            onUpdateTier={updateTenantTier}
            onUpdateStatus={updateTenantStatus}
            onOpenMainGateways={() => setActiveTab('gateway')}
          />
        )}
        {activeTab === 'gateway' && <MainGatewayView />}
        {activeTab === 'subscriptions' && (
          <SubscriptionsView plans={plans} onUpdatePlan={updatePlan} onCreatePlan={createPlan} />
        )}
        {activeTab === 'billing' && (
          <>
          <BillingView
            billingOverview={billingOverview}
            onGenerateInvoices={generateInvoices}
          />
            <MarketplacePanel />
          </>
        )}
        {activeTab === 'releases' && (
          <ReleasesView releases={filteredReleases} onPublishRelease={publishRelease} />
        )}
        {activeTab === 'compliance' && (
          <>
            <SecurityPanel mode="owner" />
            <div className="mt-6">
              <ComplianceView
                organizations={organizations}
                regulatoryLogs={regulatoryLogs}
              />
            </div>
          </>
        )}

<<<<<<< HEAD
      {/* Feature Views */}
      {activeTab === 'tenants' && <TenantsView organizations={organizations} />}
      {activeTab === 'verifications' && (
        <VerificationsView organizations={organizations} onApproveTenant={approveTenant} />
      )}
      {activeTab === 'subscriptions' && <SubscriptionsView />}
      {activeTab === 'billing' && <BillingView organizations={organizations} />}
      {activeTab === 'releases' && (
        <ReleasesView releases={releases} onPublishRelease={publishRelease} />
      )}
      {activeTab === 'compliance' && (
        <ComplianceView organizations={organizations} selectedProduct={selectedProduct} />
      )}

      {/* Add Organization Modal */}
      <AddOrgModal
        isOpen={showAddOrgModal}
        onClose={() => setShowAddOrgModal(false)}
        onCreateOrg={createOrganization}
      />
    </AppLayout>
=======
        <AddOrgModal
          isOpen={showAddOrgModal}
          plans={plans}
          onClose={() => setShowAddOrgModal(false)}
          onCreateOrg={createOrganization}
        />
      </AppLayout>
    </div>
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
  );
}

function SaasControllerGate() {
  const { currentUser, isAuthLoaded } = useAuth();
  if (!isAuthLoaded) {
    return (
      <div className="min-h-screen bg-[#F4F6FB] flex items-center justify-center text-sm font-semibold text-slate-500">
        Verifying SaaS Controller session...
      </div>
    );
  }
  // Platform staff only: tenants (including Tenant Admins) use the Tenant Portal.
  return currentUser ? <AuthenticatedSaasController /> : <LoginScreen />;
}

export function App() {
  return (
    <AuthProvider>
      <Toaster position="bottom-right" />
      <SaasControllerGate />
    </AuthProvider>
  );
}

export default App;
