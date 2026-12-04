import { useState } from 'react';
import { AppLayout } from './components/layout/AppLayout';
import { FleetView } from './features/fleet';
import { CloudEndpointsView } from './features/cloud';
import { OnPremView } from './features/onprem';
import { CaVendorsView } from './features/cavendors';
import { HealthView } from './features/health';
import { AuditTrailView } from './features/audit';
import type {
  SuperAdminTab,
  GatewayTelemetry,
  CloudAccountEndpoint,
  OnPremEndpoint,
  CaVendorPool,
  OperationalAuditEntry,
} from './types';

const INITIAL_GATEWAYS: GatewayTelemetry[] = [
  { id: 'gw-aws-us-east-1', name: 'US-East Production Gateway', provider: 'AWS', ip: '10.0.12.84', version: '1.2.0', status: 'ONLINE', latencyMs: 14, certsCount: 42, lastHeartbeat: '2026-11-23T07:25:00Z' },
  { id: 'gw-gcp-eu-west-1', name: 'EU-West Frankfurt Gateway', provider: 'GCP', ip: '10.142.4.19', version: '1.2.0', status: 'ONLINE', latencyMs: 28, certsCount: 29, lastHeartbeat: '2026-11-23T07:24:45Z' },
  { id: 'gw-onprem-dc1', name: 'Chicago Datacenter Core Edge', provider: 'ON_PREM_VM', ip: '172.16.8.102', version: '1.1.0', status: 'ONLINE', latencyMs: 42, certsCount: 88, lastHeartbeat: '2026-11-23T07:24:50Z' },
  { id: 'gw-azure-eastus', name: 'Azure Core Payment Gateway', provider: 'AZURE', ip: '10.240.0.15', version: '1.2.0', status: 'ONLINE', latencyMs: 18, certsCount: 16, lastHeartbeat: '2026-11-23T07:24:58Z' },
];

  const INITIAL_CLOUD_ACCOUNTS: CloudAccountEndpoint[] = [
    { id: 'acc-1', provider: 'AWS', accountId: '984123847120', roleArn: 'arn:aws:iam::984123847120:role/CLM-CrossAccount-Provisioner', region: 'us-east-1', status: 'ACTIVE', endpointsCount: 14 },
    { id: 'acc-2', provider: 'GCP', accountId: 'clm-prod-infrastructure', roleArn: 'service-account@clm-prod.iam.gserviceaccount.com', region: 'europe-west3', status: 'ACTIVE', endpointsCount: 8 },
    { id: 'acc-3', provider: 'AZURE', accountId: 'c9f82310-azure-sub', roleArn: 'Client-ID: 8820-clm-spn', region: 'eastus', status: 'ACTIVE', endpointsCount: 6 },
  ];

  const INITIAL_ON_PREM: OnPremEndpoint[] = [
    { id: 'op-1', name: 'Chicago Financial DC-1', subnetCidr: '172.16.0.0/16', vSatelliteCount: 4, bastionHost: 'bastion-chi.internal:2222', status: 'HEALTHY' },
    { id: 'op-2', name: 'London Colocation Rack 4', subnetCidr: '192.168.40.0/24', vSatelliteCount: 2, bastionHost: 'bastion-lon.internal:2222', status: 'HEALTHY' },
  ];

  const INITIAL_CA_VENDORS: CaVendorPool[] = [
    { id: 'ca-1', name: 'DigiCert CertCentral API', tier: 'ENTERPRISE_PREMIUM', balanceRemaining: '$14,250.00', apiEndpoint: 'https://www.digicert.com/services/v2', status: 'CONNECTED', autoRefill: true },
    { id: 'ca-2', name: 'Sectigo Certificate Manager (SCM)', tier: 'COMMERCIAL', balanceRemaining: '$6,800.00', apiEndpoint: 'https://cert-manager.com/api/v1', status: 'CONNECTED', autoRefill: false },
    { id: 'ca-3', name: 'Let’s Encrypt EAB Integration', tier: 'AUTOMATED_ACME', balanceRemaining: 'Unlimited (Free)', apiEndpoint: 'https://acme-v02.api.letsencrypt.org/directory', status: 'CONNECTED', autoRefill: false },
  ];

  const INITIAL_AUDIT: OperationalAuditEntry[] = [
    { id: 'log-1', timestamp: '12:51:14', actor: 'superadmin@clm.platform', action: 'DEPLOY_GATEWAY_V1_2', target: 'gw-aws-us-east-1', status: 'SUCCESS' },
    { id: 'log-2', timestamp: '12:44:20', actor: 'superadmin@clm.platform', action: 'UPDATE_CA_BALANCE_CHECK', target: 'DigiCert API', status: 'SUCCESS' },
    { id: 'log-3', timestamp: '12:30:05', actor: 'system-beacon-monitor', action: 'HEALTHCHECK_PROBE_FLEET', target: '4 Gateways OK', status: 'SUCCESS' },
    { id: 'log-4', timestamp: '11:15:22', actor: 'superadmin@clm.platform', action: 'ROTATE_KMS_PROVIDER_KEY', target: 'AWS KMS us-east-1', status: 'SUCCESS' },
  ];

  export function App() {
    const [activeTab, setActiveTab] = useState<SuperAdminTab>('fleet');
    const [searchTerm, setSearchTerm] = useState('');
    const [gateways] = useState<GatewayTelemetry[]>(INITIAL_GATEWAYS);
    const [cloudAccounts] = useState<CloudAccountEndpoint[]>(INITIAL_CLOUD_ACCOUNTS);
    const [onPremEndpoints] = useState<OnPremEndpoint[]>(INITIAL_ON_PREM);
    const [caVendors, setCaVendors] = useState<CaVendorPool[]>(INITIAL_CA_VENDORS);
    const [auditLogs] = useState<OperationalAuditEntry[]>(INITIAL_AUDIT);

    const handleTopUpCaVendor = (id: string) => {
      setCaVendors((prev) =>
        prev.map((c) => {
          if (c.id === id && c.balanceRemaining.startsWith('$')) {
            const current = parseFloat(c.balanceRemaining.replace(/[^0-9.]/g, ''));
            const next = current + 5000;
            return {
              ...c,
              balanceRemaining: `$${next.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
            };
          }
          return c;
        })
      );
    };

                return (
                <div>
                  <AppLayout
                  activeTab={activeTab}
                  setActiveTab={setActiveTab}
                  searchTerm={searchTerm}
                  setSearchTerm={setSearchTerm}
                  gatewayCount={gateways.length}
                  cloudCount={cloudAccounts.length}
                  onPremCount={onPremEndpoints.length}
                >
              {/* Feature Views */}
              {activeTab === 'fleet' && <FleetView gateways={gateways} />}
              {activeTab === 'cloud-endpoints' && <CloudEndpointsView cloudAccounts={cloudAccounts} />}
              {activeTab === 'on-prem' && <OnPremView onPremEndpoints={onPremEndpoints} />}
              {activeTab === 'ca-vendors' && (
                <CaVendorsView caVendors={caVendors} onTopUp={handleTopUpCaVendor} />
              )}
              {activeTab === 'health' && <HealthView />}
              {activeTab === 'audit' && <AuditTrailView auditLogs={auditLogs} />}
            </AppLayout>
          </div>
          );
}

  export default App;
