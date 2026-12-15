/** Phase 4: DNS automation, issuer orders, cloud locations, ACME keys. */

export type DnsProviderKind = 'ROUTE53' | 'CLOUDFLARE' | 'GODADDY' | 'NAMECHEAP' | 'AZURE_DNS' | 'GCP_DNS' | 'OCI_DNS';

export interface DnsProviderAccount {
  id: string;
  provider: DnsProviderKind;
  name: string;
  zones: string[];
  status: string;
  lastError: string | null;
  createdAt: string;
}

export interface CreateDnsProviderRequest {
  provider: DnsProviderKind;
  name: string;
  zones?: string[];
  credentials: Record<string, unknown>;
}

export interface DnsRecordView {
  id: string;
  name: string;
  type: 'TXT' | 'CNAME';
  value: string;
  /** AUTO = published through a DNS provider; MANUAL = the user must create it */
  mode: 'AUTO' | 'MANUAL';
  status: 'PENDING' | 'PUBLISHED' | 'VERIFIED' | 'FAILED' | 'REMOVED' | string;
  zone: string | null;
  providerName: string | null;
  errorMessage: string | null;
}

export interface IssuerOrderView {
  id: string;
  provider: string;
  externalOrderId: string | null;
  names: string[];
  status: 'PENDING_DCV' | 'PENDING_ISSUANCE' | 'ISSUED' | 'FAILED' | 'CANCELLED';
  costCents: number | null;
  purchasedFrom: string | null;
  issuedBy: string | null;
  errorMessage: string | null;
  placementLabel: string | null;
  certificateId: string;
  createdAt: string;
  dnsRecords: DnsRecordView[];
}

export interface IssuerBalance {
  provider: string;
  supported: boolean;
  balanceCents: number | null;
  error?: string;
}

export interface CertificateLocation {
  id: string;
  certificateId: string;
  domain: string;
  cloudAccountId: string | null;
  cloudAccountName: string | null;
  provider: string;
  accountRef: string | null;
  region: string | null;
  resourceId: string;
  inUse: boolean | null;
  exportable: boolean | null;
  lastSeenAt: string;
}

export interface CloudInventoryResult {
  cloudAccountId: string;
  provider: string;
  scanned: number;
  newCertificates: number;
  locations: number;
  removedLocations: number;
  errors: string[];
}

export interface AcmeEabKey {
  id: string;
  kid: string;
  name: string;
  productId: string | null;
  productName: string | null;
  issuer: string;
  allowedNames: string[];
  maxValidityDays: number;
  status: 'ACTIVE' | 'REVOKED';
  usedAt: string | null;
  accounts: number;
  createdBy: string | null;
  createdAt: string;
}

export interface CreateAcmeEabKeyRequest {
  name: string;
  productId?: string;
  issuer?: string;
  allowedNames?: string[];
  maxValidityDays?: number;
}

/** Returned once; the HMAC key is never shown again. */
export interface CreatedAcmeEabKey {
  id: string;
  kid: string;
  hmacKey: string;
  maxValidityDays: number;
}
