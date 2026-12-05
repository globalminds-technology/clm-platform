export interface Organization {
  id: string;
  name: string;
  slug: string;
  tier: string;
  status: string;
  maxCertificates?: number;
  maxGateways?: number;
  activeCerts: number;
  activeGateways: number;
  onlineGateways?: number;
  paidCaOrders?: number;
  billingChannel?: string;
  mrr: string;
  joinedAt: string;
}

export interface Release {
  version: string;
  releasedAt: string;
  channel: string;
  downloadUrl: string;
  sha256: string;
  summary: string;
  cvePatches: string[];
  adoptionRate: string;
}

export type ProductType = 'clm' | 'pqc' | 'cloud-sec';
export type TabType = 'tenants' | 'verifications' | 'subscriptions' | 'billing' | 'releases' | 'compliance';
