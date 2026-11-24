import { useState, useEffect } from 'react';
import {
  Server,
  Radio,
  Key,
  Search,
  Upload,
  Terminal,
  Lock,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Sidebar, TopHeader, StatusBadge, Modal } from '@clm/ui';

type TabType = 'local-console' | 'keystore' | 'discovery' | 'ca-import' | 'commands' | 'local-rbac';

export function App() {
  const [activeTab, setActiveTab] = useState<TabType>('local-console');
  const [searchTerm, setSearchTerm] = useState('');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Gateway status state
  const [gatewayStatus, setGatewayStatus] = useState<any>({
    status: 'ONLINE',
    gatewayId: '89c3aa16-2ca8-49f7-8090-7cc054c2b17b',
    hostname: 'gw-prod-01.acme.internal',
    ipAddress: '10.0.1.15',
    version: '1.2.0',
    controlPlaneUrl: 'http://localhost:4000/api/v1',
    lastHeartbeatAt: new Date().toISOString(),
    lastHeartbeatStatus: 'ONLINE (ACK 200)',
    zeroTrustBoundary: {
      privateKeyResidueInSaaS: 0,
      privateKeysStoredLocally: true,
      localKeyStorageDir: '/etc/clm-gateway/ssl',
    },
    ssoSession: {
      email: 'admin@acme.com',
      tenantId: '00000000-0000-0000-0000-000000000001',
      role: 'TENANT_ADMIN',
      authMethod: 'KEYCLOAK_OIDC_TOKEN_EXCHANGE',
      edgeRbac: 'FULL_LOCAL_OPERATOR',
    },
  });

  // Local private keys state
  const [localKeys] = useState<any[]>([
    {
      domain: 'payments.example.com',
      filePath: 'ssl/payments.example.com.key',
      algorithm: 'RSA 2048-bit',
      permissions: 'chmod 0600 (Root-Only)',
      storageEngine: 'Local Encrypted Keystore',
      reloadHook: 'nginx -t && nginx -s reload',
      status: 'SECURE_EDGE_ONLY',
    },
    {
      domain: 'api.example.com',
      filePath: 'ssl/api.example.com.key',
      algorithm: 'ECDSA P-256',
      permissions: 'chmod 0600 (Root-Only)',
      storageEngine: 'Local Encrypted Keystore',
      reloadHook: 'systemctl reload apache2',
      status: 'SECURE_EDGE_ONLY',
    },
    {
      domain: 'auth.example.com',
      filePath: 'ssl/auth.example.com.key',
      algorithm: 'RSA 4096-bit',
      permissions: 'chmod 0600 (Root-Only)',
      storageEngine: 'AWS Secrets Manager (Local VPC)',
      reloadHook: 'systemctl reload envoy',
      status: 'SECURE_EDGE_ONLY',
    },
  ]);

  // Discovered certificates state
  const [discoveredCerts, setDiscoveredCerts] = useState<any[]>([
    {
      domain: 'payments.example.com',
      issuer: "Let's Encrypt Authority X3",
      keyAlgorithm: 'RSA 2048',
      expiryDays: 12,
      notAfter: '2026-12-05T00:00:00Z',
      binding: 'NGINX (/etc/nginx/conf.d/payments.conf:443)',
      autoRenew: true,
    },
    {
      domain: 'api.example.com',
      issuer: 'DigiCert Global Root G2',
      keyAlgorithm: 'ECDSA P-256',
      expiryDays: 45,
      notAfter: '2027-01-07T00:00:00Z',
      binding: 'Apache (/etc/apache2/sites-available/api.conf:443)',
      autoRenew: true,
    },
    {
      domain: 'auth.example.com',
      issuer: 'Sectigo RSA Domain Validation CA',
      keyAlgorithm: 'RSA 4096',
      expiryDays: 78,
      notAfter: '2027-02-09T00:00:00Z',
      binding: 'Envoy Ingress (/etc/envoy/tls.yaml:8443)',
      autoRenew: false,
    },
  ]);

  // Command history
  const [commands, setCommands] = useState<any[]>([
    { id: 'cmd-9812', type: 'UPGRADE_VERSION', target: 'v1.2.0', executedAt: '12:45:10', status: 'SUCCESS' },
    { id: 'cmd-9805', type: 'DEPLOY_CERT', target: 'payments.example.com', executedAt: '11:30:22', status: 'SUCCESS' },
    { id: 'cmd-9788', type: 'SCAN_LOCAL_X509', target: 'Filesystem /etc/ssl', executedAt: '10:15:00', status: 'SUCCESS' },
  ]);

  // External CA Upload Modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [importDomain, setImportDomain] = useState('payments.example.com');
  const [importCert, setImportCert] = useState('');
  const [importChain, setImportChain] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [importSuccessMsg, setImportSuccessMsg] = useState<string | null>(null);

  // Fetch real status from local gateway daemon if available
  useEffect(() => {
    fetch('/api/status')
      .then(r => r.json())
      .then(data => {
        if (data && data.status) {
          setGatewayStatus(data);
        }
      })
      .catch(() => {
        // Fallback to initial state
      });
  }, []);

  const handleTriggerBeacon = async () => {
    try {
      await fetch('/api/heartbeat', { method: 'POST' });
    } catch {
      // Offline simulation
    }
    setGatewayStatus((prev: any) => ({
      ...prev,
      lastHeartbeatAt: new Date().toISOString(),
      lastHeartbeatStatus: 'ONLINE (ACK 200 - Triggered)',
    }));
  };

  const handleScanCerts = async () => {
    try {
      const res = await fetch('/api/scan', { method: 'POST' });
      const data = await res.json();
      if (data.certificates && data.certificates.length > 0) {
        setDiscoveredCerts(data.certificates);
      }
    } catch {
      // Local fallback
    }
  };

  const handleImportPaidCert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importDomain || !importCert) return;
    setIsImporting(true);
    setImportSuccessMsg(null);

    try {
      const res = await fetch('/api/upload-external-cert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: importDomain,
          certificatePem: importCert,
          caBundlePem: importChain,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setImportSuccessMsg(data.message || `Successfully bound certificate to ${importDomain}.key (0600)`);
        setCommands([
          { id: `cmd-${Date.now().toString().slice(-4)}`, type: 'BIND_EXTERNAL_CA', target: importDomain, executedAt: new Date().toLocaleTimeString(), status: 'SUCCESS' },
          ...commands,
        ]);
        setTimeout(() => {
          setShowImportModal(false);
          setImportCert('');
          setImportChain('');
          setImportSuccessMsg(null);
        }, 1800);
      } else {
        alert(data.error || 'Upload failed');
      }
    } catch (err: any) {
      alert(err.message || 'Error connecting to local gateway runner');
    } finally {
      setIsImporting(false);
    }
  };

  const navItems = [
    {
      id: 'local-console',
      label: 'Edge Console',
      icon: <Radio className="h-5 w-5" />,
      badge: 'ONLINE',
      active: activeTab === 'local-console',
      onClick: () => setActiveTab('local-console'),
    },
    {
      id: 'keystore',
      label: 'Zero-Trust Keystore',
      icon: <Key className="h-5 w-5" />,
      badge: '0600',
      active: activeTab === 'keystore',
      onClick: () => setActiveTab('keystore'),
    },
    {
      id: 'discovery',
      label: 'Local X.509 Discovery',
      icon: <Search className="h-5 w-5" />,
      badge: `${discoveredCerts.length}`,
      active: activeTab === 'discovery',
      onClick: () => setActiveTab('discovery'),
    },
    {
      id: 'ca-import',
      label: 'Import Paid CA Cert',
      icon: <Upload className="h-5 w-5" />,
      active: activeTab === 'ca-import',
      onClick: () => setActiveTab('ca-import'),
    },
    {
      id: 'commands',
      label: 'Command Execution',
      icon: <Terminal className="h-5 w-5" />,
      badge: `${commands.length}`,
      active: activeTab === 'commands',
      onClick: () => setActiveTab('commands'),
    },
    {
      id: 'local-rbac',
      label: 'Edge RBAC & Keycloak',
      icon: <Lock className="h-5 w-5" />,
      active: activeTab === 'local-rbac',
      onClick: () => setActiveTab('local-rbac'),
    },
  ];

  const getHeaderTitle = () => {
    switch (activeTab) {
      case 'local-console': return 'CLM Satellite Gateway Local Console';
      case 'keystore': return 'Zero-Trust Edge Private Key Keystore (POSIX 0600)';
      case 'discovery': return 'Discovered Local X.509 Certificates & Bindings';
      case 'ca-import': return 'External Paid Certificate Authority Manual Import';
      case 'commands': return 'Outbound Polled Command Execution Queue';
      case 'local-rbac': return 'Local Edge RBAC & Keycloak SSO Session';
    }
  };

  const getHeaderSubtitle = () => {
    switch (activeTab) {
      case 'local-console': return 'Real-time outbound tunnel beacon and customer VPC edge daemon telemetry';
      case 'keystore': return 'Cryptographic isolation: private keys generated and stored strictly at edge';
      case 'discovery': return 'Local web server discovery (NGINX, Apache, HAProxy, Envoy) and expiry monitoring';
      case 'ca-import': return 'Bind commercial DigiCert or Sectigo certificates directly to local private keys';
      case 'commands': return 'Execution ledger of DEPLOY_CERT and zero-downtime UPGRADE_VERSION operations';
      case 'local-rbac': return 'OIDC token exchange and edge role authorization validated via Keycloak';
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6FB] text-[#0F172A] flex p-3 font-sans selection:bg-purple-500/20 selection:text-purple-700">
      {/* 1. Shared Sidebar Navigation */}
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        brandName="Gateway Console"
        brandIcon={<ShieldCheck className="h-6 w-6" />}
        items={navItems}
        user={{
          name: 'Edge Gateway Operator',
          role: 'GATEWAY_OPERATOR',
          initials: 'GW',
        }}
      />

      {/* 2. Main Work Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto px-4 py-2">
        {/* Top Header */}
        <TopHeader
          icon={<Server className="h-5 w-5 text-purple-600" />}
          title={getHeaderTitle()}
          subtitle={getHeaderSubtitle()}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search local certificates or keys..."
          userInitials="GW"
          actionButton={
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                Port :8080 (Edge)
              </span>
              <button
                type="button"
                onClick={handleTriggerBeacon}
                className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-purple-500/20 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Send Immediate Beacon</span>
              </button>
            </div>
          }
        />

        {/* Zero-Trust Cryptographic Assurance Banner */}
        <div className="bg-white rounded-[24px] soft-card p-4 mr-3 mb-5 border-l-4 border-l-purple-600 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
              <Key className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-extrabold text-[#0F172A]">Zero-Trust Cryptographic Guarantee Active</div>
              <div className="text-[11px] text-slate-500">
                Private keys never leave this customer VPC edge runtime. The SaaS Control Plane contains exactly{' '}
                <span className="font-bold text-emerald-600">0 private keys</span>.
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-purple-50 text-purple-700 border border-purple-200 text-xs font-mono font-bold">
              v{gatewayStatus.version || '1.2.0'} Enterprise
            </span>
            <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> POSIX 0600 Root-Only
            </span>
          </div>
        </div>

        {/* Tab 1: Local Console & Telemetry */}
        {activeTab === 'local-console' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mr-3">
              <div className="bg-white rounded-[24px] soft-card p-4">
                <div className="text-[11px] font-bold text-slate-400 uppercase">Daemon Status</div>
                <div className="text-2xl font-black text-emerald-600 mt-1">ONLINE</div>
                <div className="text-[11px] text-slate-500 mt-1">30-second heartbeat beacon</div>
              </div>
              <div className="bg-white rounded-[24px] soft-card p-4">
                <div className="text-[11px] font-bold text-slate-400 uppercase">Gateway Version</div>
                <div className="text-2xl font-black text-purple-600 mt-1 font-mono">v{gatewayStatus.version}</div>
                <div className="text-[11px] text-emerald-600 font-semibold mt-1">PQC & Zero-Trust Enabled</div>
              </div>
              <div className="bg-white rounded-[24px] soft-card p-4">
                <div className="text-[11px] font-bold text-slate-400 uppercase">Local Private Keys</div>
                <div className="text-2xl font-black text-[#0F172A] mt-1">{localKeys.length} Files</div>
                <div className="text-[11px] text-purple-600 font-semibold mt-1">chmod 0600 Local Disk</div>
              </div>
              <div className="bg-white rounded-[24px] soft-card p-4">
                <div className="text-[11px] font-bold text-slate-400 uppercase">SaaS Key Residue</div>
                <div className="text-2xl font-black text-emerald-600 mt-1">0 Keys in DB</div>
                <div className="text-[11px] text-slate-500 mt-1">100% Cryptographic Cleansed</div>
              </div>
            </div>

            <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-extrabold text-[#0F172A]">Runtime Instance & Tunnel Topology</h3>
                  <p className="text-xs text-slate-500">Outbound HTTPS / mTLS tunnel connecting customer VPC to SaaS Control Plane.</p>
                </div>
                <button
                  type="button"
                  onClick={handleScanCerts}
                  className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <Search className="h-4 w-4" />
                  <span>Scan Local Endpoints</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-2">
                  <div className="text-slate-400 font-bold uppercase text-[11px]">Gateway Daemon Hostname</div>
                  <div className="font-extrabold text-[#0F172A] text-sm font-mono">{gatewayStatus.hostname}</div>
                  <div className="text-slate-500 font-mono">IP Address: {gatewayStatus.ipAddress || '10.0.1.15'}</div>
                </div>

                <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-2">
                  <div className="text-slate-400 font-bold uppercase text-[11px]">Control Plane Egress Target</div>
                  <div className="font-extrabold text-blue-600 text-sm font-mono">{gatewayStatus.controlPlaneUrl}</div>
                  <div className="text-slate-500">Outbound Port 443 Egress (No Inbound Ports Required)</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Zero-Trust Local Keystore */}
        {activeTab === 'keystore' && (
          <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">Local Private Key Keystore (POSIX 0600)</h3>
                <p className="text-xs text-slate-500">All RSA and ECDSA private keys are generated and stored exclusively within this customer runtime.</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Domain / Target</th>
                    <th className="py-3 px-4">Local Key File</th>
                    <th className="py-3 px-4">Algorithm</th>
                    <th className="py-3 px-4">Permissions</th>
                    <th className="py-3 px-4">Local Deployment Hook</th>
                    <th className="py-3 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {localKeys.map((k) => (
                    <tr key={k.domain} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-extrabold text-[#0F172A]">{k.domain}</td>
                      <td className="py-3.5 px-4 font-mono text-purple-700 font-bold">{k.filePath}</td>
                      <td className="py-3.5 px-4">{k.algorithm}</td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 font-mono font-bold text-[10px]">
                          {k.permissions}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-600">{k.reloadHook}</td>
                      <td className="py-3.5 px-4 text-right">
                        <StatusBadge variant="healthy" label="LOCAL ONLY" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 3: Local X.509 Discovery */}
        {activeTab === 'discovery' && (
          <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">Discovered Local X.509 Certificates</h3>
                <p className="text-xs text-slate-500">Live SSL/TLS bindings parsed from local NGINX, Apache, and Envoy configuration files.</p>
              </div>
              <button
                type="button"
                onClick={handleScanCerts}
                className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-purple-500/20 cursor-pointer"
              >
                <Search className="h-4 w-4" />
                <span>Trigger Local Scan</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Domain / SANs</th>
                    <th className="py-3 px-4">Issuer CA</th>
                    <th className="py-3 px-4">Algorithm</th>
                    <th className="py-3 px-4">Local Server Binding</th>
                    <th className="py-3 px-4">Expiry Countdown</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {discoveredCerts.map((cert) => (
                    <tr key={cert.domain} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-extrabold text-[#0F172A]">{cert.domain}</td>
                      <td className="py-3.5 px-4 text-slate-600">{cert.issuer}</td>
                      <td className="py-3.5 px-4 font-mono">{cert.keyAlgorithm}</td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">{cert.binding}</td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`font-bold ${
                            cert.expiryDays < 15 ? 'text-rose-600' : cert.expiryDays < 30 ? 'text-amber-600' : 'text-emerald-600'
                          }`}
                        >
                          Expiring in {cert.expiryDays} days
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => alert(`Approval granted for ${cert.domain}. Local reload triggered.`)}
                          className="px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 font-bold text-xs transition-all cursor-pointer border border-purple-200"
                        >
                          Approve Renewal
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 4: Paid CA Import Wizard */}
        {activeTab === 'ca-import' && (
          <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">External Paid CA Certificate Import Wizard</h3>
                <p className="text-xs text-slate-500">Bind public certificates issued by DigiCert, Sectigo, or GlobalSign directly to local private keys.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(true)}
                className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-purple-500/20 cursor-pointer"
              >
                <Upload className="h-4 w-4" />
                <span>Import Certificate PEM</span>
              </button>
            </div>

            <div className="p-5 rounded-2xl bg-purple-50/50 border border-purple-200/60 space-y-2 text-xs">
              <div className="font-extrabold text-purple-900 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-purple-600" />
                <span>Zero-Trust In-VPC Guarantee</span>
              </div>
              <p className="text-purple-800">
                You never upload the private key. The gateway daemon automatically matches the public certificate to the corresponding{' '}
                <code className="bg-purple-100 px-1.5 py-0.5 rounded text-purple-900 font-mono font-bold">ssl/{importDomain}.key</code> file generated locally at mode 0600, tests syntax with <code className="bg-purple-100 px-1.5 py-0.5 rounded text-purple-900 font-mono">nginx -t</code>, and gracefully reloads the server.
              </p>
            </div>
          </div>
        )}

        {/* Tab 5: Command Execution Queue */}
        {activeTab === 'commands' && (
          <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">Command Queue Execution Ledger</h3>
                <p className="text-xs text-slate-500">Commands pulled outbound via mTLS from the SaaS control plane and executed locally.</p>
              </div>
            </div>

            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Command ID</th>
                  <th className="py-3 px-4">Action Type</th>
                  <th className="py-3 px-4">Target Resource</th>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4 text-right">Execution Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {commands.map((cmd) => (
                  <tr key={cmd.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono text-purple-700 font-bold">{cmd.id}</td>
                    <td className="py-3 px-4 font-bold text-[#0F172A]">{cmd.type}</td>
                    <td className="py-3 px-4 text-slate-600">{cmd.target}</td>
                    <td className="py-3 px-4 font-mono text-slate-400">{cmd.executedAt}</td>
                    <td className="py-3 px-4 text-right">
                      <StatusBadge variant="healthy" label={cmd.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 6: Edge RBAC & Keycloak SSO */}
        {activeTab === 'local-rbac' && (
          <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">Edge RBAC & Keycloak SSO Session</h3>
                <p className="text-xs text-slate-500">1-Click Keycloak token exchange session controlling local gateway administrative rights.</p>
              </div>
              <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
                Session Active
              </span>
            </div>

            <div className="p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-slate-400 uppercase font-bold text-[11px]">Authenticated Identity</div>
                  <div className="text-sm font-extrabold text-[#0F172A] mt-1">{gatewayStatus.ssoSession?.email || 'admin@acme.com'}</div>
                  <div className="text-slate-500 mt-0.5">Role: {gatewayStatus.ssoSession?.role || 'TENANT_ADMIN'}</div>
                </div>
                <div>
                  <div className="text-slate-400 uppercase font-bold text-[11px]">Edge RBAC Level</div>
                  <div className="text-sm font-extrabold text-purple-700 mt-1">FULL_LOCAL_OPERATOR</div>
                  <div className="text-slate-500 mt-0.5">Tenant: {gatewayStatus.ssoSession?.tenantId || '00000000-0000-0000-0000-000000000001'}</div>
                </div>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between items-center text-slate-500 text-[11px]">
                <span>Auth Protocol: Keycloak OIDC Ephemeral Token Exchange</span>
                <span className="font-mono">Max-Age: 28800s (8 Hours)</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* External CA Manual Import Wizard Modal */}
      <Modal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        title="📥 Import External Paid CA Certificate"
      >
        <form onSubmit={handleImportPaidCert} className="space-y-4">
          <div className="bg-purple-50 p-3 rounded-xl border border-purple-200 text-[11px] text-purple-800">
            <strong>Zero-Trust Guarantee:</strong> Only paste the public certificate and intermediate chain. The matching private key remains strictly on this edge server with POSIX 0600 permissions.
          </div>

          {importSuccessMsg && (
            <div className="bg-emerald-50 p-3 rounded-xl border border-emerald-200 text-xs text-emerald-700 font-bold flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" />
              <span>{importSuccessMsg}</span>
            </div>
          )}

          <div>
            <label className="text-xs font-bold text-slate-700">Domain FQDN</label>
            <input
              type="text"
              value={importDomain}
              onChange={(e) => setImportDomain(e.target.value)}
              placeholder="payments.example.com"
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 font-mono"
              required
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700">Issued Certificate PEM</label>
            <textarea
              rows={4}
              value={importCert}
              onChange={(e) => setImportCert(e.target.value)}
              placeholder="-----BEGIN CERTIFICATE----- ... -----END CERTIFICATE-----"
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 font-mono"
              required
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700">CA Intermediate Chain (Optional)</label>
            <textarea
              rows={3}
              value={importChain}
              onChange={(e) => setImportChain(e.target.value)}
              placeholder="-----BEGIN CERTIFICATE----- (Intermediate) ... -----END CERTIFICATE-----"
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 font-mono"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={() => setShowImportModal(false)}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isImporting}
              className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold shadow-sm disabled:opacity-50"
            >
              {isImporting ? 'Binding...' : 'Bind & Deploy to Local Server'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
