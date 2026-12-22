import React, { useState } from 'react';
import { StatusBadge, InfoBubble } from '@clm/ui';
import type { AdminOperationalAuditEntry } from '@clm/api-client';

interface AuditTrailViewProps {
<<<<<<< HEAD
  auditLogs: OperationalAuditEntry[];
  onRefresh?: () => void;
  loading?: boolean;
}

export const AuditTrailView: React.FC<AuditTrailViewProps> = ({
  auditLogs,
  onRefresh,
  loading,
}) => {
=======
  auditLogs: AdminOperationalAuditEntry[];
}

const OP_EVENTS = [
  'ALL',
  'GATEWAY_ENROLLED',
  'GATEWAY_OFFLINE',
  'GATEWAY_UPGRADED',
  'COMMAND_DISPATCHED',
  'CERT_DEPLOY_FAILED',
  'VENDOR_TOP_UP',
  'VENDOR_ORDER_CREATED',
];

export const AuditTrailView: React.FC<AuditTrailViewProps> = ({ auditLogs }) => {
  const [actionFilter, setActionFilter] = useState<string>('ALL');

  const filtered =
    actionFilter === 'ALL'
      ? auditLogs
      : auditLogs.filter((log) => log.action === actionFilter);

>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-extrabold text-[#0F172A]">Operational Technical Audit Trail</h3>
          <InfoBubble
            variant="info"
            title="Audit Trail"
            content="PostgreSQL audit_logs filtered for operational fleet, gateway, deployment, and CA reseller events."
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
              {loading ? 'Refreshing...' : 'Refresh Ledger'}
            </button>
          )}
          <span className="px-3 py-1 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs">
            Events Logged: {auditLogs.length}
          </span>
        </div>
      </div>

      {loading && auditLogs.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400 font-medium animate-pulse">
          Loading operational audit ledger from immutable datastore...
        </div>
      ) : auditLogs.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400 font-medium">
          No audit events recorded yet.
=======

        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white focus:outline-none focus:border-blue-600"
        >
          {OP_EVENTS.map((ev) => (
            <option key={ev} value={ev}>
              {ev === 'ALL' ? 'All Operational Events' : ev}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="py-12 text-center text-xs font-semibold text-slate-400">
          No operational audit events recorded yet.
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Timestamp</th>
<<<<<<< HEAD
=======
                <th className="py-3 px-4">Tenant</th>
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
                <th className="py-3 px-4">Operator / Actor</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Target Resource</th>
                <th className="py-3 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
<<<<<<< HEAD
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 font-mono text-slate-500">{log.timestamp}</td>
                  <td className="py-3 px-4 font-bold text-slate-800">{log.actor}</td>
                  <td className="py-3 px-4 font-mono font-bold text-blue-700">{log.action}</td>
                  <td className="py-3 px-4 text-slate-600">{log.target}</td>
                  <td className="py-3 px-4 text-right">
                    <StatusBadge variant="healthy" label={log.status} />
=======
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 font-mono text-slate-500">
                    {new Date(log.timestamp).toLocaleString()}
                  </td>
                  <td className="py-3 px-4 font-semibold text-slate-700">{log.tenantName}</td>
                  <td className="py-3 px-4 font-bold text-slate-800">{log.actor}</td>
                  <td className="py-3 px-4 font-mono font-bold text-blue-700">{log.action}</td>
                  <td className="py-3 px-4 font-mono text-slate-600">{log.target}</td>
                  <td className="py-3 px-4 text-right">
                    <StatusBadge
                      variant={log.status === 'FAILED' ? 'critical' : 'healthy'}
                      label={log.status}
                    />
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
