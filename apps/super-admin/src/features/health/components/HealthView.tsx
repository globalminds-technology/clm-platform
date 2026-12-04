import React from 'react';
import { Database, Cpu } from 'lucide-react';
import { InfoBubble } from '@clm/ui';

export const HealthView: React.FC = () => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-extrabold text-[#0F172A]">Core Infrastructure & Service Mesh Health</h3>
          <InfoBubble
            variant="info"
            title="Infrastructure Health"
            content="Real-time health telemetry across PostgreSQL, Redis, and event brokers. Monitors connection pools, replication lag, cache hit rates, and uptime for zero-downtime operations."
            iconClassName="h-3.5 w-3.5 text-slate-400"
            className="shrink-0"
          />
        </div>
        <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 font-bold text-xs border border-emerald-200">
          All Systems Operational
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A]">
            <Database className="h-4 w-4 text-blue-600" />
            <span>PostgreSQL Database & Tenant Isolation</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Connection Pool</span>
              <span className="font-bold text-emerald-600">12 / 50 Active</span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Row-Level Security (RLS)</span>
              <span className="font-bold text-emerald-600">Strictly Enforced (app.current_tenant_id)</span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Replication Lag</span>
              <span className="font-bold text-emerald-600">&lt; 2 ms</span>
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
              <span className="text-slate-500">Redis Cache Hit Rate</span>
              <span className="font-bold text-emerald-600">98.4%</span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Pending Heartbeat Jobs</span>
              <span className="font-bold text-blue-600">0 queued</span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Uptime</span>
              <span className="font-bold text-slate-800">99.99%</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
