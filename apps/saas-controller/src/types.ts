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
  dedicatedMainGateways?: number;
  onPremMainGateways?: number;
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

export type TabType = 'tenants' | 'gateway' | 'subscriptions' | 'billing' | 'releases' | 'compliance';
