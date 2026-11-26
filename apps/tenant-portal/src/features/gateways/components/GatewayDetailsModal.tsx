import React, { useEffect, useState } from 'react';
import {
  Shield,
  ExternalLink,
  Zap,
  Loader2,
  Cloud,
  CheckCircle2,
  Trash2,
  Activity,
  Cpu,
} from 'lucide-react';
import {
  GatewayStatus,
  type Gateway,
  type GatewayVersionRelease,
} from '@clm/shared-types';
import { Modal, StatusBadge, toast } from '@clm/ui';
import { api } from '../../../config/api';

interface GatewayDetailsModalProps {
  gateway: Gateway | null;
  isOpen: boolean;
  onClose: () => void;
  onViewCertificates: (gateway: Gateway) => void;
  onDeleteGateway: (gateway: Gateway) => void;
  onGatewayUpdated?: () => void;
}

export const GatewayDetailsModal: React.FC<GatewayDetailsModalProps> = ({
  gateway,
  isOpen,
  onClose,
  onViewCertificates,
  onDeleteGateway,
  onGatewayUpdated,
}) => {
  const [releases, setReleases] = useState<GatewayVersionRelease[]>([]);
  const [isLoadingReleases, setIsLoadingReleases] = useState(false);
  const [upgradingVersion, setUpgradingVersion] = useState<string | null>(null);
  const [isJumpingSso, setIsJumpingSso] = useState(false);

  useEffect(() => {
    if (isOpen && gateway) {
      setIsLoadingReleases(true);
      api.gateways
        .listReleases()
        .then((res) => setReleases(Array.isArray(res) ? res : []))
        .catch(() => setReleases([]))
        .finally(() => setIsLoadingReleases(false));
    }
  }, [isOpen, gateway?.id]);

  if (!gateway) return null;

  const isOnline = gateway.status === GatewayStatus.ONLINE;
  const labels = (gateway.labels as Record<string, any>) || {};
  const displayVersion =
    gateway.version && gateway.version !== 'unknown'
      ? `v${gateway.version}`
      : 'Pending Bootstrap';

  const handleUpgrade = async (targetVersion: string) => {
    setUpgradingVersion(targetVersion);
    try {
      const res = await api.gateways.triggerUpgrade(gateway.id, targetVersion);
      toast.success(
        'Rolling Upgrade Dispatched',
        res.message || `Upgrading ${gateway.name} to v${targetVersion}`,
      );
      onGatewayUpdated?.();
    } catch (err: any) {
      toast.error('Upgrade Failed', err.message || 'Could not dispatch upgrade command');
    } finally {
      setUpgradingVersion(null);
    }
  };

  const handleSsoJump = async () => {
    setIsJumpingSso(true);
    try {
      const res = await api.auth.createGatewayJumpToken({
        gatewayId: gateway.id,
        gatewayHost: gateway.ipAddress || 'localhost',
        gatewayPort: 8080,
      });
      toast.success('Keycloak SSO Jump Initiated', `Opening Edge Gateway Console (:8080) for ${gateway.name}`);
      window.open(res.jumpUrl, '_blank');
    } catch {
      const fallbackUrl = `http://localhost:8080/auth/sso?token=demo-sso-jump-token&gatewayId=${gateway.id}`;
      toast.info('Opening Gateway Console', `Connecting to Edge Gateway Portal at ${fallbackUrl}`);
      window.open(fallbackUrl, '_blank');
    } finally {
      setIsJumpingSso(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Gateway Inspector: ${gateway.name}`}
      description={`ID: ${gateway.id}`}
      maxWidth="xl"
    >
      <div className="space-y-5">
        {/* Top Status & Telemetry Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
            <div className="text-[10px] font-bold text-slate-400 uppercase">Status</div>
            <div className="mt-1">
              <StatusBadge variant={isOnline ? 'healthy' : 'critical'} label={gateway.status} />
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
            <div className="text-[10px] font-bold text-slate-400 uppercase">Daemon Version</div>
            <div className="mt-1 text-xs font-extrabold text-slate-900 font-mono">
              {displayVersion}
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
            <div className="text-[10px] font-bold text-slate-400 uppercase">Internal IP / Host</div>
            <div className="mt-1 text-xs font-bold text-slate-800 font-mono truncate" title={gateway.hostname}>
              {gateway.ipAddress && gateway.ipAddress !== '0.0.0.0' ? gateway.ipAddress : 'Pending'}
            </div>
            <div className="text-[10px] text-slate-400 truncate">{gateway.hostname}</div>
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
            <div className="text-[10px] font-bold text-slate-400 uppercase">Last Heartbeat</div>
            <div className="mt-1 text-xs font-bold text-slate-800">
              {gateway.lastHeartbeatAt
                ? new Date(gateway.lastHeartbeatAt).toLocaleString()
                : 'Never'}
            </div>
          </div>
        </div>

        {/* Cloud / Infrastructure Metadata */}
        <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
            <Cloud className="h-4 w-4 text-blue-600" />
            <span>Infrastructure &amp; Network Configuration</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Provision Mode</span>
              <span className="font-mono font-bold text-slate-800">
                {labels.provisionMode || 'MANUAL / ON-PREM'}
              </span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Region</span>
              <span className="font-mono font-bold text-slate-800">{labels.region || '—'}</span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">VPC ID</span>
              <span className="font-mono font-bold text-slate-800">{labels.vpcId || '—'}</span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Subnet ID</span>
              <span className="font-mono font-bold text-slate-800">{labels.subnetId || '—'}</span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">EC2 Instance Type</span>
              <span className="font-mono font-bold text-slate-800">{labels.instanceType || '—'}</span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">AWS Account ID</span>
              <span className="font-mono font-bold text-slate-800">{labels.awsAccountId || '—'}</span>
            </div>
          </div>

          {labels.cloudFormationStackId && (
            <div className="p-2.5 rounded-xl bg-white border border-slate-100 text-[11px]">
              <span className="text-slate-500 font-semibold block mb-0.5">CloudFormation Stack ID:</span>
              <span className="font-mono text-slate-700 break-all">{labels.cloudFormationStackId}</span>
            </div>
          )}

          {labels.awsRoleArn && (
            <div className="p-2.5 rounded-xl bg-white border border-slate-100 text-[11px]">
              <span className="text-slate-500 font-semibold block mb-0.5">Cross-Account IAM Role ARN:</span>
              <span className="font-mono text-slate-700 break-all">{labels.awsRoleArn}</span>
            </div>
          )}
        </div>

        {/* Supported Targets & Metrics */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-white border border-slate-200">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-slate-500" />
            <span className="text-xs font-bold text-slate-700">Supported Targets:</span>
            <div className="flex flex-wrap gap-1.5">
              {(gateway.targetTypesSupported || ['AWS_ACM', 'NGINX']).map((t) => (
                <span
                  key={t}
                  className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-mono font-bold"
                >
                  {t}
                </span>
              ))}
            </div>
          </div>

          {labels.metrics && (
            <div className="flex items-center gap-3 text-[11px] font-mono text-slate-600">
              <span className="flex items-center gap-1">
                <Activity className="h-3.5 w-3.5 text-emerald-600" />
                CPU: {labels.metrics.cpuPercent}%
              </span>
              <span>MEM: {labels.metrics.memoryMb} MB</span>
            </div>
          )}
        </div>

        {/* Version Releases & Rolling Upgrade */}
        <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
              <Zap className="h-4 w-4 text-amber-500" />
              <span>Gateway Agent Version &amp; Updates</span>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              Current: <strong>{displayVersion}</strong>
            </span>
          </div>

          {isLoadingReleases ? (
            <div className="py-4 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Checking release status...</span>
            </div>
          ) : releases.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">
              Running baseline release ({displayVersion}). Future updates will appear here.
            </div>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {
                  releases.map((rel, idx) => {
                    const isCurrent = gateway.version === rel.version;
                    const isNewerThanCurrent = idx === 0 && !isCurrent && gateway.version && gateway.version !== 'unknown';
                    return (
                      <div
                        key={rel.id}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-extrabold text-slate-900 font-mono">
                              v{rel.version}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700">
                              {rel.channel}
                            </span>
                            {rel.pqcEnabled && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                PQC Ready
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5 truncate">{rel.summary}</p>
                        </div>

                        {isCurrent ? (
                          <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold flex items-center gap-1 shrink-0">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Up to Date</span>
                          </span>
                        ): isNewerThanCurrent ? (
                        <button
                          type="button"
                          onClick={() => handleUpgrade(rel.version)}
                          disabled={upgradingVersion === rel.version}
                          className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {upgradingVersion === rel.version ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Zap className="h-3.5 w-3.5 text-amber-600" />
                          )}
                          <span>Upgrade to v{rel.version}</span>
                        </button>
                        ) : (
                        <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-500 text-[11px] font-semibold shrink-0">
                          Baseline
                        </span>
                    )}
                      </div>
                    );
                  })
                }
            </div>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onViewCertificates(gateway);
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Shield className="h-3.5 w-3.5" />
              <span>View Certificates ({gateway.managedCertsCount ?? 0})</span>
            </button>

            <button
              type="button"
              onClick={handleSsoJump}
              disabled={isJumpingSso}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isJumpingSso ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ExternalLink className="h-3.5 w-3.5" />
              )}
              <span>SSO Jump (:8080)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onDeleteGateway(gateway);
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Gateway</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
};
