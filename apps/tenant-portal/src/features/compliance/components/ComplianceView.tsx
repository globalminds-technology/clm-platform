import React from 'react';
import { type Certificate } from '@clm/shared-types';
import { ComplianceReportCard } from './ComplianceReportCard';

interface ComplianceViewProps {
  certs: Certificate[];
}

export const ComplianceView: React.FC<ComplianceViewProps> = ({ certs }) => (
  <div className="bg-white rounded-[28px] soft-card p-6 mr-3 mb-6 space-y-6">
    <div className="pb-4 border-b border-slate-100">
      <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">Compliance Audits</h3>
      <p className="text-xs text-slate-500">Compliance checks run against your live inventory. Certificate request approvals are under Requests &amp; Approvals.</p>
    </div>
    <ComplianceReportCard certs={certs} />
  </div>
);
