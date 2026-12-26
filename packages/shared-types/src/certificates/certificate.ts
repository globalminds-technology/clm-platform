import { CertStatus, KeyAlgorithm, ValidationMethod, CertificateTrackingMode } from './cert-status';
import type { CertificateCoverage } from './coverage';
import type { CaIntegration } from '../ca-integrations';

export interface Certificate {
  id: string;
  tenantId: string;
  domain: string;
  sans: string[];
  status: CertStatus;
  keyAlgorithm: KeyAlgorithm;
  trackingMode?: CertificateTrackingMode;
  issuer: string;
  /** Null until the certificate has been issued or imported. */
  serialNumber: string | null;
  fingerprintSha256: string | null;
  notBefore: string | null;
  notAfter: string | null;
  daysRemaining: number | null;
  autoRenew: boolean;
  renewBeforeDays: number;
  gatewayId?: string | null;
  caIntegrationId?: string | null;
  cloudAccountId?: string | null;
  deploymentTargetType?: string;
  revocationReason?: string | null;
  revokedAt?: string | null;
  /** After revoking: PUBLISHED (internal CA CRL/OCSP) or ACTION_REQUIRED (revoke at the public CA too). */
  caRevocationStatus?: 'PUBLISHED' | 'ACTION_REQUIRED' | 'NOT_ISSUED' | null;
  caRevocationDetail?: string | null;
  deployTargetCount: number;
  lastRenewedAt?: string | null;
  certificatePem?: string | null;
  /** The CA certificates that go with it, when stored apart from certificatePem. */
  certificateChainPem?: string | null;
  /** What CertFlow does with this certificate. Null when revoked. */
  coverage?: CertificateCoverage | null;
  /** It is on a substation, or a request made it: it renews through a request, never directly. */
  renewsByRequest?: boolean;
  /** The owner keeps the key and gave a CSR that every renewal repeats. */
  hasRenewalCsr?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CertificateDetail extends Certificate {
  publicKeyPem?: string;
  deploymentTargets: Array<{
    id: string;
    targetType: string;
    targetName: string;
    status: string;
    lastDeployedAt?: string | null;
  }>;
}

export interface LiveTlsProbeResult {
  domain: string;
  port: number;
  subject: string;
  issuer: string;
  sans: string[];
  notBefore: string;
  notAfter: string;
  daysRemaining: number;
  serialNumber: string;
  fingerprintSha256: string;
  keyAlgorithm: string;
  isExpired: boolean;
}

export interface CreateCertificateRequest {
  domain: string;
  sans?: string[];
  keyAlgorithm: KeyAlgorithm;
  validationMethod: ValidationMethod;
  trackingMode?: CertificateTrackingMode;
  autoRenew?: boolean;
  renewBeforeDays?: number;
  gatewayId?: string;
  caIntegrationId?: string;
  cloudAccountId?: string;
  deploymentTargetType?: string;
  issuer?: string;
  notBefore?: string;
  notAfter?: string;
  serialNumber?: string;
  fingerprintSha256?: string;
  certificatePem?: string;
}

export interface ReprobeCertificateResponse {
  success: boolean;
  message: string;
  isUpdated: boolean;
  probedDomain: string;
  previousDaysRemaining: number | null;
  currentDaysRemaining: number | null;
  certificate: Certificate;
}


export interface RenewalContextResponse {
  certificateId: string;
  domain: string;
  sans: string[];
  currentKeyAlgorithm: KeyAlgorithm;
  currentIssuer: string;
  daysRemaining: number | null;
  organizationMetadata: {
    organizationName: string;
    department?: string;
    country: string;
    state?: string;
    locality?: string;
    contactEmail?: string;
  };
  connectedCloudAccounts: Array<{
    id: string;
    name: string;
    provider: 'AWS' | 'AZURE' | 'GCP';
    region?: string;
    maskedSecret: string;
    awsAccountId?: string;
    azureTenantId?: string;
    gcpProjectId?: string;
  }>;
  suggestedValidationMethod: ValidationMethod;
  subscriptionTier: string;
  isPaidPlan: boolean;
  maxCertificates: number;
  currentCertificatesCount: number;
  allowedCaProviders: string[];
  connectedCaIntegrations?: CaIntegration[];
  currentCaIntegrationId?: string;
  currentCloudAccountId?: string;
}

export interface RenewCertificateRequest {
  forceRenew?: boolean;
  renewBeforeDays?: number;
  keyAlgorithm?: KeyAlgorithm;
  caIntegrationId?: string;
  cloudAccountId?: string;
  csrOverridePem?: string;
  caProvider?: 'LETS_ENCRYPT' | 'DIGICERT' | 'SECTIGO' | 'AWS_ACM';
}

export interface RevokeCertificateRequest {
  reason:
  'KEY_COMPROMISE' | 'CA_COMPROMISE' | 'SUPERSEDED' | 'CESSATION_OF_OPERATION' | 'UNSPECIFIED';
  comments?: string;
}

export interface CertificateFilterParams {
  domain?: string;
  status?: CertStatus;
  issuer?: string;
  expiringWithinDays?: number;
  gatewayId?: string;
}

export interface ZeroTrustAuditResponse {
  zeroTrustCompliant: boolean;
  totalManagedCertificates: number;
  privateKeysInControlPlane: number;
  privateKeyStorageEngine: string;
  storageEnforcement: string;
  csrGenerationModel: string;
  auditPassed: boolean;
  verifiedAt: string;
  guarantees: string[];
}
