import React, { useState } from 'react';
import { Zap, Search } from 'lucide-react';
import { type AuditLog } from '@clm/shared-types';

interface AuditLogTableProps {
  logs: AuditLog[];
}

export const AuditLogTable: React.FC<AuditLogTableProps> = ({ logs }) => {
  const [searchTerm, setSearchTerm] = useState('');

  const q = searchTerm.trim().toLowerCase();
  const filteredLogs = q
    ? logs.filter((log) => {
      const domainOrName = ((log.metadata as any)?.domain || (log.metadata as any)?.name || '').toLowerCase();
      return (
        log.action.toLowerCase().includes(q) ||
        log.resourceType.toLowerCase().includes(q) ||
        (log.actorEmail || log.actorType || '').toLowerCase().includes(q) ||
        domainOrName.includes(q)
      );
    })
    : logs;

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-0 sm:mr-3 mb-6 space-y-4">
        <div className="pb-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">
              Activity &amp; Audit History
            </h3>
            <p className="text-xs text-slate-500">
              Full chronological ledger of certificate operations, approvals, and gateway events.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search action, domain, or actor..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-xs focus:outline-none focus:border-blue-600"
            />
          </div>
        </div>

        <div className="space-y-3">
            {
              filteredLogs.length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-xs">
                  {logs.length === 0
                    ? 'No activity logs recorded yet. All certificate actions will appear here in chronological order.'
                    : `No audit events matched "${searchTerm}".`}
                </div>
              ) : (
                  filteredLogs.map((log) => (
                    <div
                      key={log.id}
                      className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-100 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="h-8 w-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                          <Zap className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-xs text-[#0F172A] break-words">{log.action}</div>
                          <div className="text-[11px] text-slate-500 break-words">
                            {log.resourceType}
                            {(log.metadata as any)?.domain || (log.metadata as any)?.name
                              ? `: ${(log.metadata as any)?.domain || (log.metadata as any)?.name}`
                              : ''}
                          </div>
                        </div>
                      </div>
                      <div className="text-left text-[11px] sm:text-right">
                        <div className="font-semibold text-slate-700 break-all">{log.actorEmail || log.actorType}</div>
                        <div className="text-slate-400">{new Date(log.timestamp).toLocaleString()}</div>
                      </div>
                    </div>
                  ))
                )}
      </div>
      </div>
      );
};
