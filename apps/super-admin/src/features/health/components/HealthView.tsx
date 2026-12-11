import React from 'react';
import { Database, Cpu } from 'lucide-react';
import { CardHeaderRow, InfoBubble } from '@clm/ui';
import type { AdminFleetOverview } from '@clm/api-client';

interface HealthViewProps {
  overview: AdminFleetOverview | null;
}

export const HealthView: React.FC<HealthViewProps> = ({ overview }) => {
  const db = overview?.infrastructure?.database;
  const gw = overview?.gateways;
  const certs = overview?.certificates;
  const tenants = overview?.tenants;

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-0 sm:mr-3 mb-6 space-y-5">
      <CardHeaderRow
        className="pb-4"
        heading={
          <>
            <h3 className="text-base font-extrabold text-[#0F172A]">
              Core Infrastructure &amp; Service Mesh Health
            </h3>
            <InfoBubble
              variant="info"
              title="Infrastructure Health"
              content="Live PostgreSQL connection pool, query latency, RLS status, and cross-tenant fleet counts."
              iconClassName="h-3.5 w-3.5 text-slate-400"
              className="shrink-0"
            />
          </>
        }
        actions={
          <span className="whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
            {db?.status === 'UP' ? 'All Systems Operational' : 'Checking Telemetry...'}
          </span>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A]">
            <Database className="h-4 w-4 text-blue-600" />
            <span>PostgreSQL Database &amp; Tenant Isolation</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Connection Pool (Total / Idle / Waiting)</span>
              <span className="font-bold text-emerald-600">
                {db ? `${db.poolTotal} / ${db.poolIdle} / ${db.poolWaiting}` : '—'}
              </span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Row-Level Security (RLS)</span>
              <span className="font-bold text-emerald-600">
                {db?.rlsEnforced ? 'Enforced (app.current_tenant_id)' : '—'}
              </span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Live Query Latency</span>
              <span className="font-bold text-emerald-600">
                {db ? `${db.latencyMs} ms` : '—'}
              </span>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-3">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A]">
            <Cpu className="h-4 w-4 text-indigo-600" />
            <span>Cross-Tenant Control Plane Inventory</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Active Tenant Organizations</span>
              <span className="font-bold text-slate-800">
                {tenants ? `${tenants.active} / ${tenants.total}` : '—'}
              </span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Fleet Gateways (Online / Offline / Terminated)</span>
              <span className="font-bold text-blue-600">
                {gw ? `${gw.online} / ${gw.offline} / ${gw.terminated_in_aws}` : '—'}
              </span>
            </div>
            <div className="flex justify-between p-2 rounded-xl bg-white border border-slate-100">
              <span className="text-slate-500">Managed Certificates (Active / Total)</span>
              <span className="font-bold text-emerald-600">
                {certs ? `${certs.active} / ${certs.total}` : '—'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
