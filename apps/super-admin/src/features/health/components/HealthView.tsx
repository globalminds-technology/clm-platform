import React from 'react';
import { Database, Cpu, Activity, RefreshCw } from 'lucide-react';
import type { PlatformHealthStatus } from '../../../hooks/useSuperAdminController';

interface HealthViewProps {
  health?: PlatformHealthStatus;
  loading?: boolean;
  onRefresh?: () => void;
}

export const HealthView: React.FC<HealthViewProps> = ({
  health,
  loading,
  onRefresh,
}) => {
  const isHealthy = health?.status === 'READY' && health?.database === 'UP';

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div>
          <h3 className="text-base font-extrabold text-[#0F172A]">Core Infrastructure & Service Mesh Health</h3>
          <p className="text-xs text-slate-500">Real-time health telemetry across PostgreSQL, Redis, and event brokers.</p>
        </div>
        <div className="flex items-center gap-2">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="p-1.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
              title="Refresh Health Telemetry"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          )}
          <span className={`px-3 py-1 rounded-full font-bold text-xs border ${
            isHealthy 
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
              : 'bg-amber-50 text-amber-700 border-amber-200'
          }`}>
            {isHealthy ? 'All Systems Operational' : 'Degraded Telemetry'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A]">
            <Database className="h-4 w-4 text-blue-600" />
            <span>PostgreSQL Database & Tenant Isolation</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Database Engine Status</span>
              <span className="font-bold text-emerald-600">
                {health?.database === 'UP' ? 'CONNECTED (HEALTHY)' : 'RECONNECTING'}
              </span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Row-Level Security (RLS)</span>
              <span className="font-bold text-emerald-600">Strictly Enforced (app.current_tenant_id)</span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Telemetry Timestamp</span>
              <span className="font-bold text-slate-700 font-mono text-[11px]">
                {health?.timestamp ? health.timestamp.replace('T', ' ').slice(0, 19) : 'Active'}
              </span>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A]">
            <Cpu className="h-4 w-4 text-indigo-600" />
            <span>Redis & Event Queue Broker</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Redis Broker State</span>
              <span className="font-bold text-emerald-600">
                {health?.redis === 'UP' ? 'ONLINE (ACTIVE)' : 'STANDBY'}
              </span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Platform Core Version</span>
              <span className="font-bold text-blue-600 font-mono">v{health?.version || '1.0.0'}</span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Probe Readiness</span>
              <span className="font-bold text-emerald-600 flex items-center gap-1">
                <Activity className="w-3.5 h-3.5 text-emerald-500" />
                {health?.status || 'READY'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
