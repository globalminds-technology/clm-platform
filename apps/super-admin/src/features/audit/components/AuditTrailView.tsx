import React, { useState } from 'react';
import { CardHeaderRow, StatusBadge, InfoBubble } from '@clm/ui';
import type { AdminOperationalAuditEntry } from '@clm/api-client';

interface AuditTrailViewProps {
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

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-0 sm:mr-3 mb-6 space-y-5">
      <CardHeaderRow
        className="pb-4"
        heading={
          <>
            <h3 className="text-base font-extrabold text-[#0F172A]">Operational Technical Audit Trail</h3>
            <InfoBubble
              variant="info"
              title="Audit Trail"
              content="PostgreSQL audit_logs filtered for operational fleet, gateway, deployment, and CA reseller events."
              iconClassName="h-3.5 w-3.5 text-slate-400"
              className="shrink-0"
            />
          </>
        }
        actions={
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="whitespace-nowrap px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white focus:outline-none focus:border-blue-600"
          >
            {OP_EVENTS.map((ev) => (
              <option key={ev} value={ev}>
                {ev === 'ALL' ? 'All Operational Events' : ev}
              </option>
            ))}
          </select>
        }
      />

      {filtered.length === 0 ? (
        <div className="py-12 text-center text-xs font-semibold text-slate-400">
          No operational audit events recorded yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-[#F8FAFC] text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Tenant</th>
                <th className="py-3 px-4">Operator / Actor</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Target Resource</th>
                <th className="py-3 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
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
