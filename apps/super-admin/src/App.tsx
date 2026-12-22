import { useState, useEffect, useCallback, useMemo } from 'react';
import { Toaster, toast } from '@clm/ui';
import type {
  AdminFleetOverview,
  AdminFleetGateway,
  AdminCaProviderHealth,
  AdminOperationalAuditEntry,
} from '@clm/api-client';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginScreen } from './components/auth/LoginScreen';
import { AppLayout } from './components/layout/AppLayout';
import { FleetView } from './features/fleet';
import { OnPremView } from './features/onprem';
import { CaVendorsView } from './features/cavendors';
import { HealthView } from './features/health';
import { AuditTrailView } from './features/audit';
<<<<<<< HEAD
import { useSuperAdminController } from './hooks/useSuperAdminController';
import type {
  SuperAdminTab,
} from './types';

  export function App() {
    const [activeTab, setActiveTab] = useState<SuperAdminTab>('fleet');
    const [searchTerm, setSearchTerm] = useState('');
    const {
      gateways,
      loadingGateways,
      probingGatewayId,
      refreshGateways,
      pingGateway,
      cloudAccounts,
      loadingCloud,
      testingCloudId,
      refreshCloudAccounts,
      testCloudAccount,
      caVendors,
      loadingCaVendors,
      refreshCaVendors,
      setDefaultCa,
      auditLogs,
      loadingAudit,
      refreshAuditLogs,
      health,
      loadingHealth,
      refreshHealth,
      onPremEndpoints,
    } = useSuperAdminController();
=======
import { api } from './config/api';
import type { SuperAdminTab } from './types';

function AuthenticatedSuperAdmin() {
  const [activeTab, setActiveTab] = useState<SuperAdminTab>('fleet');
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [upgradingId, setUpgradingId] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminFleetOverview | null>(null);
  const [gateways, setGateways] = useState<AdminFleetGateway[]>([]);
  const [caProviders, setCaProviders] = useState<AdminCaProviderHealth[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminOperationalAuditEntry[]>([]);

  const fetchAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [ov, gws, providers, logs] = await Promise.all([
        api.admin.getFleetOverview(),
        api.admin.listFleetGateways(),
        api.admin.getCaProvidersHealth(),
        api.admin.listOperationalAudit({ limit: 100 }),
      ]);
      setOverview(ov);
      setGateways(gws);
      setCaProviders(providers);
      setAuditLogs(logs);
    } catch (err: any) {
      toast.error('Failed to Load Platform Data', err?.message || 'Could not reach control plane API.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleSyncAwsStatus = async (gatewayId: string) => {
    setSyncingId(gatewayId);
    try {
      const res = await api.admin.syncGatewayAwsStatus(gatewayId);
      toast.success('AWS Status Synced', `Gateway status: ${res?.status || 'Verified'}`);
      await fetchAll();
    } catch (err: any) {
      toast.error('AWS Sync Failed', err?.message || 'Could not sync AWS EC2 status.');
    } finally {
      setSyncingId(null);
    }
  };

  const handleUpgradeGateway = async (gatewayId: string) => {
    const targetVersion = window.prompt('Enter target gateway version (e.g. 1.2.0):', '1.2.0');
    if (!targetVersion || !targetVersion.trim()) return;

    setUpgradingId(gatewayId);
    try {
      await api.admin.upgradeGateway(gatewayId, targetVersion.trim());
      toast.success('Upgrade Dispatched', `Rolling upgrade to v${targetVersion.trim()} queued.`);
      await fetchAll();
    } catch (err: any) {
      toast.error('Upgrade Failed', err?.message || 'Could not dispatch upgrade command.');
    } finally {
      setUpgradingId(null);
    }
  };
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b

  const q = searchTerm.trim().toLowerCase();

<<<<<<< HEAD
              {/* Feature Views */}
              {activeTab === 'fleet' && (
                <FleetView
                  gateways={gateways}
                  onPing={pingGateway}
                  probingId={probingGatewayId}
                  onRefresh={refreshGateways}
                  loading={loadingGateways}
                />
              )}
              {activeTab === 'cloud-endpoints' && (
                <CloudEndpointsView
                  cloudAccounts={cloudAccounts}
                  onTestConnection={testCloudAccount}
                  testingId={testingCloudId}
                  onRefresh={refreshCloudAccounts}
                  loading={loadingCloud}
                />
              )}
              {activeTab === 'on-prem' && <OnPremView onPremEndpoints={onPremEndpoints} />}
              {activeTab === 'ca-vendors' && (
                <CaVendorsView
                  caVendors={caVendors}
                  onSetDefault={setDefaultCa}
                  onRefresh={refreshCaVendors}
                  loading={loadingCaVendors}
                />
              )}
              {activeTab === 'health' && (
                <HealthView
                  health={health}
                  loading={loadingHealth}
                  onRefresh={refreshHealth}
                />
              )}
              {activeTab === 'audit' && (
                <AuditTrailView
                  auditLogs={auditLogs}
                  onRefresh={refreshAuditLogs}
                  loading={loadingAudit}
                />
              )}
            </AppLayout>
          );
=======
  const filteredGateways = useMemo(() => {
    if (!q) return gateways;
    return gateways.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.tenantName.toLowerCase().includes(q) ||
        g.ip.toLowerCase().includes(q) ||
        g.provider.toLowerCase().includes(q) ||
        g.status.toLowerCase().includes(q),
    );
  }, [gateways, q]);

  const onPremGateways = useMemo(
    () => filteredGateways.filter((g) => g.provider === 'ON_PREM_VM' || g.provider === 'ON_PREM'),
    [filteredGateways],
  );

  const filteredAuditLogs = useMemo(() => {
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.actor.toLowerCase().includes(q) ||
        l.tenantName.toLowerCase().includes(q) ||
        l.target.toLowerCase().includes(q),
    );
  }, [auditLogs, q]);

  return (
    <div>
      <AppLayout
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        gatewayCount={gateways.length}
        onPremCount={gateways.filter((g) => g.provider === 'ON_PREM_VM' || g.provider === 'ON_PREM').length}
        onRefresh={fetchAll}
        isRefreshing={isLoading}
      >
        {activeTab === 'fleet' && (
          <FleetView
            gateways={filteredGateways}
            isLoading={isLoading}
            syncingId={syncingId}
            upgradingId={upgradingId}
            onSyncAwsStatus={handleSyncAwsStatus}
            onUpgradeGateway={handleUpgradeGateway}
          />
        )}
        {activeTab === 'on-prem' && <OnPremView onPremGateways={onPremGateways} />}
        {activeTab === 'ca-vendors' && <CaVendorsView providers={caProviders} />}
        {activeTab === 'health' && <HealthView overview={overview} />}
        {activeTab === 'audit' && <AuditTrailView auditLogs={filteredAuditLogs} />}
      </AppLayout>
    </div>
  );
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
}

function SuperAdminGate() {
  const { currentUser, isAuthLoaded } = useAuth();
  if (!isAuthLoaded) {
    return (
      <div className="min-h-screen bg-[#F4F6FB] flex items-center justify-center text-sm font-semibold text-slate-500">
        Verifying Super Admin session...
      </div>
    );
  }
  if (!currentUser) {
    return <LoginScreen />;
  }
  return <AuthenticatedSuperAdmin />;
}

export function App() {
  return (
    <AuthProvider>
      <Toaster position="bottom-right" />
      <SuperAdminGate />
    </AuthProvider>
  );
}

export default App;
