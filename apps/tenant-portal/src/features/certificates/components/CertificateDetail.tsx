import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Server,
  Lock,
  Download,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  CheckCircle2,
  Cloud,
  Eye,
  Copy,
  Check,
  AlertTriangle,
} from 'lucide-react';
import {
  CertStatus,
  CertificateTrackingMode,
  COVERAGE_LEVEL_LABELS,
  type Certificate,
  type Gateway,
  type CloudAccount,
  type CaIntegration,
  type CertificateRequestDetail,
  type CoverageChecklist,
} from '@clm/shared-types';
import { StatusBadge, InfoBubble, toast } from '@clm/ui';
import { useAuth } from '../../../context/AuthContext';
import { api } from '../../../config/api';
import { SetupChecklist } from './SetupChecklist';
import { CoverageBadge, coverageSummary, renewalSummary } from './CoverageBadge';
import { Role } from '@clm/shared-types';

const ManualDnsChallengeCard: React.FC<{
  cert: Certificate;
  onVerified: (updated: Certificate) => void;
}> = ({ cert, onVerified }) => {
  const [challenge, setChallenge] = useState<{ host: string; type: string; value: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadChallenge = async () => {
      try {
        const resp = await api.http.raw(`certificates/${cert.id}/manual-dns-challenge`);
        if (resp.ok && !cancelled) {
          const data = await resp.json();
          setChallenge(data);
        }
      } catch {
        // ignore fetch errors
      }
    };
    loadChallenge();
    return () => {
      cancelled = true;
    };
  }, [cert.id]);

  const handleVerify = async () => {
    setIsVerifying(true);
    try {
      const resp = await api.http.raw(`certificates/${cert.id}/verify-manual-dns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.message || 'DNS verification check failed');
      }
      if (data.verified && data.certificate) {
        toast.success('DNS Verified', data.message || 'Certificate is now ACTIVE.');
        onVerified(data.certificate);
      } else {
        toast.info('DNS Record Not Found Yet', data.message || 'Please wait for DNS propagation and try again.');
      }
    } catch (err: any) {
      toast.error('Verification Error', err.message || 'Could not verify DNS TXT record.');
    } finally {
      setIsVerifying(false);
    }
  };

  if (!challenge) return null;

  return (
    <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 space-y-3 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-amber-900 font-extrabold">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          <span>Validation Pending — Add Manual DNS TXT Record</span>
        </div>
        <button
          type="button"
          onClick={handleVerify}
          disabled={isVerifying}
          className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isVerifying ? 'animate-spin' : ''}`} />
          <span>{isVerifying ? 'Checking DNS...' : 'Verify DNS & Activate'}</span>
        </button>
      </div>
      <p className="text-[11px] text-amber-800">
        Add this TXT record in your DNS registrar (GoDaddy, Namecheap, Route53, etc.), wait 1–2 minutes for propagation, and click <strong>Verify DNS &amp; Activate</strong>.
      </p>
      <div className="p-3 bg-slate-900 text-slate-200 font-mono text-[11px] rounded-xl space-y-1 relative">
        <div><span className="text-slate-400">Type:</span> <span className="text-emerald-400 font-bold">{challenge.type}</span></div>
        <div><span className="text-slate-400">Host:</span> <span className="text-white font-bold">{challenge.host}</span></div>
        <div className="pr-16 truncate"><span className="text-slate-400">Value:</span> <span className="text-amber-300 font-bold">{challenge.value}</span></div>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(challenge.value);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
            toast.success('TXT Value Copied', 'Paste into your DNS TXT record.');
          }}
          className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
    </div>
  );
};

interface CertificateDetailProps {
  selectedCert: Certificate | null;
  gateways: Gateway[];
  cloudAccounts: CloudAccount[];
  caIntegrations?: CaIntegration[];
  isReprobingCertId: string | null;
  onDownloadPem: (cert: Certificate) => void;
  onReprobe: (certId: string) => void;
  onRenew: (cert: Certificate) => void;
  onOpenDeploy: (cert: Certificate) => void;
  onOpenRevoke: (cert: Certificate) => void;
  onDelete: (id: string, domain: string) => void;
  onOpenInspector: () => void;
  onCertUpdated?: (updated: Certificate) => void;
}

export const CertificateDetail: React.FC<CertificateDetailProps> = ({
  selectedCert,
  gateways,
  cloudAccounts,
  caIntegrations = [],
  isReprobingCertId,
  onDownloadPem,
  onReprobe,
  onRenew,
  onOpenDeploy,
  onOpenRevoke,
  onDelete,
  onOpenInspector,
  onCertUpdated,
}) => {
  // Certificates made through Requests & Approvals live on substations; the request knows where.
  const [managed, setManaged] = useState<CertificateRequestDetail | null>(null);
  const [renewing, setRenewing] = useState(false);
  const certId = selectedCert?.id;
  useEffect(() => {
    setManaged(null);
    if (!certId) return;
    let alive = true;
    api.workflow
      .listRequests()
      .then((list) => {
        const r = list.find((x) => x.certificateId === certId && x.status !== 'CANCELLED' && x.status !== 'REJECTED');
        return r ? api.workflow.getRequest(r.id) : null;
      })
      .then((d) => alive && setManaged(d))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [certId]);

  const [checklist, setChecklist] = useState<CoverageChecklist | null>(null);
  const certVersion = selectedCert?.updatedAt;
  useEffect(() => {
    setChecklist(null);
    if (!certId) return;
    let alive = true;
    api.workflow
      .certificateChecklist(certId)
      .then((c) => alive && setChecklist(c))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [certId, certVersion]);

  if (!selectedCert) {
    return (
      <div className="bg-white rounded-[28px] soft-card p-12 text-center text-slate-400 text-sm">
        Select a certificate from the left column to view its details.
      </div>
    );
  }

  const { can, isRole } = useAuth();

  const isRevoked = selectedCert.status === CertStatus.REVOKED;
  const isPendingValidation = selectedCert.status === CertStatus.PENDING_VALIDATION;
  const isCritical =
    !isRevoked &&
    !isPendingValidation &&
    (selectedCert.status === CertStatus.EXPIRED || (selectedCert.daysRemaining ?? Infinity) <= 7);
  const isExpiring =
    !isRevoked &&
    (isPendingValidation ||
      selectedCert.status === CertStatus.EXPIRING_SOON ||
      ((selectedCert.daysRemaining ?? Infinity) <= 30 && (selectedCert.daysRemaining ?? Infinity) > 7));

  const linkedGateway = gateways.find((g) => g.id === selectedCert.gatewayId);
  const linkedCloudAccount = cloudAccounts.find((c) => c.id === selectedCert.cloudAccountId);
  const boundCa = caIntegrations.find((ca) => ca.id === selectedCert.caIntegrationId);
  const defaultCa = caIntegrations.find((ca) => ca.isDefault);
  const lowerDomain = selectedCert.domain.toLowerCase();
  const isInternalDomain =
    lowerDomain.endsWith('.internal') || lowerDomain.endsWith('.local') || lowerDomain === 'localhost';
  const isPrivateCaBound = boundCa && (boundCa.provider === 'VAULT' || boundCa.provider === 'AWS_PCA');
  const assignedCaLabel = isInternalDomain && !isPrivateCaBound
    ? 'CLM Internal Private CA (Auto)'
    : boundCa
      ? boundCa.name
      : defaultCa
        ? `${defaultCa.name} (Default)`
        : "Let's Encrypt (Default)";
  const displayIssuer =
    selectedCert.issuer === selectedCert.domain
      ? `Self-Signed (${selectedCert.issuer})`
      : selectedCert.issuer;

  const handleCopySha256 = () => {
    if (!selectedCert.fingerprintSha256) return;
    navigator.clipboard.writeText(selectedCert.fingerprintSha256);
    toast.info('Copied', 'SHA-256 fingerprint copied to clipboard.');
  };

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-11 w-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100 shadow-xs">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-extrabold text-[#0F172A] tracking-tight">
                {selectedCert.domain}
              </h3>
              <StatusBadge
                variant={isCritical ? 'critical' : isExpiring ? 'warning' : 'healthy'}
                label={selectedCert.status}
              />
            </div>
            <p className="text-xs text-slate-400 font-medium">
              SSL Certificate ({selectedCert.keyAlgorithm})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onDownloadPem(selectedCert)}
            className="h-8 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
            title="Download X.509 PEM certificate chain"
          >
            <Download className="h-3.5 w-3.5" />
            <span>PEM Bundle</span>
          </button>

            {!isRevoked && can('deploy') && selectedCert.trackingMode === CertificateTrackingMode.MONITORED && (
          <button
            type="button"
            onClick={() => onReprobe(selectedCert.id)}
            disabled={isReprobingCertId === selectedCert.id}
            className="h-8 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center gap-1.5 transition-colors border border-indigo-200 cursor-pointer disabled:opacity-50"
            title="Re-probe remote server to detect live certificate updates"
          >
            {isReprobingCertId === selectedCert.id ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-indigo-600" />
            ) : (
              <Radio className="h-3.5 w-3.5 text-indigo-600" />
            )}
            <span>Re-Probe Live</span>
          </button>
          )}

            {!isRevoked && !isPendingValidation && can('deploy') && !managed && selectedCert.trackingMode !== CertificateTrackingMode.MONITORED && (
          <button
            type="button"
            onClick={() => onOpenDeploy(selectedCert)}
            className="h-8 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold flex items-center gap-1.5 transition-colors border border-emerald-200 cursor-pointer"
            title="Push certificate to in-VPC Satellite Gateway or Web Server"
          >
            <Send className="h-3.5 w-3.5 text-emerald-600" />
            <span>Deploy</span>
          </button>
          )}

            {!isRevoked && can('revoke') && (
          <button
            type="button"
            onClick={() => onOpenRevoke(selectedCert)}
            className="h-8 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 text-xs font-bold flex items-center gap-1.5 transition-colors border border-amber-200 cursor-pointer"
            title="Revoke certificate with RFC 5280 compliance reason"
          >
            <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
            <span>Revoke</span>
          </button>
          )}

          {isRole(Role.SUPER_ADMIN, Role.TENANT_ADMIN) && (
            <button
              type="button"
              onClick={() => onDelete(selectedCert.id, selectedCert.domain)}
              className="h-8 w-8 rounded-xl hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center transition-colors cursor-pointer"
              title="Delete certificate from inventory"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* What CertFlow does with this certificate */}
      {selectedCert.coverage && (
        <div className="space-y-1.5" data-testid="coverage-summary">
          <div className="flex flex-wrap items-center gap-1.5">
            <CoverageBadge coverage={selectedCert.coverage} size="md" />
          </div>
          <p className="text-xs text-slate-600 font-medium">{coverageSummary(selectedCert.coverage)}</p>
        </div>
      )}
      {checklist?.level && (
        <SetupChecklist checklist={checklist} emptyText="Nothing to set up. CertFlow watches the expiry date and sends alerts." />
      )}

      {isRevoked && selectedCert.caRevocationStatus && selectedCert.caRevocationStatus !== 'NOT_ISSUED' && (
        <div
          role="status"
          className={`p-3.5 rounded-2xl border text-xs ${selectedCert.caRevocationStatus === 'PUBLISHED'
              ? 'bg-emerald-50 border-emerald-100 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
        >
          <p className="font-bold">
            {selectedCert.caRevocationStatus === 'PUBLISHED' ? 'Revocation published' : 'Action needed at the certificate authority'}
          </p>
          <p className="mt-0.5">{selectedCert.caRevocationDetail}</p>
        </div>
      )}

      {/* 4 Summary Stat Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div
              className={`p-3.5 rounded-2xl border ${isRevoked || isCritical
                  ? 'bg-rose-50/60 border-rose-100'
                  : isExpiring
                    ? 'bg-amber-50/60 border-amber-100'
                    : 'bg-emerald-50/60 border-emerald-100'
                }`}
            >
              <div
                className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 ${isRevoked || isCritical
                    ? 'text-rose-500'
                    : isExpiring
                      ? 'text-amber-600'
                      : 'text-emerald-600'
                  }`}
              >
                <span>Days Remaining</span>
                <InfoBubble content="Countdown until this X.509 certificate expires. Automated renewal triggers when <= 30 days." />
              </div>
                <div
                  className={`text-xl font-extrabold mt-1 ${isRevoked || isCritical
                      ? 'text-rose-600'
                      : isExpiring
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                >
                  {isRevoked
                    ? 'Revoked'
                    : selectedCert.daysRemaining === null
                      ? 'Not issued yet'
                      : selectedCert.daysRemaining > 0
                      ? `${selectedCert.daysRemaining} days`
                      : 'Expired'}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-blue-50/60 border border-blue-100">
                <div className="text-[11px] font-bold text-blue-600 uppercase tracking-wider flex items-center gap-1">
                  <span>Expiry Date</span>
                  <InfoBubble content="Exact notAfter timestamp extracted from the X.509 certificate body." />
                </div>
                <div className="text-xs font-extrabold text-blue-900 mt-1.5 truncate">
                  {(selectedCert.notAfter ? new Date(selectedCert.notAfter).toLocaleDateString() : 'Not issued yet')}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-100">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                  <span>Issuer</span>
                  <InfoBubble content="The Certificate Authority (CA) that cryptographically signed and sealed this public key." />
                </div>
                <div className="text-xs font-bold text-slate-800 mt-1.5 truncate" title={displayIssuer}>
                  {displayIssuer}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-indigo-50/60 border border-indigo-100">
                <div className="text-[11px] font-bold text-indigo-600 uppercase tracking-wider flex items-center gap-1">
                  <span>Algorithm</span>
                  <InfoBubble content="Public key cryptography standard used (RSA 2048/4096 or ECDSA P-256)." />
                </div>
                <div className="text-xs font-bold text-indigo-900 mt-1.5 truncate">
                  {selectedCert.keyAlgorithm}
                </div>
              </div>
            </div>

            {/* Post-Submit Manual DNS Validation Pending Banner */}
            {isPendingValidation && (
              <ManualDnsChallengeCard
                cert={selectedCert}
                onVerified={(updated) => onCertUpdated?.(updated)}
              />
            )}

            {/* Monitored Domain Notice Banner */}
            {selectedCert.trackingMode === CertificateTrackingMode.MONITORED && (
              <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 flex items-start gap-2.5 text-xs text-indigo-950">
                <Radio className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-extrabold">External Monitored Domain:</span> This certificate is
                  hosted on an external origin provider (e.g. Vercel, GitHub, Cloudflare). CLM tracks
                  remaining days and alerts on expiration. Click <strong>Re-Probe Live</strong> anytime to
                  read latest changes directly from port 443.
                </div>
              </div>
            )}

            {/* Technical Certificate Details Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Deployment Targets Box */}
              <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-100 space-y-3">
                <div className="flex items-center justify-between text-xs font-extrabold text-[#0F172A]">
                  <div className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-blue-600" />
                    <span>Live Deployment Target</span>
                  </div>
                  <InfoBubble content="The verified in-VPC daemon or cloud zone where this certificate is actively deployed and serving traffic." />
                </div>

                <div className="space-y-2 text-xs">
                  {selectedCert.trackingMode === CertificateTrackingMode.MONITORED ? (
                    <div className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-slate-100">
                      <div className="flex items-center gap-2">
                        <Radio className="h-4 w-4 text-indigo-600 shrink-0" />
                        <span className="font-semibold text-slate-800 truncate">
                          {selectedCert.domain}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-indigo-600 font-bold">
                        Port 443 (Live Edge)
                      </span>
                    </div>
                  ) : (
                    <>
                      {managed && managed.placements.map((p) => (
                        <div key={p.id} className="p-2.5 rounded-xl bg-white border border-slate-100 space-y-1" data-testid="managed-placement">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <CheckCircle2 className={`h-4 w-4 shrink-0 ${p.status === 'DEPLOYED' ? 'text-emerald-500' : 'text-slate-300'}`} />
                              <span className="font-semibold text-slate-800 truncate">{p.gatewayName || 'Substation'} · {p.profile}</span>
                            </div>
                            <span className={`text-[11px] font-bold ${p.status === 'DEPLOYED' ? 'text-emerald-600' : p.status === 'FAILED' ? 'text-rose-600' : 'text-amber-600'}`}>
                              {p.status === 'DEPLOYED' ? 'Installed' : p.status.replace(/_/g, ' ').toLowerCase()}
                            </span>
                          </div>
                          {p.installPaths && Object.values(p.installPaths).length > 0 && (
                            <div className="text-[11px] font-mono text-slate-500 break-all">{Object.values(p.installPaths).join('  ·  ')}</div>
                          )}
                        </div>
                      ))}
                      {managed && managed.placements.length === 0 && (
                        <p className="text-xs text-slate-600">CertFlow does not install this certificate. {selectedCert.hasRenewalCsr ? 'Download the PEM Bundle and put it on your server.' : selectedCert.trackingMode === CertificateTrackingMode.MANAGED_CLOUD ? 'Its key stays in the cloud account.' : 'It is only tracked.'}</p>
                      )}
                      {managed && (
                        <p className="text-[11px] text-slate-500">Managed through Requests &amp; Approvals. Follow installs and renewals there.</p>
                      )}
                      {!managed && linkedGateway && (
                        <div className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-slate-100">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                            <span className="font-semibold text-slate-800">
                              {linkedGateway.name}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-emerald-600 font-bold">
                            Enrolled (Active)
                          </span>
                        </div>
                      )}
                      {linkedCloudAccount && (
                        <div className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-slate-100">
                          <div className="flex items-center gap-2">
                            <Cloud className="h-4 w-4 text-blue-600 shrink-0" />
                            <span className="font-semibold text-slate-800">
                              {linkedCloudAccount.name}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-blue-600 font-bold">
                            DNS-01 Active
                          </span>
                        </div>
                      )}
                      {!managed && !linkedGateway && !linkedCloudAccount && (
                        <div className="p-3 bg-slate-50 border border-slate-200/60 rounded-xl text-xs text-slate-600 flex items-center justify-between">
                          <span>No gateway or cloud account linked yet.</span>
                          <button
                            type="button"
                            onClick={() => onOpenDeploy(selectedCert)}
                            className="text-[11px] font-bold text-blue-600 hover:text-blue-700 underline ml-2 cursor-pointer"
                          >
                            Deploy to Gateway
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Cryptographic Specifications Box */}
              <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-100 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-extrabold text-[#0F172A]">
                  <div className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-blue-600" />
                    <span>Cryptographic Specifications</span>
                  </div>
                  <InfoBubble content="Authentic X.509 RFC 5280 attributes extracted directly from the certificate and PostgreSQL ledger." />
                </div>

                <div className="text-xs space-y-2 font-medium">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400 flex items-center gap-1">
                      <span>SANs</span>
                      <InfoBubble content="Subject Alternative Names: all hostnames and wildcards secured under this single certificate." />
                    </span>
                    <span className="font-semibold text-slate-800 truncate max-w-[160px]">
                      {selectedCert.sans?.join(', ') || selectedCert.domain}
                    </span>
                  </div>

                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Coverage level</span>
                    <span className="font-bold text-slate-800">
                      {selectedCert.coverage ? COVERAGE_LEVEL_LABELS[selectedCert.coverage.level] : 'None (revoked)'}
                    </span>
                  </div>

                  <div className="flex justify-between items-center gap-2">
                    <span className="text-slate-400 shrink-0">Renewal</span>
                    <span className="font-semibold text-slate-800 text-right">{renewalSummary(selectedCert)}</span>
                  </div>

                  <div className="flex justify-between items-center gap-2">
                    <span className="text-slate-400 shrink-0">Renewal CA</span>
                    <span className="font-semibold text-slate-700 truncate max-w-[170px]" title={assignedCaLabel}>
                      {assignedCaLabel}
                    </span>
                  </div>

                  <div className="flex justify-between items-center gap-2">
                    <span className="text-slate-400 flex items-center gap-1 shrink-0">
                      <span>SHA-256</span>
                      <InfoBubble content="Cryptographic thumbprint of the DER-encoded certificate used for pinning and validation." />
                    </span>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="font-mono text-[11px] text-slate-600 truncate max-w-[140px]"
                        title={selectedCert.fingerprintSha256 || ''}
                      >
                        {selectedCert.fingerprintSha256 || 'N/A'}
                      </span>
                      {selectedCert.fingerprintSha256 && (
                        <button
                          type="button"
                          onClick={handleCopySha256}
                          className="p-1 rounded-md hover:bg-slate-200/70 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer shrink-0"
                          title="Copy SHA-256 fingerprint"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Primary Action Buttons */}
            <div className="flex items-center gap-3 pt-2">
              {selectedCert.trackingMode === CertificateTrackingMode.MONITORED ? (
                <button
                  type="button"
                  onClick={() => onReprobe(selectedCert.id)}
                  disabled={isReprobingCertId === selectedCert.id}
                  className="flex-1 py-3 rounded-2xl text-xs font-bold text-white bg-brand-gradient hover:from-indigo-700 hover:to-blue-700 transition-all flex items-center justify-center gap-2 shadow-md shadow-indigo-500/25 cursor-pointer disabled:opacity-50"
                >
                  {isReprobingCertId === selectedCert.id ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Radio className="h-4 w-4" />
                  )}
                  <span>Re-Probe Live Server (Sync Vercel / Origin TLS)</span>
                </button>
              ) : can('deploy') ? (
                <button
                  type="button"
                  disabled={renewing}
                  onClick={async () => {
                    if (!selectedCert.renewsByRequest) return onRenew(selectedCert);
                    // Request-managed certificates renew through the same safe flow: new key on the server, then install.
                    setRenewing(true);
                    try {
                      await api.workflow.renewNow(selectedCert.id);
                      toast.success('Renewal requested', 'Follow it under Requests & Approvals.');
                    } catch (e: any) {
                      toast.error('Could not start the renewal', e?.message || 'Try again.');
                    } finally {
                      setRenewing(false);
                    }
                  }}
                  className="primary-gradient-btn flex-1 py-3 rounded-2xl text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-blue-500/25 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${renewing ? 'animate-spin' : ''}`} />
                  <span>{isExpiring || isCritical ? 'Approve & Renew Certificate' : 'Renew Certificate'}</span>
                </button>
              ) : (
                <div className="flex-1 py-3 rounded-2xl text-xs font-semibold text-slate-500 bg-slate-50 border border-slate-200 flex items-center justify-center gap-2">
                  <Lock className="h-4 w-4 text-slate-400" />
                  <span>Read-Only Certificate View</span>
                </div>
              )}

              <button
                type="button"
                onClick={onOpenInspector}
                className="px-4 py-3 rounded-2xl bg-blue-50 border border-blue-200 hover:bg-blue-100 text-xs font-bold text-blue-700 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="h-4 w-4" />
                <span>Deep Inspector</span>
              </button>
            </div>
          </div>
          );
};
