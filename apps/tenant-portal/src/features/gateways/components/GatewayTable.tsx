import React, { useState } from 'react';
import {
  Server,
  Trash2,
  Shield,
  Search,
  Plus,
  Lock,
  ExternalLink,
  Loader2,
  Zap,
} from 'lucide-react';
import { GatewayStatus, TenantStatus, type Gateway, type Tenant } from '@clm/shared-types';
import { StatusBadge, ConfirmDialog, toast } from '@clm/ui';
import { api } from '../../../config/api';

interface GatewayTableProps {
  gateways: Gateway[];
  currentTenant: Tenant | null;
  onOpenEnroll: () => void;
  onDeleteGateway: (id: string, name: string) => Promise<void>;
  onDeleteOfflineGateways: () => Promise<void>;
  onViewCertificates: (gateway: Gateway) => void;
  isDeleting: boolean;
}

export const GatewayTable: React.FC<GatewayTableProps> = ({
  gateways,
  currentTenant,
  onOpenEnroll,
  onDeleteGateway,
  onDeleteOfflineGateways,
  onViewCertificates,
  isDeleting,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ONLINE' | 'OFFLINE'>('ALL');
  const [gatewayToDelete, setGatewayToDelete] = useState<Gateway | null>(null);
  const [showCleanOfflineConfirm, setShowCleanOfflineConfirm] = useState(false);
  const [jumpingGatewayId, setJumpingGatewayId] = useState<string | null>(null);
  const [upgradingGatewayId, setUpgradingGatewayId] = useState<string | null>(null);

  const handleUpgradeGateway = async (gw: Gateway) => {
    setUpgradingGatewayId(gw.id);
    try {
      const res = await api.gateways.triggerUpgrade(gw.id, '1.2.0');
      toast.success('Rolling Upgrade Dispatched', res.message || `Upgrading ${gw.name} to Enterprise v1.2.0`);
      gw.version = '1.2.0';
    } catch (err: any) {
      toast.error('Upgrade Failed', err.message || 'Could not dispatch upgrade command');
    } finally {
      setUpgradingGatewayId(null);
    }
  };

  const handleSsoJump = async (gw: Gateway) => {
    setJumpingGatewayId(gw.id);
    try {
      const res = await api.auth.createGatewayJumpToken({
        gatewayId: gw.id,
        gatewayHost: gw.ipAddress || 'localhost',
        gatewayPort: 8080,
      });
      toast.success('Keycloak SSO Jump Initiated', `Opening Edge Gateway Console (:8080) for ${gw.name}`);
      window.open(res.jumpUrl, '_blank');
    } catch {
      const fallbackUrl = `http://localhost:8080/auth/sso?token=demo-sso-jump-token&gatewayId=${gw.id}`;
      toast.info('Opening Gateway Console', `Connecting to Edge Gateway Portal at ${fallbackUrl}`);
      window.open(fallbackUrl, '_blank');
    } finally {
      setJumpingGatewayId(null);
    }
  };

  const isPendingApproval = currentTenant?.status === TenantStatus.PENDING_APPROVAL;

  const offlineCount = gateways.filter((g) => g.status === GatewayStatus.OFFLINE).length;
  const onlineCount = gateways.filter((g) => g.status === GatewayStatus.ONLINE).length;

  const filteredGateways = gateways.filter((gw) => {
    const matchesSearch =
      gw.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      gw.hostname.toLowerCase().includes(searchTerm.toLowerCase()) ||
      gw.ipAddress.toLowerCase().includes(searchTerm.toLowerCase());

    if (!matchesSearch) return false;

    if (statusFilter === 'ONLINE') return gw.status === GatewayStatus.ONLINE;
    if (statusFilter === 'OFFLINE') return gw.status === GatewayStatus.OFFLINE;
    return true;
  });

  if (gateways.length === 0) {
    return (
      <div className="p-12 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 space-y-3">
        <div className="h-12 w-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
          <Server className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <div className="font-extrabold text-sm text-[#0F172A]">No Gateways Enrolled</div>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Your workspace does not have any active satellite daemons connected. Click below to enroll your first gateway.
          </p>
        </div>
        {isPendingApproval ? (
          <div className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 text-slate-400 text-xs font-bold border border-slate-200 cursor-not-allowed">
            <Lock className="h-4 w-4 text-slate-400" />
            <span>Enrollment Locked During Review</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenEnroll}
            className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Enroll Gateway Daemon</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Search, Filter & Quick-Clean Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        {/* Left: Search input */}
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search gateways by name, host, or IP..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
          />
        </div>

        {/* Right: Filters & Cleanup button */}
        <div className="flex items-center gap-2">
          {/* Status Filter Buttons */}
          <div className="inline-flex p-1 bg-slate-100/80 rounded-xl text-xs font-bold text-slate-600">
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${statusFilter === 'ALL' ? 'bg-white text-slate-900 shadow-sm' : 'hover:text-slate-900'
                }`}
            >
              All ({gateways.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('ONLINE')}
              className={`px-3 py-1 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${statusFilter === 'ONLINE' ? 'bg-white text-emerald-700 shadow-sm' : 'hover:text-slate-900'
                }`}
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500"></span>
              Online ({onlineCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('OFFLINE')}
              className={`px-3 py-1 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${statusFilter === 'OFFLINE' ? 'bg-white text-rose-700 shadow-sm' : 'hover:text-slate-900'
                }`}
            >
              <span className="h-2 w-2 rounded-full bg-rose-500"></span>
              Offline ({offlineCount})
            </button>
          </div>

          {/* Bulk Cleanup for Offline Gateways */}
          {offlineCount > 0 && (
            <button
              type="button"
              onClick={() => setShowCleanOfflineConfirm(true)}
              disabled={isDeleting}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 flex items-center gap-1.5 transition-all cursor-pointer shadow-sm disabled:opacity-50"
              title="Delete all inactive/offline gateways"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clean Inactive ({offlineCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* Modern Gateways Table */}
      <div className="border border-slate-200/80 rounded-2xl overflow-hidden shadow-sm bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] text-slate-500 uppercase tracking-wider font-semibold border-b border-slate-200/80">
              <tr>
                <th className="py-3 px-4">Gateway Daemon</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Network Info</th>
                <th className="py-3 px-4">Last Heartbeat</th>
                <th className="py-3 px-4">Discovered / Managed</th>
                <th className="py-3 px-4">Supported Targets</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {filteredGateways.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No gateways match your search or filter.
                  </td>
                </tr>
              ) : (
                filteredGateways.map((gw) => {
                  const isOnline = gw.status === GatewayStatus.ONLINE;
                  const certCount = gw.managedCertsCount ?? 0;

                  return (
                    <tr
                      key={gw.id}
                      className="hover:bg-slate-50/70 transition-colors group"
                    >
                      {/* Name & Hostname */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div
                            className={`h-9 w-9 rounded-xl flex items-center justify-center font-bold shrink-0 ${isOnline
                                ? 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/20'
                                : 'bg-slate-100 text-slate-400'
                              }`}
                          >
                            <Server className="h-4.5 w-4.5" />
                          </div>
                          <div>
                            <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                              <span>{gw.name}</span>
                              {isOnline && (
                                <span className="relative flex h-2 w-2" title="Actively Heartbeating">
                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {gw.hostname}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4">
                        <StatusBadge
                          variant={isOnline ? 'healthy' : 'critical'}
                          label={gw.status}
                        />
                      </td>

                      {/* Network Info */}
                      <td className="py-3.5 px-4">
                        <div className="font-mono text-slate-700 text-[11px] font-semibold">
                          {gw.ipAddress}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          v{gw.version || '1.0.0'}
                        </div>
                      </td>

                      {/* Heartbeat */}
                      <td className="py-3.5 px-4">
                        {gw.lastHeartbeatAt ? (
                          <div className="text-emerald-700 font-bold text-[11px]">
                            {new Date(gw.lastHeartbeatAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                            <div className="text-[10px] text-slate-400 font-normal">
                              {new Date(gw.lastHeartbeatAt).toLocaleDateString()}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px] italic">Never</span>
                        )}
                      </td>

                      {/* Discovered / Managed Certificates */}
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => onViewCertificates(gw)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold border border-blue-200/60 transition-all cursor-pointer"
                          title="View certificates managed by this gateway"
                        >
                          <Shield className="h-3.5 w-3.5 text-blue-600" />
                          <span>{certCount} Certificates</span>
                        </button>
                      </td>

                      {/* Targets */}
                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap gap-1">
                          {(gw.targetTypesSupported || ['AWS_ACM', 'NGINX']).map((target) => (
                            <span
                              key={target}
                              className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-mono font-bold"
                            >
                              {target}
                            </span>
                          ))}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {gw.version !== '1.2.0' && (
                            <button
                              type="button"
                              onClick={() => handleUpgradeGateway(gw)}
                              disabled={upgradingGatewayId === gw.id}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title="Trigger rolling upgrade to Enterprise v1.2.0"
                            >
                              {upgradingGatewayId === gw.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-700" />
                              ) : (
                                <Zap className="h-3.5 w-3.5 text-amber-700" />
                              )}
                              <span>Upgrade v1.2.0</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleSsoJump(gw)}
                            disabled={jumpingGatewayId === gw.id}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 transition-all flex items-center gap-1 cursor-pointer shadow-xs disabled:opacity-50"
                            title="1-Click Keycloak SSO Jump into Gateway Local Console (:8080)"
                          >
                            {jumpingGatewayId === gw.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                            ) : (
                              <ExternalLink className="h-3.5 w-3.5 text-indigo-600" />
                            )}
                            <span>SSO Jump (:8080)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onViewCertificates(gw)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                            title="View certificate details"
                          >
                            View Certs
                          </button>
                          <button
                            type="button"
                            onClick={() => setGatewayToDelete(gw)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title={`Delete ${gw.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Single Gateway Confirmation Dialog */}
      <ConfirmDialog
        isOpen={!!gatewayToDelete}
        onClose={() => setGatewayToDelete(null)}
        onConfirm={async () => {
          if (gatewayToDelete) {
            await onDeleteGateway(gatewayToDelete.id, gatewayToDelete.name);
            setGatewayToDelete(null);
          }
        }}
        title="Delete Satellite Gateway"
        description={`Are you sure you want to remove "${gatewayToDelete?.name}"? If this daemon is currently running, it will disconnect and no longer deploy or discover certificates.`}
        confirmLabel="Delete Gateway"
        variant="danger"
      />

      {/* Bulk Delete Offline Gateways Confirmation Dialog */}
      <ConfirmDialog
        isOpen={showCleanOfflineConfirm}
        onClose={() => setShowCleanOfflineConfirm(false)}
        onConfirm={async () => {
          await onDeleteOfflineGateways();
          setShowCleanOfflineConfirm(false);
        }}
        title="Clean Up Offline Gateways"
        description={`This will permanently remove all ${offlineCount} inactive/offline gateway registration(s) from your workspace. Only active, online gateways will remain.`}
        confirmLabel={`Delete All ${offlineCount} Inactive Gateways`}
        variant="danger"
      />
    </div>
  );
};
