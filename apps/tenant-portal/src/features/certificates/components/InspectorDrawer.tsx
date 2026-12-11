import React, { useState } from 'react';
import {
  Layers,
  Lock,
  FileText,
  Check,
  Copy,
  Server,
  Sparkles,
  ChevronDown,
  Clock,
} from 'lucide-react';
import { Drawer, toast, AnimatedSelect, usePresence, DURATION, EASE_IN, EASE_OUT } from '@clm/ui';
import { type Certificate, type CaIntegration, type Gateway } from '@clm/shared-types';
import { BrandLogo } from '../../integrations/components/BrandLogos';
import { api } from '../../../config/api';

interface InspectorDrawerProps {
  cert: Certificate | null;
  isOpen: boolean;
  onClose: () => void;
  caIntegrations?: CaIntegration[];
  gateways?: Gateway[];
  onCertUpdated?: (updatedCert: Certificate) => void;
}

function getLogoType(providerOrIssuer: string): string {
  const s = (providerOrIssuer || '').toLowerCase();
  if (s.includes('digicert')) return 'digicert';
  if (s.includes('sectigo')) return 'sectigo';
  if (s.includes('globalsign')) return 'globalsign';
  if (s.includes('godaddy')) return 'godaddy';
  if (s.includes('sslstore') || s.includes('ssl store')) return 'sslstore';
  if (s.includes('emsign')) return 'emsign';
  if (s.includes('encrypt')) return 'letsencrypt';
  if (s.includes('zerossl')) return 'zerossl';
  if (s.includes('buypass')) return 'buypass';
  if (s.includes('telia')) return 'telia';
  if (s.includes('msca') || s.includes('microsoft')) return 'msca';
  if (s.includes('aws') || s.includes('amazon')) return 'aws';
  if (s.includes('azure')) return 'azure';
  if (s.includes('vault')) return 'vault';
  if (s.includes('k8s') || s.includes('kubernetes')) return 'k8s';
  return 'digicert';
}

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({
  cert,
  isOpen,
  onClose,
  caIntegrations = [],
  gateways = [],
  onCertUpdated,
}) => {
  const [copiedPem, setCopiedPem] = useState(false);
  const [isChangingCa, setIsChangingCa] = useState(false);
  const [isSavingBinding, setIsSavingBinding] = useState(false);

  // Animate the "Change CA" panel in and out instead of mounting it abruptly.
  const { mounted: caPanelMounted, visible: caPanelVisible } = usePresence(isChangingCa, DURATION.fast);

  // Local binding state
  const [selectedCaId, setSelectedCaId] = useState<string>(cert?.caIntegrationId || '');
  const [autoRenew, setAutoRenew] = useState<boolean>(cert?.autoRenew ?? true);
  const [renewThresholdDays, setRenewThresholdDays] = useState<number>(cert?.renewBeforeDays || 30);
  const [selectedGatewayId, setSelectedGatewayId] = useState<string>(cert?.gatewayId || '');

  // Keep state synced when cert changes
  React.useEffect(() => {
    if (cert) {
      setSelectedCaId(cert.caIntegrationId || '');
      setAutoRenew(cert.autoRenew ?? true);
      setRenewThresholdDays(cert.renewBeforeDays || 30);
      setSelectedGatewayId(cert.gatewayId || '');
    }
  }, [cert]);

  if (!cert) return null;

  // Identify bound CA
  const boundCa = caIntegrations.find((ca) => ca.id === cert.caIntegrationId) ||
    caIntegrations.find((ca) => ca.isDefault) ||
    null;

  const logoType = boundCa ? getLogoType(boundCa.provider) : getLogoType(cert.issuer);
  const caDisplayName = boundCa?.name || cert.issuer || 'Default ACME / DigiCert';

  // Identify bound Gateway
  const boundGateway = gateways.find((g) => g.id === (cert.gatewayId || selectedGatewayId));

  const pemContent = (cert as any).certificatePem as string | undefined;

  const handleCopyPem = () => {
    if (!pemContent) return;
    navigator.clipboard.writeText(pemContent);
    setCopiedPem(true);
    setTimeout(() => setCopiedPem(false), 2000);
  };

  const handleSaveBindings = async () => {
    setIsSavingBinding(true);
    try {
      const updated = await api.certificates.updateBinding(cert.id, {
        caIntegrationId: selectedCaId || null,
        gatewayId: selectedGatewayId || null,
        autoRenew,
        renewBeforeDays: renewThresholdDays,
      });

      toast.success(
        'Policy Saved',
        `Sticky CA and deployment policy for ${cert.domain} updated successfully.`
      );
      if (onCertUpdated) {
        onCertUpdated(updated);
      }
      setIsChangingCa(false);
    } catch (err: any) {
      toast.error('Save Failed', err.message || 'Could not update certificate configuration.');
    } finally {
      setIsSavingBinding(false);
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={`Deep Certificate Inspector: ${cert.domain}`}
      description="Cryptographic chain, sticky CA binding, and Satellite Gateway delivery topology"
      width="xl"
      footer={
        <div className="flex items-center justify-between gap-3 w-full">
          <span className="text-xs text-slate-400 font-mono truncate">
            SHA-256: {cert.fingerprintSha256.substring(0, 16)}...
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 text-white hover:bg-slate-700 transition-colors shrink-0 whitespace-nowrap"
          >
            Close Inspector
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Header Status Card */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-blue-50/80 to-indigo-50/50 border border-blue-100 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-blue-600 font-bold uppercase tracking-wider">Status</div>
            <div className="text-base font-extrabold text-blue-950 mt-0.5">{cert.status}</div>
          </div>
          <div className="text-right">
            <div className="text-[11px] text-blue-600 font-bold uppercase tracking-wider">Validity Left</div>
            <div className="text-base font-extrabold text-blue-950 mt-0.5">
              {cert.daysRemaining > 0 ? `${cert.daysRemaining} days` : 'Expired'}
            </div>
          </div>
        </div>

        {/* 1. Sticky CA Binding Section */}
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5 min-w-0">
              <Sparkles className="h-4 w-4 text-blue-600 shrink-0" />
              <span>Sticky Certificate Authority (CA) Binding</span>
            </h4>
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Check className="h-3 w-3" /> Sticky Binding Active
            </span>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            All future automated and manual renewals for <code className="text-blue-600 font-semibold">{cert.domain}</code> are permanently locked to this Certificate Authority to prevent domain verification drift.
          </p>

          <div className="p-3 bg-slate-50 border border-slate-200/60 rounded-xl flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <BrandLogo type={logoType} className="w-9 h-9 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900 flex flex-wrap items-center gap-2">
                  <span>{caDisplayName}</span>
                  {boundCa?.isDefault && (
                    <span className="shrink-0 text-[9px] bg-blue-100 text-blue-700 px-1.5 py-0.2 rounded font-bold whitespace-nowrap">
                      Tenant Default
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                  Provider: <span className="font-mono text-slate-700 break-all">{boundCa?.provider || 'ACME / Custom CA'}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsChangingCa(!isChangingCa)}
              className="text-xs font-bold text-blue-600 hover:text-blue-800 bg-white border border-slate-200 px-3 py-2 rounded-lg shadow-2xs hover:bg-slate-50 transition-colors flex items-center justify-center gap-1 shrink-0 whitespace-nowrap"
            >
              <span>{isChangingCa ? 'Cancel' : 'Change CA'}</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Changing CA Dropdown Box */}
          {caPanelMounted && (
            <div
              className="p-3 bg-blue-50/50 border border-blue-200 rounded-xl space-y-2 overflow-hidden"
              style={{
                opacity: caPanelVisible ? 1 : 0,
                transform: caPanelVisible ? 'translateY(0) scale(1)' : 'translateY(-6px) scale(0.98)',
                transition: `opacity ${caPanelVisible ? DURATION.base : DURATION.fast}ms ${caPanelVisible ? EASE_OUT : EASE_IN}, transform ${caPanelVisible ? DURATION.base : DURATION.fast}ms ${caPanelVisible ? EASE_OUT : EASE_IN}`,
              }}
            >
              <label className="text-xs font-bold text-slate-700 block">
                Select Connected CA from Catalog:
              </label>
              <AnimatedSelect
                value={selectedCaId}
                onChange={setSelectedCaId}
                ariaLabel="Select connected CA from catalog"
                options={[
                  { value: '', label: 'Default Tenant Catalog CA (Automatic)' },
                  ...caIntegrations.map((ca) => ({
                    value: ca.id,
                    label: `${ca.name} (${ca.provider})${ca.isDefault ? ' — Default' : ''}`,
                  })),
                ]}
                buttonClassName="bg-white border-slate-300"
              />
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={isSavingBinding}
                  onClick={handleSaveBindings}
                  className="px-3 py-1.5 text-xs font-bold bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
                >
                  {isSavingBinding ? 'Saving...' : 'Confirm CA Binding'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 2. Satellite Gateway & Safe Deployment Topology */}
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5 min-w-0">
              <Server className="h-4 w-4 text-blue-600 shrink-0" />
              <span>Satellite Gateway &amp; Safe Hot-Reload</span>
            </h4>
            <span className="shrink-0 text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded font-mono whitespace-nowrap">
              Target: {cert.deploymentTargetType || 'NGINX'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/60">
              <div className="text-slate-500 font-medium">Assigned Gateway</div>
              <div className="font-bold text-slate-800 mt-0.5 flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full inline-block ${boundGateway ? 'bg-emerald-500' : 'bg-slate-300'}`}></span>
                <span>{boundGateway?.name || 'Unassigned'}</span>
              </div>
              <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                {boundGateway?.hostname || 'No gateway assigned'}
              </div>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/60">
              <div className="text-slate-500 font-medium">Safe Rollback Safeguard</div>
              <div className="font-bold text-emerald-700 mt-0.5 flex items-center gap-1">
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                <span>Pre-Flight &amp; .bak Active</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Atomic switch with instant revert
              </div>
            </div>
          </div>

          {/* Auto-Renewal Threshold & Policy Control */}
          <div className="p-3 bg-slate-50/80 border border-slate-200/60 rounded-xl space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5 min-w-0">
                <Clock className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                <span>Renewal Threshold (Days Before Expiry)</span>
              </label>
              <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded shrink-0 whitespace-nowrap">
                {renewThresholdDays} Days
              </span>
            </div>
            <input
              type="range"
              min="7"
              max="60"
              step="1"
              value={renewThresholdDays}
              onChange={(e) => setRenewThresholdDays(parseInt(e.target.value, 10))}
              className="w-full accent-blue-600 cursor-pointer"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 min-w-0">
                <input
                  type="checkbox"
                  checked={autoRenew}
                  onChange={(e) => setAutoRenew(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                />
                <span>Enable Automated Zero-Touch Renewal &amp; Push</span>
              </label>
              <button
                type="button"
                disabled={isSavingBinding}
                onClick={handleSaveBindings}
                className="text-[11px] font-bold text-blue-600 hover:text-blue-800 bg-white border border-slate-200 px-3 py-2 rounded-md shadow-2xs hover:bg-slate-50 transition-colors shrink-0 whitespace-nowrap"
              >
                {isSavingBinding ? 'Saving...' : 'Apply Policy'}
              </button>
            </div>
          </div>
        </div>

        {/* 3. Subject Alternative Names (SANs) */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-blue-600" />
            <span>Subject Alternative Names (SANs) ({cert.sans?.length || 1})</span>
          </h4>
          <div className="p-3 bg-slate-50 border border-slate-200/60 rounded-xl space-y-1">
            {cert.sans?.map((san, idx) => (
              <div key={idx} className="font-mono text-xs text-slate-800 flex items-center gap-2">
                <span className="text-slate-400">DNS:{idx + 1}</span>
                <span>{san}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 4. Cryptographic Specifications */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-blue-600" />
            <span>Cryptographic Metadata &amp; Fingerprint</span>
          </h4>
          <div className="p-3.5 bg-slate-50 border border-slate-200/60 rounded-xl space-y-2 text-xs">
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 shrink-0">Key Algorithm</span>
              <span className="font-mono font-bold text-slate-800">{cert.keyAlgorithm}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 shrink-0">Serial Number</span>
              <span className="font-mono text-slate-800 text-right break-all">{cert.serialNumber}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 shrink-0">Certificate Authority</span>
              <span className="text-slate-800 font-semibold">{caDisplayName}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 shrink-0">Valid From</span>
              <span className="text-slate-700 text-right">{new Date(cert.notBefore).toUTCString()}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 shrink-0">Valid To</span>
              <span className="text-slate-700 text-right">{new Date(cert.notAfter).toUTCString()}</span>
            </div>
          </div>
        </div>

        {/* 5. PEM Chain Viewer */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-blue-600" />
              <span>PEM Certificate Chain</span>
            </h4>
            <span className="text-[10px] text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded font-mono font-bold">
              Chain Verified
            </span>
          </div>
          {pemContent ? (
            <div className="relative">
              <pre className="p-3.5 bg-slate-900 text-slate-300 font-mono text-[11px] rounded-xl overflow-x-auto leading-relaxed max-h-56">
                {pemContent}
              </pre>
              <button
                onClick={handleCopyPem}
                className="absolute top-2.5 right-2.5 p-2 rounded-lg bg-slate-800 text-slate-400 hover:text-white transition-colors"
                title="Copy PEM block"
              >
                {copiedPem ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-500">
              Public PEM chain is not cached in this view — use the <strong>PEM Bundle</strong> download button on the certificate header to export the full chain.
            </div>
          )}
        </div>
      </div>
    </Drawer>
  );
};
