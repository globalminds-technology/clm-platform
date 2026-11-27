import React from 'react';
import { StatusBadge } from '@clm/ui';
import type { OperationalAuditEntry } from '../../../types';

interface AuditTrailViewProps {
  auditLogs: OperationalAuditEntry[];
  onRefresh?: () => void;
  loading?: boolean;
}

export const AuditTrailView: React.FC<AuditTrailViewProps> = ({
  auditLogs,
  onRefresh,
  loading,
}) => {
  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-5">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div>
          <h3 className="text-base font-extrabold text-[#0F172A]">Operational Technical Audit Trail</h3>
          <p className="text-xs text-slate-500">Immutable ledger of platform-level administrative actions, KMS rotations, and fleet commands.</p>
        </div>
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
        </div>
      ) : (
        <div className="overflow-x-auto">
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
      )}
    </div>
  );
};
