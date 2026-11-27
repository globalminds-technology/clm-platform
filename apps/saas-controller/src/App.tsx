import { useState } from 'react';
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

export function App() {
  const [activeTab, setActiveTab] = useState<TabType>('tenants');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<ProductType>('clm');
  const [showAddOrgModal, setShowAddOrgModal] = useState(false);

  const {
    organizations,
    releases,
    publishRelease,
    approveTenant,
    createOrganization,
  } = useSaasController();

  const pendingCount = organizations.filter((o) => o.status === 'PENDING_APPROVAL').length;

  return (
    <AppLayout
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      searchTerm={searchTerm}
      setSearchTerm={setSearchTerm}
      pendingCount={pendingCount}
      onOpenAddOrg={() => setShowAddOrgModal(true)}
    >
      {/* Multi-Product Switcher Ribbon */}
      <ProductSwitcher
        selectedProduct={selectedProduct}
        setSelectedProduct={setSelectedProduct}
      />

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
  );
}

                                                                                                                export default App;
