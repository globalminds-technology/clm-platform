import React from 'react';
import { RefreshCw, ArrowUpCircle } from 'lucide-react';
import { StatusBadge, InfoBubble, SkeletonTable } from '@clm/ui';
import type { AdminFleetGateway } from '@clm/api-client';

interface FleetViewProps {
<<<<<<< HEAD
  gateways: GatewayTelemetry[];
  onPing?: (gatewayId: string) => void;
  probingId?: string | null;
  onRefresh?: () => void;
  loading?: boolean;
}

export const FleetView: React.FC<FleetViewProps> = ({
  gateways,
  onPing,
  probingId,
  onRefresh,
  loading,
}) => {
=======
  gateways: AdminFleetGateway[];
  isLoading?: boolean;
  syncingId?: string | null;
  upgradingId?: string | null;
  onSyncAwsStatus: (gatewayId: string) => void;
  onUpgradeGateway: (gatewayId: string) => void;
}

const getStatusVariant = (status: string): 'healthy' | 'warning' | 'critical' | 'default' => {
  if (status === 'ONLINE') return 'healthy';
  if (status === 'TERMINATED_IN_AWS' || status === 'OFFLINE') return 'critical';
  return 'warning';
};

export const FleetView: React.FC<FleetViewProps> = ({
  gateways,
  isLoading,
  syncingId,
  upgradingId,
  onSyncAwsStatus,
  onUpgradeGateway,
}) => {
  const onlineCount = gateways.filter((g) => g.status === 'ONLINE').length;

>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-extrabold text-[#0F172A]">Enrolled Gateway Daemons (All Tenants)</h3>
          <InfoBubble
            variant="info"
            title="Enrolled Gateway Daemons"
            content="Cross-tenant infrastructure daemons connected via outbound mTLS tunnels. Trigger AWS EC2 status sync or rolling upgrades across any tenant gateway."
            iconClassName="h-3.5 w-3.5 text-slate-400"
            className="shrink-0"
          />
        </div>
<<<<<<< HEAD
        <div className="flex items-center gap-2">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="px-3 py-1 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Refreshing...' : 'Refresh Fleet'}
            </button>
          )}
          <span className="px-3 py-1 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs">
            Active Daemons: {gateways.length}
          </span>
        </div>
      </div>

      {loading && gateways.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400 font-medium animate-pulse">
          Querying enrolled satellite gateways from central control plane...
        </div>
      ) : gateways.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400 font-medium">
          No satellite gateways currently enrolled across workspaces.
=======
        <span className="px-3 py-1 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs">
          Online: {onlineCount} / {gateways.length}
        </span>
      </div>

      {isLoading && gateways.length === 0 ? (
<SkeletonTable rows={5} columns={6} />
      ) : gateways.length === 0 ? (
        <div className="py-12 text-center text-xs font-semibold text-slate-400">
          No gateways enrolled across any tenant yet.
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider">
              <tr>
<<<<<<< HEAD
                <th className="py-3 px-4">Gateway Name & Host</th>
                <th className="py-3 px-4">Provider</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Version</th>
                <th className="py-3 px-4">Roundtrip Latency</th>
                <th className="py-3 px-4">Managed Certs</th>
=======
                <th className="py-3 px-4">Gateway Name &amp; Host</th>
                <th className="py-3 px-4">Tenant</th>
                <th className="py-3 px-4">Provider</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Version</th>
                <th className="py-3 px-4">Managed Certs</th>
                <th className="py-3 px-4">Last Heartbeat</th>
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {gateways.map((gw) => (
                <tr key={gw.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3.5 px-4">
                    <div className="font-extrabold text-[#0F172A]">{gw.name}</div>
<<<<<<< HEAD
                    <div className="text-[11px] text-slate-400 font-mono">{gw.ip}</div>
                  </td>
=======
                    <div className="text-[11px] text-slate-400 font-mono">
                      {gw.ip} {gw.hostname && gw.hostname !== 'pending-connection' ? `• ${gw.hostname}` : ''}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 font-semibold text-slate-700">{gw.tenantName}</td>
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
                  <td className="py-3.5 px-4">
                    <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 font-mono font-bold text-[10px]">
                      {gw.provider}
                    </span>
                  </td>
                  <td className="py-3.5 px-4">
<<<<<<< HEAD
                    <StatusBadge variant={gw.status === 'ONLINE' ? 'healthy' : 'critical'} label={gw.status} />
                  </td>
                  <td className="py-3.5 px-4 font-mono font-bold text-slate-700">v{gw.version}</td>
                  <td className="py-3.5 px-4">
                    <span className="font-extrabold text-emerald-600">
                      {gw.latencyMs > 0 ? `${gw.latencyMs} ms` : 'N/A'}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 font-bold text-slate-700">{gw.certsCount} Active</td>
                  <td className="py-3.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onPing?.(gw.id)}
                      disabled={probingId === gw.id}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                    >
                      {probingId === gw.id ? 'Pinging...' : 'Ping Probe'}
                    </button>
=======
                    <StatusBadge variant={getStatusVariant(gw.status)} label={gw.status} />
                  </td>
                  <td className="py-3.5 px-4 font-mono font-bold text-slate-700">
                    {gw.version.startsWith('v') ? gw.version : `v${gw.version}`}
                  </td>
                  <td className="py-3.5 px-4 font-bold text-slate-700">{gw.certsCount} Active</td>
                  <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                    {gw.lastHeartbeat ? new Date(gw.lastHeartbeat).toLocaleString() : 'Never'}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={syncingId === gw.id}
                        onClick={() => onSyncAwsStatus(gw.id)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${syncingId === gw.id ? 'animate-spin' : ''}`} />
                        <span>Sync AWS</span>
                      </button>
                      <button
                        type="button"
                        disabled={upgradingId === gw.id}
                        onClick={() => onUpgradeGateway(gw.id)}
                        className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <ArrowUpCircle className="h-3 w-3" />
                        <span>{upgradingId === gw.id ? 'Dispatching...' : 'Upgrade'}</span>
                      </button>
                    </div>
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
