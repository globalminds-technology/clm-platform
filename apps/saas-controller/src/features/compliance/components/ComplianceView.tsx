import React from 'react';
import { Download } from 'lucide-react';
import { CardHeaderRow, InfoBubble, StatusBadge } from '@clm/ui';
import type { Organization, ProductType } from '../../../types';

interface ComplianceViewProps {
  organizations: Organization[];
  selectedProduct: ProductType;
  regulatoryLogs: any[];
}

export const ComplianceView: React.FC<ComplianceViewProps> = ({
  organizations,
  selectedProduct,
  regulatoryLogs,
}) => {
  const handleExportJson = () => {
    const pkg = {
      exportTimestamp: new Date().toISOString(),
      standard: 'SOC2 Type II / ISO 27001 Cryptographic Assurance',
      zeroTrustBoundary: {
        saasControlPlanePrivateKeysCount: 0,
        privateKeyResidency: 'STRICTLY_CUSTOMER_EDGE_VPC_ONLY',
        keyIsolationPolicy: 'POSIX_0600_LOCAL_ENCRYPTED_KEYSTORE',
        tlsCertificateStorage: 'PUBLIC_X509_METADATA_ONLY',
        encryptionAtRest: 'AES-256-GCM_ENVELOPE',
      },
      productSubscriptions: {
        activeCoreTenants: organizations.length,
        pqcSuiteEnabled: selectedProduct === 'pqc',
        cloudSecurityAudited: true,
      },
      regulatoryAuditEvents: regulatoryLogs,
    };

    const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clm-regulatory-audit-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const headers = ['Timestamp', 'Tenant', 'Actor', 'Action', 'ResourceType', 'ResourceId'];
    const rows = regulatoryLogs.map((l) => [
      l.timestamp,
      l.tenantName,
      l.actor,
      l.action,
      l.resourceType,
      l.resourceId,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clm-regulatory-audit-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 mr-0 sm:mr-3">
      <div className="bg-white rounded-[28px] soft-card p-6 space-y-4">
        <CardHeaderRow
          heading={
            <>
              <h3 className="text-base font-bold text-slate-900">Regulatory Audit &amp; SOC2 Assurance</h3>
              <InfoBubble
                variant="info"
                title="Regulatory Audit & SOC2 Assurance"
                content="PostgreSQL audit_logs filtered for compliance and legal events (CERT_ISSUED, CERT_REVOKED, CERT_RENEWED, USER_ROLE_CHANGED, TENANT_CREATED)."
                iconClassName="h-3.5 w-3.5 text-slate-400"
                className="shrink-0"
              />
            </>
          }
          actions={
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="whitespace-nowrap px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="primary-gradient-btn flex items-center gap-2 whitespace-nowrap px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Export JSON</span>
              </button>
            </>
          }
        />

        {regulatoryLogs.length === 0 ? (
          <div className="py-10 text-center text-xs font-semibold text-slate-400">
            No regulatory audit events recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-semibold uppercase border-y border-slate-100">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Tenant</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Compliance Event</th>
                  <th className="py-3 px-4 text-right">Resource</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {regulatoryLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/50">
                    <td className="py-3 px-4 font-mono text-slate-500">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900">{log.tenantName}</td>
                    <td className="py-3 px-4 text-slate-700">{log.actor}</td>
                    <td className="py-3 px-4">
                      <StatusBadge variant="healthy" label={log.action} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-500">
                      {log.resourceType}:{log.resourceId}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
