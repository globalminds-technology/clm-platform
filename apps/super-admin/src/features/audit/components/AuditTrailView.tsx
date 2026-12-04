import React from 'react';
import { StatusBadge, InfoBubble } from '@clm/ui';
import type { OperationalAuditEntry } from '../../../types';

interface AuditTrailViewProps {
  auditLogs: OperationalAuditEntry[];
}

export const AuditTrailView: React.FC<AuditTrailViewProps> = ({ auditLogs }) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-extrabold text-[#0F172A]">Operational Technical Audit Trail</h3>
          <InfoBubble
            variant="info"
            title="Audit Trail"
            content="Immutable ledger of platform-level administrative actions, KMS rotations, and fleet commands. Tamper-proof append-only log for compliance and forensic investigation."
            iconClassName="h-3.5 w-3.5 text-slate-400"
            className="shrink-0"
          />
        </div>
      </div>

      <table className="w-full text-left text-xs">
        <thead className="bg-[#F8FAFC] text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider">
          <tr>
            <th className="py-3 px-4">Timestamp</th>
            <th className="py-3 px-4">Operator / Actor</th>
            <th className="py-3 px-4">Action</th>
            <th className="py-3 px-4">Target Resource</th>
            <th className="py-3 px-4 text-right">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 font-medium">
          {auditLogs.map((log) => (
            <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
              <td className="py-3 px-4 font-mono text-slate-500">{log.timestamp}</td>
              <td className="py-3 px-4 font-bold text-slate-800">{log.actor}</td>
              <td className="py-3 px-4 font-mono font-bold text-blue-700">{log.action}</td>
              <td className="py-3 px-4 text-slate-600">{log.target}</td>
              <td className="py-3 px-4 text-right">
                <StatusBadge variant="healthy" label={log.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
