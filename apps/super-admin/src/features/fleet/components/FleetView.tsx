import React from 'react';
import { StatusBadge } from '@clm/ui';
import type { GatewayTelemetry } from '../../../types';

interface FleetViewProps {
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
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div>
          <h3 className="text-base font-extrabold text-[#0F172A]">Enrolled Gateway Daemons</h3>
          <p className="text-xs text-slate-500">Cross-tenant infrastructure daemons connected via outbound mTLS tunnels.</p>
        </div>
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
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Gateway Name & Host</th>
                <th className="py-3 px-4">Provider</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Version</th>
                <th className="py-3 px-4">Roundtrip Latency</th>
                <th className="py-3 px-4">Managed Certs</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {gateways.map((gw) => (
                <tr key={gw.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3.5 px-4">
                    <div className="font-extrabold text-[#0F172A]">{gw.name}</div>
                    <div className="text-[11px] text-slate-400 font-mono">{gw.ip}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 font-mono font-bold text-[10px]">
                      {gw.provider}
                    </span>
                  </td>
                  <td className="py-3.5 px-4">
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
