import { useState } from 'react';
import { ShieldCheck, CheckCircle2 } from 'lucide-react';
import { AppLayout } from './components/layout/AppLayout';
import { FleetView } from './features/fleet';
import { CloudEndpointsView } from './features/cloud';
import { OnPremView } from './features/onprem';
import { CaVendorsView } from './features/cavendors';
import { HealthView } from './features/health';
import { AuditTrailView } from './features/audit';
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

                return (
                <AppLayout
                  activeTab={activeTab}
                  setActiveTab={setActiveTab}
                  searchTerm={searchTerm}
                  setSearchTerm={setSearchTerm}
                  gatewayCount={gateways.length}
                  cloudCount={cloudAccounts.length}
                  onPremCount={onPremEndpoints.length}
                >
                  {/* Zero-Trust Cryptographic Assurance Banner */}
                  <div className="bg-white rounded-[24px] soft-card p-4 mr-3 mb-5 border-l-4 border-l-blue-600 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                        <ShieldCheck className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="text-xs font-extrabold text-[#0F172A]">Zero-Trust Cryptographic Separation Active</div>
                        <div className="text-[11px] text-slate-500">
                          Central PostgreSQL database contains exactly <span className="font-bold text-emerald-600">0 private keys</span>. All cryptographic operations remain strictly isolated in customer VPC edge runtimes.
                        </div>
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" /> 100% Edge Isolated
                    </span>
                  </div>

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
}

  export default App;
