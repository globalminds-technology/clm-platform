export enum CaProvider {
  // Public CAs
  DIGICERT = 'DIGICERT',
  SECTIGO = 'SECTIGO',
  GLOBALSIGN = 'GLOBALSIGN',
  GODADDY = 'GODADDY',
  THE_SSL_STORE = 'THE_SSL_STORE',
  EMSIGN = 'EMSIGN',

  // ACME Directories
  LETS_ENCRYPT = 'LETS_ENCRYPT',
  ZEROSSL = 'ZEROSSL',
  BUYPASS = 'BUYPASS',
  TELIA = 'TELIA',
  CUSTOM_ACME = 'CUSTOM_ACME',

  // Private, Cloud & Enterprise PKI
  MSCA = 'MSCA',
  AWS_PCA = 'AWS_PCA',
  AZURE_KEYVAULT = 'AZURE_KEYVAULT',
  VAULT = 'VAULT',
  KUBERNETES = 'KUBERNETES',

  // Resellers & cloud-managed issuers (Phase 4)
  NAMECHEAP = 'NAMECHEAP',
  AWS_ACM = 'AWS_ACM',
  GCP_CERTIFICATE_MANAGER = 'GCP_CERTIFICATE_MANAGER',
  OCI_CERTIFICATES = 'OCI_CERTIFICATES',
}

export enum CaIntegrationStatus {
  ACTIVE = 'ACTIVE',
  REVOKED = 'REVOKED',
  ERROR = 'ERROR',
}

export interface CaIntegration {
  id: string;
  tenantId: string;
  provider: CaProvider;
  name: string;
  accountEmail?: string | null;
  externalAccountBindingId?: string | null;
  maskedSecret: string;
  isDefault: boolean;
  status: CaIntegrationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCaIntegrationRequest {
  provider: CaProvider;
  name: string;
  accountEmail?: string;
  externalAccountBindingId?: string;
  eabHmacKey?: string;
  acmeDirectoryUrl?: string;
  digicertApiKey?: string;
  digicertContainerId?: string;
  sectigoUsername?: string;
  sectigoPassword?: string;
  sectigoCustomerUri?: string;
  apiKey?: string;
  apiSecret?: string;
  awsPcaArn?: string;
  awsCloudAccountId?: string;
  azureVaultUri?: string;
  azureTenantId?: string;
  azureClientId?: string;
  azureClientSecret?: string;
  vaultAddress?: string;
  vaultToken?: string;
  mscaServerUrl?: string;
  mscaTemplateName?: string;
  k8sClusterUrl?: string;
  k8sNamespace?: string;
  /** Provider-specific settings for resellers/cloud issuers (see ISSUER_CREDENTIAL_FIELDS). */
  credentials?: Record<string, unknown>;
  isDefault?: boolean;
}

/** Credential/setting fields per reseller or cloud issuer; secret fields are never returned. */
export const ISSUER_CREDENTIAL_FIELDS: Record<string, { key: string; label: string; secret?: boolean; optional?: boolean; multiline?: boolean }[]> = {
  NAMECHEAP: [
    { key: 'apiUser', label: 'API user' },
    { key: 'apiKey', label: 'API key', secret: true },
    { key: 'clientIp', label: 'Whitelisted client IP' },
    { key: 'userName', label: 'Account user name', optional: true },
    { key: 'adminEmail', label: 'Admin email', optional: true },
    { key: 'productType', label: 'Product (default PositiveSSL)', optional: true },
    { key: 'sandbox', label: 'Sandbox (true/false)', optional: true },
  ],
  GODADDY: [
    { key: 'apiKey', label: 'API key' },
    { key: 'apiSecret', label: 'API secret', secret: true },
    { key: 'contactEmail', label: 'Contact email' },
    { key: 'contactPhone', label: 'Contact phone', optional: true },
    { key: 'ote', label: 'OTE test environment (true/false)', optional: true },
  ],
  GLOBALSIGN: [
    { key: 'apiKey', label: 'Atlas API key' },
    { key: 'apiSecret', label: 'Atlas API secret', secret: true },
    { key: 'mtlsCertPem', label: 'mTLS certificate (PEM)', multiline: true },
    { key: 'mtlsKeyPem', label: 'mTLS private key (PEM)', secret: true, multiline: true },
    { key: 'baseUrl', label: 'API base URL', optional: true },
    { key: 'unitPrice', label: 'Price per certificate (USD)', optional: true },
  ],
  AWS_ACM: [
    { key: 'cloudAccountId', label: 'Cloud account (AWS)' },
    { key: 'region', label: 'Region', optional: true },
    { key: 'exportable', label: 'Exportable certificate (true/false)', optional: true },
  ],
  GCP_CERTIFICATE_MANAGER: [
    { key: 'cloudAccountId', label: 'Cloud account (GCP)' },
    { key: 'location', label: 'Location (default global)', optional: true },
  ],
  AZURE_KEYVAULT: [
    { key: 'vaultUri', label: 'Vault URI' },
    { key: 'cloudAccountId', label: 'Cloud account (Azure)', optional: true },
    { key: 'issuerName', label: 'Issuer name (Self, DigiCert, GlobalSign)', optional: true },
  ],
  OCI_CERTIFICATES: [
    { key: 'cloudAccountId', label: 'Cloud account (OCI)' },
    { key: 'compartmentOcid', label: 'Compartment OCID' },
    { key: 'certificateAuthorityOcid', label: 'Certificate authority OCID' },
    { key: 'region', label: 'Region', optional: true },
  ],
};
