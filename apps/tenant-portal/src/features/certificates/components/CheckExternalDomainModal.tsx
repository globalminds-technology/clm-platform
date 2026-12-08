import React, { useState } from 'react';
import { Globe, Search, ShieldCheck, AlertCircle, Loader2, CheckCircle2, KeyRound } from 'lucide-react';
import { Modal, StatusBadge, toast } from '@clm/ui';
import type { DomainInspectResult } from '@clm/api-client';
import { api } from '../../../config/api';

interface CheckExternalDomainModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDomainVerified?: () => void;
}

export const CheckExternalDomainModal: React.FC<CheckExternalDomainModalProps> = ({
  isOpen,
  onClose,
  onDomainVerified,
}) => {
  const [domainInput, setDomainInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DomainInspectResult | null>(null);

  // Ownership Proof State
  const [verifyMethod, setVerifyMethod] = useState<'DNS_TXT' | 'HTTP_01'>('DNS_TXT');
  const [challenge, setChallenge] = useState<any | null>(null);
  const [isStartingVerify, setIsStartingVerify] = useState(false);
  const [isCheckingVerify, setIsCheckingVerify] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<string | null>(null);

  const handleInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!domainInput.trim()) return;
    setIsLoading(true);
    setError(null);
    setChallenge(null);
    setVerifyFeedback(null);
    try {
      const data = await api.domains.inspect(domainInput.trim());
      setResult(data);
    } catch (err: any) {
      setError(err?.message || 'Could not inspect domain.');
      setResult(null);
    } finally {
      setIsLoading(false);
    }
  };

  const handleStartVerification = async () => {
    if (!result?.domain) return;
    setIsStartingVerify(true);
    setVerifyFeedback(null);
    try {
      const res = await api.domains.startVerification(result.domain, verifyMethod);
      setChallenge(res);
    } catch (err: any) {
      toast.error('Verification Init Failed', err?.message || 'Could not start domain verification.');
    } finally {
      setIsStartingVerify(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!result?.domain) return;
    setIsCheckingVerify(true);
    setVerifyFeedback(null);
    try {
      const res = await api.domains.checkVerification(result.domain);
      if (res.verified) {
        setChallenge((prev: any) => (prev ? { ...prev, status: 'VERIFIED' } : { status: 'VERIFIED' }));
        toast.success(
          'Domain Ownership Verified',
          res.importedCert
            ? `${result.domain} verified and added to permanent certificate monitoring.`
            : `${result.domain} ownership verified.`,
        );
        onDomainVerified?.();
      } else {
        setVerifyFeedback(res.message || 'Verification record not detected yet.');
      }
    } catch (err: any) {
      setVerifyFeedback(err?.message || 'Verification check failed.');
    } finally {
      setIsCheckingVerify(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="External Domain TLS & WHOIS Check">
      <div className="space-y-4">
        <p className="text-xs text-slate-500">
          Inspect live TLS certificate availability and public Domain WHOIS/RDAP registration details. To permanently monitor and manage an external domain, verify ownership below.
        </p>

        <form onSubmit={handleInspect} className="flex gap-2">
          <input
            type="text"
            required
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            placeholder="e.g. globalminds-tech.com"
            className="flex-1 px-3.5 py-2 text-xs rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-600"
          />
          <button
            type="submit"
            disabled={isLoading}
            className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            <span>{isLoading ? 'Checking...' : 'Inspect'}</span>
          </button>
        </form>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {result && (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
            {/* TLS Certificate Card */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  <span>Live TLS Certificate (Port 443)</span>
                </div>
                <StatusBadge
                  variant={result.tls.hasCertificate ? 'healthy' : 'critical'}
                  label={result.tls.hasCertificate ? 'ACTIVE CERT' : 'NO CERT'}
                />
              </div>
              {result.tls.hasCertificate ? (
                <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                  <div>
                    <span className="text-slate-400 block">Common Name</span>
                    <span className="font-mono font-bold text-slate-800">{result.tls.subjectCN || result.domain}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Issuer</span>
                    <span className="font-bold text-slate-800">{result.tls.issuer}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Expires</span>
                    <span className="font-mono text-slate-700">
                      {result.tls.notAfter ? new Date(result.tls.notAfter).toLocaleDateString() : '—'}
                      {typeof result.tls.daysRemaining === 'number' ? ` (${result.tls.daysRemaining}d)` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">SANs</span>
                    <span className="font-mono text-slate-700 truncate block">
                      {result.tls.sans.slice(0, 3).join(', ') || '—'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-rose-600 font-medium">
                  {result.tls.error || 'No TLS certificate found on port 443.'}
                </div>
              )}
            </div>

            {/* Domain WHOIS / RDAP Card */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <Globe className="h-4 w-4 text-emerald-600" />
                  <span>Domain WHOIS / RDAP Data</span>
                </div>
                <span className="text-[10px] font-mono text-slate-400">{result.whois.source || 'RDAP'}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                <div>
                  <span className="text-slate-400 block">Domain Name</span>
                  <span className="font-mono font-bold text-slate-800">{result.whois.domainName || result.domain}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Registrar</span>
                  <span className="font-bold text-slate-800">{result.whois.registrar || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Creation Date</span>
                  <span className="font-mono text-slate-700">
                    {result.whois.createdDate ? new Date(result.whois.createdDate).toLocaleDateString() : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Registry Expiry Date</span>
                  <span className="font-mono font-bold text-slate-800">
                    {result.whois.expiryDate ? new Date(result.whois.expiryDate).toLocaleDateString() : '—'}
                  </span>
                </div>
              </div>
              {result.whois.nameservers.length > 0 && (
                <div className="pt-1 border-t border-slate-200/70">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Name Servers</span>
                  <div className="text-[11px] font-mono text-slate-600 mt-0.5">
                    {result.whois.nameservers.join(', ')}
                  </div>
                </div>
              )}
            </div>

            {/* Ownership Proof Gate for Permanent Monitoring */}
            <div className="p-4 rounded-2xl bg-blue-50/50 border border-blue-200 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <KeyRound className="h-4 w-4 text-blue-600" />
                  <span>Permanent Monitoring (Ownership Proof Required)</span>
                </div>
                {challenge?.status === 'VERIFIED' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Verified
                  </span>
                )}
              </div>

              {challenge?.status === 'VERIFIED' ? (
                <div className="text-xs text-emerald-800 font-medium">
                  Ownership for <strong>{result.domain}</strong> is verified and active in your monitoring inventory.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={verifyMethod}
                      onChange={(e) => setVerifyMethod(e.target.value as 'DNS_TXT' | 'HTTP_01')}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
                    >
                      <option value="DNS_TXT">DNS TXT Record</option>
                      <option value="HTTP_01">HTTP-01 File Token</option>
                    </select>
                    <button
                      type="button"
                      disabled={isStartingVerify}
                      onClick={handleStartVerification}
                      className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      {isStartingVerify ? 'Generating...' : 'Generate Ownership Proof'}
                    </button>
                  </div>

                  {challenge?.instructions && (
                    <div className="p-3 rounded-xl bg-white border border-blue-200 text-[11px] space-y-1.5">
                      {challenge.instructions.type === 'DNS_TXT' ? (
                        <>
                          <div className="font-bold text-slate-800">Add this DNS TXT record:</div>
                          <div className="font-mono text-slate-600">
                            Host: <strong>{challenge.instructions.recordHost}</strong>
                          </div>
                          <div className="font-mono text-blue-700 break-all">
                            Value: <strong>{challenge.instructions.expectedValue}</strong>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="font-bold text-slate-800">Serve this token over HTTP:</div>
                          <div className="font-mono text-slate-600 break-all">
                            URL: <strong>{challenge.instructions.url}</strong>
                          </div>
                          <div className="font-mono text-blue-700 break-all">
                            Body: <strong>{challenge.instructions.expectedBody}</strong>
                          </div>
                        </>
                      )}

                      {verifyFeedback && (
                        <div className="text-rose-600 font-medium pt-1">{verifyFeedback}</div>
                      )}

                      <div className="pt-1.5">
                        <button
                          type="button"
                          disabled={isCheckingVerify}
                          onClick={handleCheckVerification}
                          className="primary-gradient-btn px-4 py-1.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
                        >
                          {isCheckingVerify ? 'Verifying...' : 'Verify Ownership & Add to Monitoring'}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
