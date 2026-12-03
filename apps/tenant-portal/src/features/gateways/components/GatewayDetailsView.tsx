import React, { useEffect, useState, useCallback } from 'react';
import {
  ArrowLeft,
  Server,
  Shield,
  ExternalLink,
  Zap,
  Loader2,
  Cloud,
  CheckCircle2,
  Trash2,
  Activity,
  Cpu,
  RefreshCw,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import {
  CloudProvider,
  GatewayStatus,
  type Gateway,
  type GatewayVersionRelease,
  type StackEvent,
} from '@clm/shared-types';
import { StatusBadge, ConfirmDialog, toast } from '@clm/ui';
import { api, API_BASE_URL } from '../../../config/api';

interface GatewayDetailsViewProps {
  gateway: Gateway;
  onBack: () => void;
  onViewCertificates: (gateway: Gateway) => void;
  onDeleteGateway: (id: string, name: string) => Promise<void>;
  onGatewayUpdated?: () => void;
}

export const GatewayDetailsView: React.FC<GatewayDetailsViewProps> = ({
  gateway,
  onBack,
  onViewCertificates,
  onDeleteGateway,
  onGatewayUpdated,
}) => {
  const [releases, setReleases] = useState<GatewayVersionRelease[]>([]);
  const [isLoadingReleases, setIsLoadingReleases] = useState(false);
  const [upgradingVersion, setUpgradingVersion] = useState<string | null>(null);
  const [isJumpingSso, setIsJumpingSso] = useState(false);
  const [isScanningVpc, setIsScanningVpc] = useState(false);
  const [isSyncingAcm, setIsSyncingAcm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Live AWS CloudFormation Stack Status
  const [stackEvents, setStackEvents] = useState<StackEvent[]>([]);
  const [stackStatus, setStackStatus] = useState<string | null>(null);
  const [isLoadingStack, setIsLoadingStack] = useState(false);

  const labels = (gateway.labels as Record<string, any>) || {};
  const isAwsCloudFormation = Boolean(labels.cloudFormationStackId || labels.stackName);
  const isOnline = gateway.status === GatewayStatus.ONLINE;
  const isWithinBootstrapWindow =
    !gateway.lastHeartbeatAt &&
    Date.now() - new Date(gateway.createdAt).getTime() < 15 * 60 * 1000;
  const isFailed = stackStatus === 'FAILED' || stackStatus === 'ROLLBACK_IN_PROGRESS';
  const isInProgress =
    !isOnline &&
    !isFailed &&
    (isAwsCloudFormation
      ? stackStatus === 'CREATE_IN_PROGRESS' || stackStatus === 'CREATE_COMPLETE' || isWithinBootstrapWindow
      : isWithinBootstrapWindow);

  const loadStackStatus = useCallback(async (silent = false) => {
    if (!isAwsCloudFormation) return;
    if (!silent) setIsLoadingStack(true);
    try {
      const res = await api.gateways.getStackStatus(gateway.id);
      setStackStatus(res.status);
      setStackEvents(res.events || []);
      if (res.heartbeatReceived) {
        onGatewayUpdated?.();
      }
    } catch {
      // Ignore if AWS stack was already cleaned up
    } finally {
      if (!silent) setIsLoadingStack(false);
    }
  }, [gateway.id, isAwsCloudFormation, onGatewayUpdated]);

  useEffect(() => {
    setIsLoadingReleases(true);
    api.gateways
      .listReleases()
      .then((res) => setReleases(Array.isArray(res) ? res : []))
      .catch(() => setReleases([]))
      .finally(() => setIsLoadingReleases(false));

    loadStackStatus();
  }, [gateway.id]);

  // Auto-poll AWS CloudFormation & gateway heartbeat every 4 seconds while provisioning
  useEffect(() => {
    if (!isInProgress) return;
    const timer = setInterval(() => {
      loadStackStatus(true);
      onGatewayUpdated?.();
    }, 4000);
    return () => clearInterval(timer);
  }, [isInProgress, loadStackStatus, onGatewayUpdated]);

  // Live heartbeat & telemetry refresh every 15 seconds while ONLINE
  useEffect(() => {
    if (!isOnline) return;
    const timer = setInterval(() => {
      onGatewayUpdated?.();
    }, 15000);
    return () => clearInterval(timer);
  }, [isOnline, onGatewayUpdated]);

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
      toast.success('SSO Jump Initiated', `Opening Edge Gateway Console for ${gateway.name}`);
      window.open(res.jumpUrl, '_blank');
    } catch (err: any) {
      toast.error('SSO Jump Failed', err.message || 'Could not generate SSO jump token');
    } finally {
      setIsJumpingSso(false);
    }
  };

  const deriveSubnetCidr = (ip?: string | null): string => {
    const cleanIp = (ip || '').replace(/^::ffff:/, '').trim();
    const parts = cleanIp.split('.');
    if (parts.length === 4 && parts.every((p) => /^\d+$/.test(p))) {
      return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
    }
    return cleanIp || '127.0.0.1';
  };

  const handleScanVpcNow = async () => {
    if (!isOnline) {
      toast.error('Gateway Offline', `${gateway.name} must be ONLINE to run an in-VPC scan.`);
      return;
    }
    const targetCidr = (labels.vpcCidr as string) || deriveSubnetCidr(gateway.ipAddress);
    setIsScanningVpc(true);
    try {
      const token = localStorage.getItem('clm_access_token') || localStorage.getItem('token');
      const resp = await fetch(`${API_BASE_URL}/gateways/${gateway.id}/scan-network`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ targets: [targetCidr], ports: [443] }),
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.message || 'Failed to queue in-VPC scan on Satellite Gateway');
      }
      toast.success(
        'In-VPC Scan Queued',
        `${gateway.name} will scan ${targetCidr} (port 443) on its next heartbeat and auto-sync discovered certificates.`,
      );
      onGatewayUpdated?.();
    } catch (err: any) {
      toast.error('VPC Scan Failed', err.message || 'Could not dispatch scan to gateway');
    } finally {
      setIsScanningVpc(false);
    }
  };

  const handleSyncAwsAcm = async () => {
    setIsSyncingAcm(true);
    try {
      const accounts = await api.cloudAccounts.list();
      const targetAwsAccountId = labels.awsAccountId as string | undefined;
      const targetAwsRoleArn = labels.awsRoleArn as string | undefined;
      let matched =
        accounts.find((a) => targetAwsAccountId && a.awsAccountId === targetAwsAccountId) ||
        accounts.find((a) => String(a.provider).toUpperCase() === 'AWS');

      if (!matched && targetAwsRoleArn) {
        matched = await api.cloudAccounts.create({
          name: `AWS (${gateway.name})`,
          provider: CloudProvider.AWS,
          region: (labels.region as string) || 'us-east-1',
          awsRoleArn: targetAwsRoleArn,
        });
      }

      if (!matched) {
        toast.warning(
          'No AWS Cloud Account Linked',
          'Link your AWS Cross-Account Role in Settings → Cloud Accounts (or deploy via CloudFormation) first.',
        );
        return;
      }

      const res = await api.cloudAccounts.syncAcm(matched.id);
      toast.success(
        'AWS ACM Synchronized',
        `Discovered ${res.discovered ?? 0} certificate(s) (${res.updated ?? 0} updated) from ${matched.name}.`,
      );
      onGatewayUpdated?.();
    } catch (err: any) {
      toast.error('ACM Sync Failed', err.message || 'Could not pull certificates from AWS ACM.');
    } finally {
      setIsSyncingAcm(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Top Page Header & Action Bar */}
      <div className="bg-white rounded-[28px] soft-card p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onBack}
            className="h-10 w-10 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-900 transition-colors cursor-pointer shrink-0"
            title="Back to Gateways"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <div
            className={`h-12 w-12 rounded-2xl flex items-center justify-center shrink-0 ${isOnline
              ? 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/20'
              : 'bg-slate-100 text-slate-500'
              }`}
          >
            <Server className="h-6 w-6" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="text-lg font-extrabold text-[#0F172A]">{gateway.name}</h3>
              <StatusBadge
                variant={isOnline ? 'healthy' : isInProgress ? 'warning' : 'critical'}
                label={isOnline ? 'ONLINE' : isInProgress ? 'IN PROGRESS' : isFailed ? 'FAILED' : gateway.status}
              />
            </div>
            <p className="text-xs text-slate-400 font-mono mt-0.5 truncate">
              {gateway.hostname && gateway.hostname !== 'pending-connection'
                ? gateway.hostname
                : 'Zero-Trust Edge Gateway'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleScanVpcNow}
            disabled={!isOnline || isScanningVpc}
            title={isOnline ? 'Scan this gateway subnet for TLS certificates' : 'Gateway must be ONLINE'}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            {isScanningVpc ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Activity className="h-3.5 w-3.5" />
            )}
            <span>{isScanningVpc ? 'Queuing Scan...' : 'Scan VPC Now'}</span>
          </button>

          {(isAwsCloudFormation || Boolean(labels.awsRoleArn)) && (
            <button
              type="button"
              onClick={handleSyncAwsAcm}
              disabled={isSyncingAcm}
              title="Sync certificates from linked AWS ACM account"
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSyncingAcm ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Cloud className="h-3.5 w-3.5" />
              )}
              <span>{isSyncingAcm ? 'Syncing ACM...' : 'Sync AWS ACM'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onViewCertificates(gateway)}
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
            <span>Open Edge Console (SSO)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete Gateway</span>
          </button>
        </div>
      </div>

      {/* Terminated in AWS Warning Banner */}
      {labels.awsTerminationStatus === 'TERMINATED_IN_AWS' && (
        <div className="bg-rose-50 border border-rose-200 rounded-[24px] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-xs font-extrabold text-rose-900">Terminated in AWS</h4>
              <p className="text-[11px] text-rose-700 mt-0.5">
                The AWS CloudFormation stack / EC2 instance for this gateway no longer exists in AWS. You can safely delete this gateway registration from the portal.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer shrink-0"
          >
            Remove Registration
          </button>
        </div>
      )}

      {/* Live Manual / On-Prem / Client-EC2 Connection Tracker */}
      {!isAwsCloudFormation && !isOnline && isWithinBootstrapWindow && (
        <div className="bg-white rounded-[28px] soft-card p-6 flex items-center justify-between gap-4 border border-blue-100">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
            <div>
              <h4 className="text-sm font-extrabold text-slate-900">
                Waiting for Satellite Agent Connection...
              </h4>
              <p className="text-xs text-slate-500">
                Run the bootstrap script on your EC2 / Linux server. Auto-checking for heartbeat every 4 seconds.
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
            IN PROGRESS
          </span>
        </div>
      )}

      {/* Live AWS Provisioning Stepper (visible while provisioning / waiting for first beacon) */}
      {isAwsCloudFormation && !isOnline && (
        <div className="bg-white rounded-[28px] soft-card p-6 space-y-4 border border-blue-100">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              {isFailed ? (
                <div className="h-8 w-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                  <Trash2 className="h-4 w-4" />
                </div>
              ) : (
                <div className="h-8 w-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              )}
              <div>
                <h4 className="text-sm font-extrabold text-slate-900">
                  {isFailed
                    ? 'AWS CloudFormation Deployment Failed'
                    : stackStatus === 'CREATE_COMPLETE'
                      ? 'EC2 Launched — Waiting for Satellite Daemon Heartbeat...'
                      : 'Provisioning Satellite Gateway in AWS VPC...'}
                </h4>
                <p className="text-xs text-slate-500">
                  {isFailed
                    ? 'Inspect the CloudFormation Stack Events below for the exact AWS error.'
                    : 'Auto-refreshing AWS CloudFormation & heartbeat status every 4 seconds.'}
                </p>
              </div>
            </div>
            <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
              {isFailed ? stackStatus : 'IN PROGRESS'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
            <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
              <div className="flex justify-center mb-1 text-emerald-600">
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <div className="font-extrabold text-[11px] text-emerald-900">1. IAM Assumed</div>
            </div>
            <div
              className={`p-3 rounded-2xl border ${stackEvents.some((e) => e.resource === 'GatewaySecurityGroup' && e.status === 'CREATE_COMPLETE') || stackStatus === 'CREATE_COMPLETE'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-blue-50 border-blue-200 text-blue-900'
                }`}
            >
              <div className="flex justify-center mb-1">
                {stackEvents.some((e) => e.resource === 'GatewaySecurityGroup' && e.status === 'CREATE_COMPLETE') || stackStatus === 'CREATE_COMPLETE' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                )}
              </div>
              <div className="font-extrabold text-[11px]">2. Security Group</div>
            </div>
            <div
              className={`p-3 rounded-2xl border ${stackStatus === 'CREATE_COMPLETE'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-blue-50 border-blue-200 text-blue-900'
                }`}
            >
              <div className="flex justify-center mb-1">
                {stackStatus === 'CREATE_COMPLETE' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                )}
              </div>
              <div className="font-extrabold text-[11px]">3. EC2 Instance</div>
            </div>
            <div
              className={`p-3 rounded-2xl border ${stackStatus === 'CREATE_COMPLETE'
                ? 'bg-blue-50 border-blue-200 text-blue-900'
                : 'bg-slate-50 border-slate-200 text-slate-500'
                }`}
            >
              <div className="flex justify-center mb-1">
                {stackStatus === 'CREATE_COMPLETE' ? (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                ) : (
                  <Clock className="h-4 w-4" />
                )}
              </div>
              <div className="font-extrabold text-[11px]">4. Beacon Online</div>
            </div>
          </div>
        </div>
      )}

      {/* Telemetry Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-[24px] soft-card p-5">
          <div className="text-[11px] font-bold text-slate-400 uppercase">Status</div>
          <div className="mt-2">
            <StatusBadge
              variant={isOnline ? 'healthy' : isInProgress ? 'warning' : 'critical'}
              label={isOnline ? 'ONLINE' : isInProgress ? 'IN PROGRESS' : isFailed ? 'FAILED' : gateway.status}
            />
          </div>
          <div className="text-[11px] text-slate-400 mt-2">
            {isOnline
              ? 'Actively polling control plane every 30s'
              : isInProgress
                ? 'Provisioning & waiting for first daemon beacon'
                : 'Waiting for daemon outbound beacon'}
          </div>
        </div>

        <div className="bg-white rounded-[24px] soft-card p-5">
          <div className="text-[11px] font-bold text-slate-400 uppercase">Daemon Version</div>
          <div className="mt-2 text-base font-extrabold text-slate-900 font-mono">
            {displayVersion}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Zero-Trust Satellite Agent</div>
        </div>

        <div className="bg-white rounded-[24px] soft-card p-5">
          <div className="text-[11px] font-bold text-slate-400 uppercase">Internal IP / Hostname</div>
          <div className="mt-2 text-sm font-extrabold text-slate-900 font-mono">
            {gateway.ipAddress && gateway.ipAddress !== '0.0.0.0' ? gateway.ipAddress : 'Pending'}
          </div>
          <div className="text-[11px] text-slate-400 font-mono truncate mt-1" title={gateway.hostname}>
            {gateway.hostname}
          </div>
        </div>

        <div className="bg-white rounded-[24px] soft-card p-5">
          <div className="text-[11px] font-bold text-slate-400 uppercase">Last Heartbeat</div>
          <div className="mt-2 text-sm font-extrabold text-slate-900">
            {gateway.lastHeartbeatAt
              ? new Date(gateway.lastHeartbeatAt).toLocaleString()
              : 'Never'}
          </div>
          {labels.metrics && (
            <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500 mt-1">
              <span className="flex items-center gap-1">
                <Activity className="h-3 w-3 text-emerald-600" />
                CPU: {labels.metrics.cpuPercent}%
              </span>
              <span>MEM: {labels.metrics.memoryMb} MB</span>
            </div>
          )}
        </div>
      </div>

      {/* Two-Column Detail Grid: Infrastructure + Releases */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Infrastructure & Network Configuration */}
        <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <Cloud className="h-4 w-4 text-blue-600" />
              <span>Infrastructure &amp; Network Configuration</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Cpu className="h-3.5 w-3.5 text-slate-400" />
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-slate-100">
              <div className="text-[11px] text-slate-500">Provision Mode</div>
              <div className="font-mono font-bold text-slate-800 mt-0.5 truncate">
                {labels.provisionMode || 'MANUAL / ON-PREM'}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-slate-100">
              <div className="text-[11px] text-slate-500">AWS Region</div>
              <div className="font-mono font-bold text-slate-800 mt-0.5">{labels.region || '—'}</div>
            </div>
            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-slate-100">
              <div className="text-[11px] text-slate-500">VPC ID</div>
              <div className="font-mono font-bold text-slate-800 mt-0.5">{labels.vpcId || '—'}</div>
            </div>
            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-slate-100">
              <div className="text-[11px] text-slate-500">Subnet ID</div>
              <div className="font-mono font-bold text-slate-800 mt-0.5">{labels.subnetId || '—'}</div>
            </div>
            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-slate-100">
              <div className="text-[11px] text-slate-500">EC2 Instance Type</div>
              <div className="font-mono font-bold text-slate-800 mt-0.5">{labels.instanceType || '—'}</div>
            </div>
            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-slate-100">
              <div className="text-[11px] text-slate-500">AWS Account ID</div>
              <div className="font-mono font-bold text-slate-800 mt-0.5">{labels.awsAccountId || '—'}</div>
            </div>
          </div>

          {labels.cloudFormationStackId && (
            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-slate-100 text-xs">
              <span className="text-[11px] text-slate-500 font-semibold block mb-1">
                CloudFormation Stack ID
              </span>
              <span className="font-mono text-slate-700 break-all">{labels.cloudFormationStackId}</span>
            </div>
          )}

          {labels.awsRoleArn && (
            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-slate-100 text-xs">
              <span className="text-[11px] text-slate-500 font-semibold block mb-1">
                Cross-Account IAM Role ARN
              </span>
              <span className="font-mono text-slate-700 break-all">{labels.awsRoleArn}</span>
            </div>
          )}
        </div>

        {/* Version Releases & Rolling Upgrades */}
        <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <Zap className="h-4 w-4 text-amber-500" />
              <span>Gateway Agent Version &amp; Updates</span>
            </div>
            <span className="text-xs font-mono text-slate-500">
              Current: <strong>{displayVersion}</strong>
            </span>
          </div>

          {isLoadingReleases ? (
            <div className="py-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Checking release status...</span>
            </div>
          ) : releases.length === 0 ? (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 text-xs text-slate-500">
              Running initial baseline release ({displayVersion}). Future updates published by your platform administrator will appear here.
            </div>
          ) : (
            <div className="space-y-3">
              {
                releases[0] && gateway.version === releases[0].version && (
                  <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 text-emerald-800 font-bold">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>Up to Date — Running latest published release (v{releases[0].version})</span>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-700 shrink-0">No updates pending</span>
                  </div>
                )
              }
              {
                releases.map((rel, idx) => {
                  const isCurrent = gateway.version === rel.version;
                  const isNewerThanCurrent = idx === 0 && !isCurrent && gateway.version && gateway.version !== 'unknown';
                  return (
                    <div
                      key={rel.id}
                      className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-100 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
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
                        <p className="text-xs text-slate-500 mt-1">{rel.summary}</p>
                      </div>

                      {isCurrent ? (
                        <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1 shrink-0">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Up to Date</span>
                        </span>
                      ) : isNewerThanCurrent ? (
                        <button
                          type="button"
                          onClick={() => handleUpgrade(rel.version)}
                          disabled={upgradingVersion === rel.version}
                          className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {upgradingVersion === rel.version ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Zap className="h-3.5 w-3.5 text-amber-600" />
                          )}
                          <span>Upgrade to v{rel.version}</span>
                        </button>
                      ) : (
                        <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-500 text-xs font-semibold shrink-0">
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
      </div>

      {/* Live AWS CloudFormation Stack Events */}
      {isAwsCloudFormation && (
        <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-blue-600" />
              <h4 className="text-sm font-extrabold text-slate-900">
                AWS CloudFormation Stack Events
              </h4>
              {stackStatus && (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${stackStatus === 'CREATE_COMPLETE'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : stackStatus === 'FAILED' || stackStatus === 'ROLLBACK_IN_PROGRESS'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}
                >
                  {stackStatus}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => loadStackStatus(false)}
              disabled={isLoadingStack}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-blue-600 ${isLoadingStack ? 'animate-spin' : ''}`} />
              <span>Refresh AWS Stack</span>
            </button>
          </div>

          {stackEvents.length === 0 ? (
            <div className="text-xs text-slate-400 py-4">
              {isLoadingStack ? 'Querying AWS CloudFormation...' : 'No stack events available.'}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-100 text-xs font-mono max-h-72 overflow-y-auto">
              {stackEvents.map((evt, idx) => (
                <div key={idx} className="p-3 flex items-center justify-between gap-4 hover:bg-slate-50/70">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-slate-400 shrink-0">
                      {evt.timestamp ? new Date(evt.timestamp).toLocaleTimeString() : 'now'}
                    </span>
                    <span className="font-bold text-slate-800 shrink-0">{evt.resource}</span>
                    <span className="text-slate-500 font-sans truncate">{evt.reason}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${evt.status === 'CREATE_COMPLETE'
                      ? 'bg-emerald-100 text-emerald-700'
                      : evt.status?.includes('FAILED') || evt.status?.includes('ROLLBACK')
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-amber-100 text-amber-700'
                      }`}
                  >
                    {evt.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={async () => {
          await onDeleteGateway(gateway.id, gateway.name);
          setShowDeleteConfirm(false);
          onBack();
        }}
        title="Decommission & Delete Gateway"
        description={`Are you sure you want to delete '${gateway.name}'? Its enrollment token will be revoked and it will no longer receive certificate commands.`}
        confirmLabel="Delete Gateway"
        variant="danger"
      />
    </div>
  );
};
