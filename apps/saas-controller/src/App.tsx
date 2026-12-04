import { useState, useMemo } from 'react';
import { Toaster } from '@clm/ui';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginScreen } from './components/auth/LoginScreen';
import { AppLayout } from './components/layout/AppLayout';
import { ProductSwitcher, AddOrgModal } from './components/shared/ProductSwitcher';
import { TenantsView } from './features/tenants';
import { VerificationsView } from './features/verifications';
import { SubscriptionsView } from './features/subscriptions';
import { BillingView } from './features/billing';
import { ReleasesView } from './features/releases';
import { ComplianceView } from './features/compliance';
import { useSaasController } from './hooks/useSaasController';
import type { TabType, ProductType } from './types';

function AuthenticatedSaasController() {
  const [activeTab, setActiveTab] = useState<TabType>('tenants');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<ProductType>('clm');
  const [showAddOrgModal, setShowAddOrgModal] = useState(false);

  const {
    organizations,
    releases,
    plans,
    billingOverview,
    regulatoryLogs,
    publishRelease,
    approveTenant,
    updateTenantStatus,
    updateTenantTier,
    createOrganization,
    updatePlan,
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

  const pendingCount = organizations.filter((o) => o.status === 'PENDING_APPROVAL').length;

  return (
    <div>
      <AppLayout
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        pendingCount={pendingCount}
        onOpenAddOrg={() => setShowAddOrgModal(true)}
      >
        <ProductSwitcher
          selectedProduct={selectedProduct}
          setSelectedProduct={setSelectedProduct}
        />

        {activeTab === 'tenants' && (
          <TenantsView
            organizations={filteredOrgs}
            onUpdateTier={updateTenantTier}
            onUpdateStatus={updateTenantStatus}
          />
        )}
        {activeTab === 'verifications' && (
          <VerificationsView organizations={filteredOrgs} onApproveTenant={approveTenant} />
        )}
        {activeTab === 'subscriptions' && (
          <SubscriptionsView plans={plans} onUpdatePlan={updatePlan} />
        )}
        {activeTab === 'billing' && (
          <BillingView
            billingOverview={billingOverview}
            onGenerateInvoices={generateInvoices}
          />
        )}
        {activeTab === 'releases' && (
          <ReleasesView releases={filteredReleases} onPublishRelease={publishRelease} />
        )}
        {activeTab === 'compliance' && (
          <ComplianceView
            organizations={organizations}
            selectedProduct={selectedProduct}
            regulatoryLogs={regulatoryLogs}
          />
        )}

        <AddOrgModal
          isOpen={showAddOrgModal}
          onClose={() => setShowAddOrgModal(false)}
          onCreateOrg={createOrganization}
        />
      </AppLayout>
    </div>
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
  if (!currentUser) {
    return <LoginScreen />;
  }
  return <AuthenticatedSaasController />;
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
