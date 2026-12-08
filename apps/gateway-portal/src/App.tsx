import { useState, useEffect, useCallback } from 'react';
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
  LogOut,
  AlertCircle,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import { Sidebar, TopHeader, StatusBadge } from '@clm/ui';
import { parseCertificatePem, type ParsedX509Info } from './utils/pemParser';

type TabType = 'local-console' | 'keystore' | 'discovery' | 'ca-import' | 'commands' | 'local-rbac';

interface GatewaySession {
  sessionToken: string;
  gatewayId: string;
  user: {
    id: string;
    email: string;
    tenantId: string;
    role: string;
  };
}

const SESSION_STORAGE_KEY = 'clm_gateway_portal_session';
const API_BASE_URL = (
  (import.meta as any).env?.VITE_API_URL || 'http://localhost:4000/api/v1'
).replace(/\/+$/, '');
const TENANT_PORTAL_URL = (import.meta as any).env?.VITE_TENANT_PORTAL_URL || 'http://localhost:3000';

export function App() {
  const [activeTab, setActiveTab] = useState<TabType>('local-console');
  const [searchTerm, setSearchTerm] = useState('');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Auth State (Real SSO Jump Token Exchange)
  const [session, setSession] = useState<GatewaySession | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [manualTokenInput, setManualTokenInput] = useState('');

  // Real Gateway Data States (Zero dummy data)
  const [gateway, setGateway] = useState<any | null>(null);
  const [certificates, setCertificates] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Pre-flight & Import CA States
  const [importDomain, setImportDomain] = useState('');
  const [importIssuer, setImportIssuer] = useState('');
  const [importCert, setImportCert] = useState('');
  const [importKeyPath, setImportKeyPath] = useState('');
  const [parsedCertInfo, setParsedCertInfo] = useState<ParsedX509Info | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [preflightTargetType, setPreflightTargetType] = useState<'NGINX' | 'APACHE'>('NGINX');
  const [preflightDomain, setPreflightDomain] = useState('');
  const [isRunningPreflight, setIsRunningPreflight] = useState(false);

  const verifyJumpToken = useCallback(async (token: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const resp = await fetch(`${API_BASE_URL}/auth/sso/verify-gateway-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token.trim() }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.valid || !data.sessionToken) {
        throw new Error(data.message || 'Invalid or expired SSO Jump Token');
      }

      const newSession: GatewaySession = {
        sessionToken: data.sessionToken,
        gatewayId: data.gatewayId,
        user: data.user,
      };
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(newSession));
      setSession(newSession);

      // Clean token from URL bar
      if (window.location.search.includes('token=')) {
        window.history.replaceState({}, document.title, '/');
      }
    } catch (err: any) {
      setAuthError(err.message || 'SSO token verification failed');
      localStorage.removeItem(SESSION_STORAGE_KEY);
      setSession(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  // On mount: check ?token=... in URL or existing session in localStorage
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('token');
    if (urlToken) {
      verifyJumpToken(urlToken);
      return;
    }

    const saved = localStorage.getItem(SESSION_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as GatewaySession;
        if (parsed?.sessionToken && parsed?.gatewayId) {
          setSession(parsed);
          setAuthLoading(false);
          return;
        }
      } catch {
        localStorage.removeItem(SESSION_STORAGE_KEY);
      }
    }
    setAuthLoading(false);
  }, [verifyJumpToken]);

  const authFetch = useCallback(
    async (path: string, options: RequestInit = {}) => {
      if (!session?.sessionToken) throw new Error('Not authenticated');
      const resp = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.sessionToken}`,
          ...(options.headers || {}),
        },
      });
      if (resp.status === 401) {
        localStorage.removeItem(SESSION_STORAGE_KEY);
        setSession(null);
        setAuthError('Edge console session expired. Please launch SSO Jump again from Tenant Portal.');
        throw new Error('Session expired');
      }
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.message || `Request failed (${resp.status})`);
      }
      return data;
    },
    [session],
  );

  const loadGatewayData = useCallback(async () => {
    if (!session) return;
    setIsLoadingData(true);
    setDataError(null);
    try {
      const [gwRes, certsRes, logsRes] = await Promise.all([
        authFetch(`/gateways/${session.gatewayId}`),
        authFetch(`/gateways/${session.gatewayId}/certificates`).catch(() => []),
        authFetch(`/audit-logs`).catch(() => []),
      ]);
      setGateway(gwRes);
      const boundCerts = Array.isArray(certsRes) ? certsRes : [];
      setCertificates(boundCerts);
      if (boundCerts.length > 0 && !preflightDomain) {
        setPreflightDomain(boundCerts[0].domain || '');
      }
      const boundCertIds = new Set(boundCerts.map((c: any) => c.id));
      const boundDomains = new Set(boundCerts.map((c: any) => c.domain));
      const allLogs = Array.isArray(logsRes) ? logsRes : [];
      setAuditLogs(
        allLogs.filter(
          (l: any) =>
            l.resourceId === session.gatewayId ||
          l.metadata?.gatewayId === session.gatewayId ||
          boundCertIds.has(l.resourceId) ||
          (l.metadata?.domain && boundDomains.has(l.metadata.domain)),
        ),
      );
    } catch (err: any) {
      setDataError(err.message || 'Failed to load gateway data from control plane');
    } finally {
      setIsLoadingData(false);
    }
  }, [session, authFetch]);

  useEffect(() => {
    if (session) {
      loadGatewayData();
    }
  }, [session, loadGatewayData]);

  const handleLogout = () => {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    setSession(null);
    setGateway(null);
    setCertificates([]);
    setAuditLogs([]);
  };

  const handleRunPreflight = async (domain?: string) => {
    if (!session) return;
    const targetDomain = (domain ?? preflightDomain ?? certificates[0]?.domain ?? '').trim();
    if (!targetDomain) {
      setDataError('Enter or bind a certificate domain before running a pre-flight check.');
      return;
    }
    setIsRunningPreflight(true);
    setActionMsg(null);
    setDataError(null);
    try {
      const res = await authFetch(`/gateways/${session.gatewayId}/preflight`, {
        method: 'POST',
        body: JSON.stringify({
          targetType: preflightTargetType,
          domain: targetDomain,
        }),
      });
      setActionMsg(
        res.message ||
        `Pre-flight check ${res.success ? 'PASSED' : 'completed'} on ${gateway?.name || 'Edge Gateway'}`,
      );
      await loadGatewayData();
    } catch (err: any) {
      setDataError(err.message || 'Pre-flight check failed');
    } finally {
      setIsRunningPreflight(false);
    }
  };

  const handlePemInput = useCallback(async (pemText: string) => {
    setImportCert(pemText);
    if (importError) setImportError(null);

    if (!pemText.includes('-----BEGIN CERTIFICATE-----')) {
      setParsedCertInfo(null);
      return;
    }

    const parsed = await parseCertificatePem(pemText);
    setParsedCertInfo(parsed);
    if (parsed?.commonName) {
      setImportDomain(parsed.commonName);
      setImportKeyPath((prev) => prev || `/etc/clm-gateway/ssl/${parsed.commonName}.key`);
    }
    if (parsed?.issuer) {
      setImportIssuer(parsed.issuer);
    }
  }, [importError]);

  const handleCertFileUpload = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      const text = await file.text();
      await handlePemInput(text);
    },
    [handlePemInput],
  );

  const handleImportExternalCert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !importDomain.trim()) return;
    const trimmedPem = importCert.trim();
    if (!trimmedPem.includes('-----BEGIN CERTIFICATE-----')) {
      setImportError('Please upload or paste a valid X.509 Public Certificate PEM block (-----BEGIN CERTIFICATE-----).');
      return;
    }
    setIsImporting(true);
    setImportError(null);
    setDataError(null);
    try {
      await authFetch('/certificates', {
        method: 'POST',
        body: JSON.stringify({
          domain: importDomain.trim(),
          sans: parsedCertInfo?.sans?.length ? parsedCertInfo.sans : [importDomain.trim()],
          issuer: importIssuer.trim() || 'External Paid CA',
          gatewayId: session.gatewayId,
          certificatePem: trimmedPem,
          notBefore: parsedCertInfo?.notBefore,
          notAfter: parsedCertInfo?.notAfter,
          fingerprintSha256: parsedCertInfo?.sha256,
          autoRenew: false,
        }),
      });
      setActionMsg(
        `Certificate for ${importDomain.trim()} registered and bound to gateway ${gateway?.name || 'Edge Gateway'}.`,
      );
      setImportDomain('');
      setImportIssuer('');
      setImportCert('');
      setImportKeyPath('');
      setParsedCertInfo(null);
      await loadGatewayData();
    } catch (err: any) {
      setImportError(err.message || 'Failed to register external certificate');
    } finally {
      setIsImporting(false);
    }
  };

  // Loading Screen during SSO Token Verification
  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F4F6FB] flex items-center justify-center p-6">
        <div className="bg-white rounded-[28px] soft-card p-8 max-w-md w-full text-center space-y-3">
          <Loader2 className="h-8 w-8 animate-spin text-blue-600 mx-auto" />
          <h2 className="text-base font-extrabold text-[#0F172A]">Verifying SSO Jump Token...</h2>
          <p className="text-xs text-slate-500">
            Validating cryptographic session with CLM Control Plane.
          </p>
        </div>
      </div>
    );
  }

  // Unauthenticated Guard Screen (Zero Dummy Fallback)
  if (!session) {
    return (
      <div className="min-h-screen bg-[#F4F6FB] flex items-center justify-center p-6 font-sans">
        <div className="bg-white rounded-[28px] soft-card p-8 max-w-lg w-full space-y-5">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-[#0F172A]">
                Gateway Edge Console Authentication Required
              </h1>
              <p className="text-xs text-slate-500">
                Protected by CLM Zero-Trust SSO Jump Tokens
              </p>
            </div>
          </div>

          {authError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <p className="text-xs text-slate-600 leading-relaxed">
            Open your <strong>CLM Tenant Portal → Gateways → View Details</strong> and click{' '}
            <strong>Open Edge Console (SSO)</strong> to launch an authenticated session for that gateway.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualTokenInput.trim()) verifyJumpToken(manualTokenInput);
            }}
            className="space-y-3 pt-2 border-t border-slate-100"
          >
            <label className="block text-[11px] font-bold text-slate-600">
              Or paste a signed SSO Jump Token:
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualTokenInput}
                onChange={(e) => setManualTokenInput(e.target.value)}
                placeholder="eyJhbGciOiJIUzI1NiIs..."
                className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Verify
              </button>
            </div>
          </form>

          <div className="pt-2 flex justify-end">
            <a
              href={TENANT_PORTAL_URL}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-700"
            >
              <span>Go to Tenant Portal</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
    );
  }

  const labels = (gateway?.labels as Record<string, any>) || {};
  const isOnline = gateway?.status === 'ONLINE';
  const filteredCerts = certificates.filter(
    (c) =>
      !searchTerm ||
      c.domain?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.issuer?.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  const navItems = [
    {
      id: 'local-console',
      label: 'Edge Console',
      icon: <Radio className="h-5 w-5" />,
      badge: gateway?.status || 'LOADING',
      active: activeTab === 'local-console',
      onClick: () => setActiveTab('local-console'),
    },
    {
      id: 'keystore',
      label: 'Zero-Trust Keystore',
      icon: <Key className="h-5 w-5" />,
      badge: `${certificates.length}`,
      active: activeTab === 'keystore',
      onClick: () => setActiveTab('keystore'),
    },
    {
      id: 'discovery',
      label: 'Bound Certificates',
      icon: <Search className="h-5 w-5" />,
      badge: `${certificates.length}`,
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
      badge: `${auditLogs.length}`,
      active: activeTab === 'commands',
      onClick: () => setActiveTab('commands'),
    },
    {
      id: 'local-rbac',
      label: 'Edge RBAC & SSO',
      icon: <Lock className="h-5 w-5" />,
      active: activeTab === 'local-rbac',
      onClick: () => setActiveTab('local-rbac'),
    },
  ];

  const userInitials = session.user.email.slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen bg-[#F4F6FB] text-[#0F172A] flex p-3 font-sans">
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        brandName={gateway?.name || 'Gateway Console'}
        brandIcon={<ShieldCheck className="h-6 w-6" />}
        items={navItems}
        user={{
          name: session.user.email,
          role: session.user.role,
          initials: userInitials,
          email: session.user.email,
        }}
        onLogout={handleLogout}
        onOpenProfile={() => setActiveTab('local-rbac')}
      />

      <main className="flex-1 flex flex-col min-w-0 pl-5 overflow-y-auto">
        <TopHeader
          icon={<Server className="h-5 w-5 text-blue-600" />}
          title={gateway ? `Edge Console: ${gateway.name}` : 'CLM Satellite Gateway Console'}
          subtitle={`${gateway?.hostname && gateway.hostname !== 'pending-connection' ? gateway.hostname : 'Zero-Trust Edge Node'} • Real-time Control Plane Sync`}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Search certificates, domains, issuers..."
          userInitials={userInitials}
          actionButton={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadGatewayData}
                disabled={isLoadingData}
                className="primary-gradient-btn px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoadingData ? 'animate-spin' : ''}`} />
                <span>Refresh Live Data</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="px-3 py-1.5 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-600 hover:text-rose-600 flex items-center gap-1 cursor-pointer"
                title="Sign out of Edge Console"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Exit</span>
              </button>
            </div>
          }
        />

        {dataError && (
          <div className="mb-4 mr-3 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{dataError}</span>
          </div>
        )}

        {actionMsg && (
          <div className="mb-4 mr-3 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{actionMsg}</span>
          </div>
        )}

        <div className="space-y-6 mr-3 pb-8">
          {/* TAB 1: Edge Console */}
          {activeTab === 'local-console' && (
            <div className="space-y-6">
              <div className="bg-white rounded-[28px] soft-card p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="h-11 w-11 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center border border-purple-100">
                    <Lock className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Zero-Trust Cryptographic Guarantee Active
                    </h3>
                    <p className="text-xs text-slate-500">
                      Private keys stay inside the customer VPC edge. The SaaS database stores exactly{' '}
                      <strong>0 private keys</strong>.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge variant={isOnline ? 'healthy' : 'critical'} label={gateway?.status || 'UNKNOWN'} />
                  <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
                    POSIX 0600 Edge
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="bg-white rounded-[24px] soft-card p-5">
                  <div className="text-[11px] font-bold text-slate-400 uppercase">Daemon Status</div>
                  <div className={`text-xl font-black mt-1 ${isOnline ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {gateway?.status || '—'}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {gateway?.lastHeartbeatAt
                      ? `Last: ${new Date(gateway.lastHeartbeatAt).toLocaleTimeString()}`
                      : 'No heartbeat received yet'}
                  </div>
                </div>

                <div className="bg-white rounded-[24px] soft-card p-5">
                  <div className="text-[11px] font-bold text-slate-400 uppercase">Daemon Version</div>
                  <div className="text-xl font-black text-purple-600 mt-1 font-mono">
                    {gateway?.version && gateway.version !== 'unknown' ? `v${gateway.version}` : 'Pending'}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {labels.provisionMode || 'STANDARD'}
                  </div>
                </div>

                <div className="bg-white rounded-[24px] soft-card p-5">
                  <div className="text-[11px] font-bold text-slate-400 uppercase">Bound Certificates</div>
                  <div className="text-xl font-black text-slate-900 mt-1">{certificates.length}</div>
                  <div className="text-[11px] text-slate-400 mt-1">Managed via this edge node</div>
                </div>

                <div className="bg-white rounded-[24px] soft-card p-5">
                  <div className="text-[11px] font-bold text-slate-400 uppercase">SaaS Key Residue</div>
                  <div className="text-xl font-black text-emerald-600 mt-1">0 Keys in DB</div>
                  <div className="text-[11px] text-slate-400 mt-1">100% Zero-Trust Isolated</div>
                </div>
              </div>

              <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-extrabold text-slate-900">
                        Runtime Instance &amp; VPC Topology
                      </h4>
                      <p className="text-xs text-slate-500">
                        Live telemetry reported by this gateway to the CLM Control Plane.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={preflightTargetType}
                        onChange={(e) => setPreflightTargetType(e.target.value as 'NGINX' | 'APACHE')}
                        className="px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700"
                      >
                        <option value="NGINX">NGINX</option>
                        <option value="APACHE">Apache</option>
                      </select>
                      <input
                        type="text"
                        value={preflightDomain}
                        onChange={(e) => setPreflightDomain(e.target.value)}
                        placeholder="Target domain (e.g. api.company.com)"
                        className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono w-48"
                      />
                      <button
                        type="button"
                        onClick={() => handleRunPreflight()}
                        disabled={isRunningPreflight || !preflightDomain.trim()}
                        className="px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isRunningPreflight ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Search className="h-3.5 w-3.5" />
                        )}
                        <span>Run Pre-Flight Check</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-100">
                      <div className="text-[11px] font-bold text-slate-400 uppercase">
                        Gateway Hostname &amp; Private IP
                      </div>
                      <div className="text-sm font-extrabold text-slate-900 font-mono mt-1">
                        {gateway?.hostname || 'pending-connection'}
                      </div>
                      <div className="text-xs text-slate-500 font-mono mt-0.5">
                        IP: {gateway?.ipAddress && gateway.ipAddress !== '0.0.0.0' ? gateway.ipAddress : 'Pending'}
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-100">
                      <div className="text-[11px] font-bold text-slate-400 uppercase">
                        VPC &amp; Control Plane Egress
                      </div>
                      <div className="text-sm font-extrabold text-blue-600 font-mono mt-1 truncate">
                        {labels.vpcId ? `${labels.vpcId} (${labels.region || 'us-east-1'})` : API_BASE_URL}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Outbound Port 443 Egress (Zero Inbound Ports)
                      </div>
                    </div>
                  </div>
                </div>
              </div>
          )}

              {/* TAB 2: Zero-Trust Keystore */}
              {activeTab === 'keystore' && (
                <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Zero-Trust Edge Keystore Bindings
                    </h3>
                    <p className="text-xs text-slate-500">
                      Private keys for certificates managed by this gateway reside strictly on local edge disk (`chmod 0600`).
                    </p>
                  </div>

                  {filteredCerts.length === 0 ? (
                    <div className="p-10 text-center rounded-2xl border border-dashed border-slate-200 text-xs text-slate-400">
                      No certificates are bound to this gateway yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                      {filteredCerts.map((cert) => (
                        <div key={cert.id} className="p-4 flex items-center justify-between gap-4 hover:bg-slate-50/60">
                          <div>
                            <div className="text-xs font-extrabold text-slate-900">{cert.domain}</div>
                            <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                              /etc/clm-gateway/ssl/{cert.domain}.key &bull; {cert.keyAlgorithm || 'RSA_2048'}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold font-mono">
                              chmod 0600 (Edge-Only)
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: Bound Certificates & Pre-Flight */}
              {activeTab === 'discovery' && (
                <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Bound Certificates &amp; Pre-Flight Checks
                        </h3>
                        <p className="text-xs text-slate-500">
                          Certificates assigned to {gateway?.name || 'Edge Gateway'} with expiry and algorithm status.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={preflightTargetType}
                          onChange={(e) => setPreflightTargetType(e.target.value as 'NGINX' | 'APACHE')}
                          className="px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700"
                        >
                          <option value="NGINX">NGINX</option>
                          <option value="APACHE">Apache</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleRunPreflight()}
                          disabled={isRunningPreflight || !preflightDomain.trim()}
                          className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isRunningPreflight ? 'Checking...' : 'Run Pre-Flight Check'}
                        </button>
                      </div>
                    </div>

                    {filteredCerts.length === 0 ? (
                      <div className="p-10 text-center rounded-2xl border border-dashed border-slate-200 text-xs text-slate-400">
                        No certificates bound to this gateway yet.
                      </div>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold">
                            <tr>
                              <th className="py-3 px-4">Domain</th>
                              <th className="py-3 px-4">Issuer</th>
                              <th className="py-3 px-4">Algorithm</th>
                              <th className="py-3 px-4">Expires</th>
                              <th className="py-3 px-4">Days Left</th>
                              <th className="py-3 px-4">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredCerts.map((cert) => (
                              <tr key={cert.id} className="hover:bg-slate-50/70">
                                <td className="py-3 px-4 font-bold text-slate-900">{cert.domain}</td>
                                <td className="py-3 px-4 text-slate-600">{cert.issuer}</td>
                                <td className="py-3 px-4 font-mono text-slate-500">{cert.keyAlgorithm}</td>
                                <td className="py-3 px-4 text-slate-600">
                                  {cert.notAfter ? new Date(cert.notAfter).toLocaleDateString() : '—'}
                                </td>
                                <td className="py-3 px-4 font-bold text-slate-700">
                                  {typeof cert.daysRemaining === 'number' ? `${cert.daysRemaining}d` : '—'}
                                </td>
                                <td className="py-3 px-4">
                                  <StatusBadge
                                    variant={cert.status === 'ACTIVE' ? 'healthy' : 'warning'}
                                    label={cert.status}
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
          )}

                  {/* TAB 4: Import Paid CA Cert (Inline Form) */}
                  {activeTab === 'ca-import' && (
                        <div className="bg-white rounded-[28px] soft-card p-6 space-y-5">
                          <div>
                            <h3 className="text-base font-extrabold text-slate-900">
                              Import External / Paid CA Certificate
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Register a third-party signed certificate (DigiCert, Sectigo, Entrust) onto{' '}
                              <strong>{gateway?.name || 'Edge Gateway'}</strong>. Private keys stay inside your VPC.
                            </p>
                          </div>

                          {importError && (
                            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                              <AlertCircle className="h-4 w-4 shrink-0" />
                              <span>{importError}</span>
                            </div>
                          )}

                          <form onSubmit={handleImportExternalCert} className="space-y-4 max-w-2xl">
                            <div>
                              <label className="text-[11px] font-bold text-slate-700 block mb-1.5">
                                1. Upload Certificate File (`.pem` / `.crt` / `.cer`) or Paste Below <span className="text-rose-500">*</span>
                              </label>
                              <label
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  handleCertFileUpload(e.dataTransfer.files?.[0]);
                                }}
                                className="flex flex-col items-center justify-center gap-1.5 p-5 rounded-2xl border-2 border-dashed border-slate-200 hover:border-blue-400 bg-slate-50/70 hover:bg-blue-50/30 transition-colors cursor-pointer text-center"
                              >
                                <Upload className="h-5 w-5 text-blue-600" />
                                <span className="text-xs font-bold text-slate-700">
                                  Click to upload or drag &amp; drop `.crt` / `.pem` file
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  CN, SANs, Issuer, Expiry, and SHA-256 are parsed automatically in your browser
                                </span>
                                <input
                                  type="file"
                                  accept=".pem,.crt,.cer,application/x-x509-ca-cert,application/pkix-cert"
                                  className="hidden"
                                  onChange={(e) => handleCertFileUpload(e.target.files?.[0])}
                                />
                              </label>
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700 block">
                                Public Certificate PEM <span className="text-rose-500">*</span>
                              </label>
                              <textarea
                                rows={5}
                                required
                                value={importCert}
                                onChange={(e) => handlePemInput(e.target.value)}
                                placeholder="-----BEGIN CERTIFICATE-----&#10;...&#10;-----END CERTIFICATE-----"
                                className="w-full mt-1 px-3 py-2 text-xs rounded-xl border border-slate-200 font-mono bg-white"
                              />
                            </div>

                            {parsedCertInfo && (
                              <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2 text-xs">
                                <div className="flex items-center justify-between">
                                  <span className="font-extrabold text-emerald-800">
                                    X.509 Certificate Parsed Automatically
                                  </span>
                                  {parsedCertInfo.notAfter && (
                                    <span className="px-2 py-0.5 rounded-lg bg-white text-emerald-700 font-bold border border-emerald-200 text-[11px]">
                                      Expires: {new Date(parsedCertInfo.notAfter).toLocaleDateString()}
                                    </span>
                                  )}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-700">
                                  <div>
                                    <span className="text-slate-400 font-semibold">SANs: </span>
                                    <span className="font-mono font-bold">
                                      {parsedCertInfo.sans.length > 0 ? parsedCertInfo.sans.join(', ') : '—'}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400 font-semibold">SHA-256: </span>
                                    <span className="font-mono truncate inline-block max-w-[200px] align-bottom">
                                      {parsedCertInfo.sha256 || '—'}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div>
                                <label className="text-[11px] font-bold text-slate-700 block">
                                  Domain (CN / Primary SAN) <span className="text-rose-500">*</span>
                                </label>
                                <input
                                  type="text"
                                  required
                                  value={importDomain}
                                  onChange={(e) => setImportDomain(e.target.value)}
                                  placeholder="api.yourdomain.com"
                                  className="w-full mt-1 px-3 py-2 text-xs rounded-xl border border-slate-200 font-mono bg-white"
                                />
                              </div>
                              <div>
                                <label className="text-[11px] font-bold text-slate-700 block">
                                  Certificate Authority / Issuer
                                </label>
                                <input
                                  type="text"
                                  value={importIssuer}
                                  onChange={(e) => setImportIssuer(e.target.value)}
                                  placeholder="Auto-filled from PEM (e.g. DigiCert)"
                                  className="w-full mt-1 px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-slate-700 block">
                                Edge Local Private Key Path (Stays on Gateway Disk)
                              </label>
                              <input
                                type="text"
                                value={importKeyPath}
                                onChange={(e) => setImportKeyPath(e.target.value)}
                                placeholder="/etc/clm-gateway/ssl/api.yourdomain.com.key"
                                className="w-full mt-1 px-3 py-2 text-xs rounded-xl border border-slate-200 font-mono bg-slate-50"
                              />
                              <p className="text-[11px] text-slate-400 mt-1">
                                Private keys never leave {gateway?.name || 'your gateway'}. Ensure the `.key` file exists at this path with `chmod 0600`.
                              </p>
                            </div>

                        <div className="flex items-center gap-3">
                          <button
                            type="submit"
                            disabled={isImporting}
                            className="primary-gradient-btn px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            <span>{isImporting ? 'Registering...' : 'Register & Bind Certificate'}</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  )}

                  {/* TAB 5: Command Execution */}
                  {activeTab === 'commands' && (
                    <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Gateway Command &amp; Audit Execution Log
                        </h3>
                        <p className="text-xs text-slate-500">
                          Real audit trail from PostgreSQL for gateway enrollment, upgrades, and certificate operations.
                        </p>
                      </div>

                      {auditLogs.length === 0 ? (
                        <div className="p-10 text-center rounded-2xl border border-dashed border-slate-200 text-xs text-slate-400">
                          No command logs recorded for this gateway yet.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden text-xs">
                          {auditLogs.slice(0, 25).map((log) => {
                            const logTime = log.timestamp || log.createdAt;
                            const targetLabel =
                              log.metadata?.domain || log.metadata?.name || log.metadata?.targetType || '';
                            return (
                              <div key={log.id} className="p-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70">
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 font-mono">{log.action}</div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    Actor: {log.actorEmail || log.actorType} &bull; Resource: {log.resourceType}
                                    {targetLabel ? ` (${targetLabel})` : ''}
                                  </div>
                                </div>
                                <span className="text-[11px] font-mono text-slate-500 shrink-0">
                                  {logTime ? new Date(logTime).toLocaleString() : '—'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 6: Edge RBAC & SSO */}
                  {activeTab === 'local-rbac' && (
                    <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-base font-extrabold text-slate-900">
                            Verified Edge SSO Session &amp; RBAC
                          </h3>
                          <p className="text-xs text-slate-500">
                            Cryptographically verified by CLM Backend (`/auth/sso/verify-gateway-token`).
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          <span>End Edge Session</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-100">
                          <div className="text-[11px] text-slate-500">Authenticated User</div>
                          <div className="font-bold text-slate-900 mt-0.5">{session.user.email}</div>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-100">
                          <div className="text-[11px] text-slate-500">RBAC Role</div>
                          <div className="font-mono font-bold text-blue-700 mt-0.5">{session.user.role}</div>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-100">
                          <div className="text-[11px] text-slate-500">Isolation Boundary</div>
                          <div className="font-bold text-emerald-700 mt-0.5">Tenant RLS Enforced</div>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-100">
                          <div className="text-[11px] text-slate-500">Scoped Gateway</div>
                          <div className="font-bold text-slate-900 mt-0.5 truncate">
                            {gateway?.name || 'Edge Gateway'}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
    </main>
        </div>
        );
}
