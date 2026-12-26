export type CertRequestType = 'NEW' | 'RENEWAL' | 'IMPORT';
export type CertType = 'SINGLE' | 'WILDCARD' | 'SAN' | 'INTERNAL';
export type ApplyMode = 'AUTO' | 'MANUAL' | 'SCHEDULED';
export type CertRequestStatus =
  | 'PENDING_ASSIGNMENT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'ISSUING'
  | 'ISSUED'
  | 'FAILED'
  | 'CANCELLED';
export type PlacementStatus =
  | 'PENDING'
  | 'KEY_PENDING'
  | 'ISSUING'
  | 'ISSUED'
  | 'AWAITING_APPLY'
  | 'SCHEDULED'
  | 'DEPLOYING'
  | 'DEPLOYED'
  | 'FAILED';

export interface ProductMember {
  userId: string;
  email: string;
  name: string;
  role: 'OWNER' | 'APPROVER';
}

export interface Product {
  id: string;
  name: string;
  description: string | null;
  budgetCents: number | null;
  budgetPeriod: 'MONTH' | 'QUARTER' | 'YEAR';
  spentThisPeriodCents: number;
  approvalsRequired: number;
  autoApproveRenewals: boolean;
  members: ProductMember[];
  domains: string[];
  createdAt: string;
}

export interface UpsertProductRequest {
  name: string;
  description?: string | null;
  budgetCents?: number | null;
  budgetPeriod?: 'MONTH' | 'QUARTER' | 'YEAR';
  approvalsRequired?: number;
  autoApproveRenewals?: boolean;
  members?: { userId: string; role: 'OWNER' | 'APPROVER' }[];
  domains?: string[];
}

export interface DomainEntry {
  id: string;
  name: string;
  productId: string | null;
  productName: string | null;
  status: 'ASSIGNED' | 'UNASSIGNED';
  autoCreated: boolean;
  createdAt: string;
}

export interface PlacementInput {
  /** "DC", "DR", "CDN" ... unique per certificate */
  label: string;
  gatewayId: string;
  /** One of INSTALL_PROFILES */
  profile?: string;
  certPath?: string;
  keyPath?: string;
  chainPath?: string;
  bundlePath?: string;
  verifyHost?: string;
  verifyPort?: number;
  /** Windows: LocalMachine store (My, WebHosting) */
  storeName?: string;
  /** IIS site, SNI host header, binding IP ("*") and port */
  site?: string;
  hostHeader?: string;
  bindingIp?: string;
  bindingPort?: number;
  /** MS SQL Server instance (MSSQLSERVER) */
  sqlInstance?: string;
  /** Tomcat PKCS#12 keystore path */
  keystorePath?: string;
  /** Kubernetes TLS secret */
  namespace?: string;
  secretName?: string;
}

/** Where a substation can install a certificate. */
export const INSTALL_PROFILES = ['NGINX', 'APACHE', 'FILE', 'POSTGRESQL', 'MONGODB', 'HAPROXY', 'TOMCAT', 'KUBERNETES', 'IIS', 'WINDOWS_STORE', 'MSSQL'] as const;
export const WINDOWS_PROFILES = ['IIS', 'WINDOWS_STORE', 'MSSQL'];

/** Placement fields kept per placement and sent to the substation. */
export const PLACEMENT_TARGET_FIELDS = [
  'certPath', 'keyPath', 'chainPath', 'bundlePath', 'verifyHost', 'verifyPort',
  'storeName', 'site', 'hostHeader', 'bindingIp', 'bindingPort', 'sqlInstance', 'keystorePath', 'namespace', 'secretName',
] as const;

export interface SubmitCertificateRequest {
  certType: CertType;
  commonName: string;
  sans?: string[];
  keyAlgorithm?: 'ECDSA_P256' | 'ECDSA_P384' | 'RSA_2048' | 'RSA_4096';
  /** 'INTERNAL' or a CA integration id */
  issuer: string;
  productId?: string;
  /** Empty for a cloud CA that keeps the key, or together with csrPem. */
  placements: PlacementInput[];
  /** No target: signed as it is, now and at each renewal. The key stays with the owner. */
  csrPem?: string;
  applyMode: ApplyMode;
  applyAt?: string;
  justification?: string;
}

export interface ImportCertificateRequest {
  certificatePem: string;
  chainPem?: string;
  /** Encrypted for each placement's substation on receipt; never stored in clear. Leave out without placements. */
  privateKeyPem?: string;
  productId?: string;
  /** Empty = only track the certificate. */
  placements: PlacementInput[];
  applyMode: ApplyMode;
  applyAt?: string;
  justification?: string;
}

export interface PolicyCheck {
  name: string;
  passed: boolean;
  severity: 'BLOCK' | 'WARN';
  detail: string;
}

export interface RequestApproval {
  approverEmail: string;
  decision: 'APPROVE' | 'REJECT' | 'AUTO';
  comment: string | null;
  createdAt: string;
}

export interface Placement {
  id: string;
  label: string;
  gatewayId: string | null;
  gatewayName: string | null;
  profile: string;
  overrides: Record<string, unknown>;
  /** Where the certificate files will be written on the server (profile defaults plus overrides). */
  installPaths?: Record<string, string>;
  status: PlacementStatus;
  keyId: string | null;
  fingerprintSha256: string | null;
  deployedFingerprint: string | null;
  notAfter: string | null;
  lastJobId: string | null;
  errorMessage: string | null;
  deployedAt: string | null;
  /** Set when the substation confirmed over HTTPS that the server now serves this certificate. */
  verifiedAt?: string | null;
  verifyNote?: string | null;
  /** What the substation did to the web-server config, in plain words. */
  webServerNote?: string | null;
}

export interface CertificateRequestSummary {
  id: string;
  requestType: CertRequestType;
  certType: CertType;
  commonName: string;
  sans: string[];
  keyAlgorithm: string;
  issuer: string;
  productId: string | null;
  productName: string | null;
  status: CertRequestStatus;
  approvalsRequired: number;
  approvalsReceived: number;
  estimatedCostCents: number | null;
  applyMode: ApplyMode;
  applyAt: string | null;
  requestedByEmail: string | null;
  certificateId: string | null;
  errorMessage: string | null;
  createdAt: string;
  /** true when the current user may approve or reject it now */
  canDecide: boolean;
}

export interface CertificateRequestDetail extends CertificateRequestSummary {
  justification: string | null;
  policy: { passed: boolean; checks: PolicyCheck[] };
  approvals: RequestApproval[];
  approvers: ProductMember[];
  placements: Placement[];
  budget: { budgetCents: number | null; period: string; spentCents: number; remainingCents: number | null } | null;
}
