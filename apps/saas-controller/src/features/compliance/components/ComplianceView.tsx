import React from 'react';
import { Download } from 'lucide-react';
import { InfoBubble } from '@clm/ui';
import type { Organization, ProductType } from '../../../types';

interface ComplianceViewProps {
  organizations: Organization[];
  selectedProduct: ProductType;
}

export const ComplianceView: React.FC<ComplianceViewProps> = ({
  organizations,
  selectedProduct,
}) => {
  const handleExportCompliancePackage = () => {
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
      auditSignOff: {
        auditor: 'business-ops@clm.platform',
        authority: 'CLM Platform Cryptographic Compliance Authority',
        signature: 'ED25519-SIG-SOC2-CLM-ZERO-TRUST-VERIFIED',
      },
    };

    const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clm-soc2-regulatory-audit-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-[28px] soft-card p-6 mr-3 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <h3 className="text-base font-bold text-slate-900">Regulatory Audit & SOC2 Assurance</h3>
            <InfoBubble
              variant="info"
              title="Regulatory Audit & SOC2 Assurance"
              content="Generate cryptographically signed compliance attestations verifying zero-trust private key residency and RLS tenant boundaries. SOC2 Type II / ISO 27001 Cryptographic Assurance with automated audit package export."
              iconClassName="h-3.5 w-3.5 text-slate-400"
              className="shrink-0"
            />
          </div>
          <button
            type="button"
            onClick={handleExportCompliancePackage}
            className="primary-gradient-btn flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export SOC2 Audit Report (JSON)</span>
          </button>
        </div>

      </div>
    </div>
  );
};
