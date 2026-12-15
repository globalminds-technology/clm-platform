import React, { useState } from 'react';
import { CheckCircle2, FileText } from 'lucide-react';
import { type Certificate } from '@clm/shared-types';
import { ApprovalInbox } from '../../requests';
import { ComplianceReportCard } from './ComplianceReportCard';

interface ComplianceViewProps {
  certs: Certificate[];
}

export const ComplianceView: React.FC<ComplianceViewProps> = ({ certs }) => {
  const [subTab, setSubTab] = useState<'APPROVALS' | 'REPORTS'>('APPROVALS');

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-6">
      {/* Top Header & Sub-tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">
            Approvals & Compliance Audits
          </h3>
          <p className="text-xs text-slate-500">
            Certificate request approvals and compliance checks run against your live inventory.
          </p>
        </div>

        {/* Sub-tab Navigation Pills */}
        <div className="flex items-center gap-1.5 bg-slate-100/80 p-1 rounded-2xl border border-slate-200/60 self-start sm:self-auto">
          <button
            onClick={() => setSubTab('APPROVALS')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              subTab === 'APPROVALS'
                ? 'bg-white text-blue-600 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Approvals</span>
          </button>

          <button
            onClick={() => setSubTab('REPORTS')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              subTab === 'REPORTS'
                ? 'bg-white text-blue-600 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Compliance Audits</span>
          </button>
        </div>
      </div>

      {/* Sub-tab Content */}
      {subTab === 'APPROVALS' && <ApprovalInbox />}
      {subTab === 'REPORTS' && <ComplianceReportCard certs={certs} />}
    </div>
  );
};
