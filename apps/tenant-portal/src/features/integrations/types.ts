import { CaProvider } from '@clm/shared-types';

export type IntegrationCategory = 'PUBLIC_CA' | 'ACME' | 'CLOUD' | 'PRIVATE_PKI';

/** The page's sections, in display order. */
export const INTEGRATION_SECTIONS: { id: IntegrationCategory; title: string; description: string }[] = [
  { id: 'PUBLIC_CA', title: 'Public certificate authorities', description: 'Paid, publicly trusted certificates (DV, OV, EV) bought through the CA\'s API.' },
  { id: 'ACME', title: 'Free & ACME certificate authorities', description: 'Automatic issuing and renewal over the ACME standard, mostly free.' },
  { id: 'CLOUD', title: 'Cloud certificate services', description: 'Certificates issued and stored by your cloud provider.' },
  { id: 'PRIVATE_PKI', title: 'Private & internal CAs', description: 'Your own company CA for internal servers, devices and mTLS.' },
];

export interface ProviderCatalogItem {
  provider: CaProvider;
  name: string;
  category: IntegrationCategory;
  categoryLabel: string;
  tagline: string;
  brandColor: string;
  brandBg: string;
  logoType: string;
  docsUrl?: string;
}

export const CATALOG_PROVIDERS: ProviderCatalogItem[] = [
  // 1. Public CAs
  {
    provider: CaProvider.DIGICERT,
    name: 'DigiCert',
    category: 'PUBLIC_CA',
    categoryLabel: 'Public certificate authorities',
    tagline: 'CertCentral API automation for enterprise TLS, OV, & EV certificates',
    brandColor: '#0066CC',
    brandBg: '#EBF4FE',
    logoType: 'digicert',
  },
  {
    provider: CaProvider.SECTIGO,
    name: 'Sectigo',
    category: 'PUBLIC_CA',
    categoryLabel: 'Public certificate authorities',
    tagline: 'Sectigo Certificate Manager (SCM) REST automation',
    brandColor: '#26B573',
    brandBg: '#EDFAF3',
    logoType: 'sectigo',
  },
  {
    provider: CaProvider.GLOBALSIGN,
    name: 'GlobalSign',
    category: 'PUBLIC_CA',
    categoryLabel: 'Public certificate authorities',
    tagline: 'Atlas & MSSL cloud CA for automated domain validation',
    brandColor: '#003366',
    brandBg: '#E6EFF7',
    logoType: 'globalsign',
  },
  {
    provider: CaProvider.GODADDY,
    name: 'GoDaddy',
    category: 'PUBLIC_CA',
    categoryLabel: 'Public certificate authorities',
    tagline: 'GoDaddy Developer API for automated standard & wildcard SSL',
    brandColor: '#00A6A6',
    brandBg: '#E6F7F7',
    logoType: 'godaddy',
  },
  {
    provider: CaProvider.THE_SSL_STORE,
    name: 'The SSL Store',
    category: 'PUBLIC_CA',
    categoryLabel: 'Public certificate authorities',
    tagline: 'Wholesale multi-vendor certificate provisioner & partner API',
    brandColor: '#2B3890',
    brandBg: '#ECEEFB',
    logoType: 'sslstore',
  },
  {
    provider: CaProvider.EMSIGN,
    name: 'emSign',
    category: 'PUBLIC_CA',
    categoryLabel: 'Public certificate authorities',
    tagline: 'eMudhra global trust services and enterprise PKI APIs',
    brandColor: '#6A1B9A',
    brandBg: '#F3E5F5',
    logoType: 'emsign',
  },

  // 2. ACME Integrations
  {
    provider: CaProvider.NAMECHEAP,
    name: 'Namecheap',
    category: 'PUBLIC_CA',
    categoryLabel: 'Public certificate authorities',
    tagline: 'Buy Sectigo PositiveSSL certificates with wallet balance checks and automatic DNS (CNAME) validation',
    brandColor: '#DE3723',
    brandBg: '#FDECEA',
    logoType: 'namecheap',
  },
  {
    provider: CaProvider.LETS_ENCRYPT,
    name: "Let's Encrypt",
    category: 'ACME',
    categoryLabel: "Free & ACME certificate authorities",
    tagline: 'Automated RFC 8555 DV certificates with optional EAB',
    brandColor: '#E77E23',
    brandBg: '#FEF4EB',
    logoType: 'letsencrypt',
  },
  {
    provider: CaProvider.ZEROSSL,
    name: 'ZeroSSL',
    category: 'ACME',
    categoryLabel: "Free & ACME certificate authorities",
    tagline: 'Zero-config ACME & REST issuing with External Account Binding',
    brandColor: '#0084FF',
    brandBg: '#E6F3FF',
    logoType: 'zerossl',
  },
  {
    provider: CaProvider.BUYPASS,
    name: 'Buypass Go SSL',
    category: 'ACME',
    categoryLabel: "Free & ACME certificate authorities",
    tagline: 'European Qualified Trust Service Provider (eIDAS compliant ACME)',
    brandColor: '#0072CE',
    brandBg: '#E5F1FA',
    logoType: 'buypass',
  },
  {
    provider: CaProvider.TELIA,
    name: 'Telia',
    category: 'ACME',
    categoryLabel: "Free & ACME certificate authorities",
    tagline: 'Nordic enterprise ACME authority for automated server certificates',
    brandColor: '#990099',
    brandBg: '#F8E6F8',
    logoType: 'telia',
  },
  {
    provider: CaProvider.CUSTOM_ACME,
    name: 'New ACME (Custom)',
    category: 'ACME',
    categoryLabel: "Free & ACME certificate authorities",
    tagline: 'Connect any RFC 8555 directory URL (Step-CA, Smallstep, Boulder)',
    brandColor: '#475569',
    brandBg: '#F1F5F9',
    logoType: 'custom_acme',
  },

  // 3. Private, Cloud & Enterprise PKI
  {
    provider: CaProvider.MSCA,
    name: 'Microsoft AD CS',
    category: 'PRIVATE_PKI',
    categoryLabel: 'Private & internal CAs',
    tagline: 'Microsoft Active Directory Certificate Services (AD CS / NDES / SCEP)',
    brandColor: '#0078D4',
    brandBg: '#E5F2FB',
    logoType: 'msca',
  },
  {
    provider: CaProvider.AWS_PCA,
    name: 'AWS Private CA',
    category: 'PRIVATE_PKI',
    categoryLabel: 'Private & internal CAs',
    tagline: 'AWS Private Certificate Authority (ACM-PCA) & IAM integration',
    brandColor: '#FF9900',
    brandBg: '#FFF5E6',
    logoType: 'aws',
  },
  {
    provider: CaProvider.AZURE_KEYVAULT,
    name: 'Azure Key Vault',
    category: 'CLOUD',
    categoryLabel: 'Cloud certificate services',
    tagline: 'Azure Key Vault Managed Certificate Authority & Secrets integration',
    brandColor: '#0089D6',
    brandBg: '#E6F3FB',
    logoType: 'azure',
  },
  {
    provider: CaProvider.VAULT,
    name: 'HashiCorp Vault',
    category: 'PRIVATE_PKI',
    categoryLabel: 'Private & internal CAs',
    tagline: 'Vault PKI Secrets Engine for high-speed dynamic mTLS & ephemeral certs',
    brandColor: '#000000',
    brandBg: '#F3F4F6',
    logoType: 'vault',
  },
  {
    provider: CaProvider.KUBERNETES,
    name: 'Kubernetes cert-manager',
    category: 'PRIVATE_PKI',
    categoryLabel: 'Private & internal CAs',
    tagline: 'cert-manager Ingress Controller & K8s ClusterIssuer synchronization',
    brandColor: '#326CE5',
    brandBg: '#EAF0FC',
    logoType: 'kubernetes',
  },
  {
    provider: CaProvider.AWS_ACM,
    name: 'AWS Certificate Manager',
    category: 'CLOUD',
    categoryLabel: 'Cloud certificate services',
    tagline: 'Public ACM certificates with DNS validation; exportable certificates are delivered to substations encrypted',
    brandColor: '#FF9900',
    brandBg: '#FFF5E6',
    logoType: 'aws',
  },
  {
    provider: CaProvider.GCP_CERTIFICATE_MANAGER,
    name: 'Google Certificate Manager',
    category: 'CLOUD',
    categoryLabel: 'Cloud certificate services',
    tagline: 'Google-managed certificates with DNS authorizations (key stays in Google Cloud)',
    brandColor: '#4285F4',
    brandBg: '#EAF1FE',
    logoType: 'gcp',
  },
  {
    provider: CaProvider.OCI_CERTIFICATES,
    name: 'OCI Certificates',
    category: 'CLOUD',
    categoryLabel: 'Cloud certificate services',
    tagline: 'Oracle Cloud private CA certificates, exported and delivered encrypted to substations',
    brandColor: '#C74634',
    brandBg: '#FBECEA',
    logoType: 'oci',
  },
];
