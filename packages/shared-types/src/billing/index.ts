/** Phase 6: AWS Marketplace (SaaS) billing. */
export type MarketplaceSubscriptionStatus = 'PENDING_ONBOARDING' | 'ACTIVE' | 'UNSUBSCRIBE_PENDING' | 'CANCELLED' | 'FAILED' | 'EXPIRED';
export type MarketplacePricingModel = 'CONTRACT' | 'USAGE' | 'CONTRACT_WITH_USAGE';
export type BillingTerm = 'ONE_TIME' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'MULTI_YEAR';
export type BillingChangeKind = 'UPGRADE' | 'DOWNGRADE' | 'RENEWAL' | 'TERM_CHANGE' | 'CANCEL';
export type BillingChangeStatus = 'OPEN' | 'OFFER_SENT' | 'DONE' | 'DECLINED' | 'WITHDRAWN';

export interface MarketplaceEntitlement {
  dimension: string;
  value: number | boolean | string | null;
  expiresAt: string | null;
}

export interface MarketplaceSubscription {
  id: string;
  tenantId: string | null;
  tenantName?: string | null;
  provider: 'AWS';
  customerAwsAccountId: string | null;
  productCode: string;
  licenseArn: string | null;
  status: MarketplaceSubscriptionStatus;
  pricingModel: MarketplacePricingModel;
  entitlements: MarketplaceEntitlement[];
  contractExpiresAt: string | null;
  lastEntitlementSyncAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface MarketplaceDimension {
  dimension: string;
  name: string;
  kind: 'CONTRACT' | 'METERED';
  tier: string | null;
  maxCertificates: number | null;
  maxGateways: number | null;
  metric: 'CERTIFICATES' | 'SUBSTATIONS' | 'PAID_CA_ORDERS' | null;
  includedUnits: number;
  enabled: boolean;
}

export interface MeteringRecord {
  id: string;
  tenantId: string;
  tenantName?: string | null;
  usageHour: string;
  dimension: string;
  quantity: number;
  status: 'PENDING' | 'ACCEPTED' | 'DUPLICATE' | 'FAILED' | 'EXPIRED';
  meteringRecordId: string | null;
  error: string | null;
  attempts: number;
  sentAt: string | null;
}

export interface BillingChangeRequest {
  id: string;
  tenantId: string;
  tenantName?: string | null;
  kind: BillingChangeKind;
  requestedTier: string | null;
  term: BillingTerm | null;
  message: string | null;
  status: BillingChangeStatus;
  ownerNote: string | null;
  requestedBy: string | null;
  handledBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TenantBillingView {
  channel: 'DIRECT' | 'AWS_MARKETPLACE';
  tier: string;
  maxCertificates: number;
  maxGateways: number;
  subscription: MarketplaceSubscription | null;
  metering: MeteringRecord[];
  changeRequests: BillingChangeRequest[];
}

export interface MarketplaceOverview {
  configured: boolean;
  productCode: string | null;
  subscriptions: MarketplaceSubscription[];
  metering: { last24h: Record<string, number>; lastAcceptedAt: string | null; failing: MeteringRecord[] };
  dimensions: MarketplaceDimension[];
  changeRequests: BillingChangeRequest[];
  events: { id: string; source: string; eventType: string; customerAwsAccountId: string | null; processedAt: string | null; error: string | null; receivedAt: string }[];
}

export interface MarketplaceOnboardingInfo {
  productCode: string;
  customerAwsAccountId: string | null;
  plan: string | null;
  pricingModel: MarketplacePricingModel;
  contractExpiresAt: string | null;
  expiresAt: string;
}

export interface CompleteMarketplaceOnboardingRequest {
  token: string;
  organizationName: string;
  adminEmail: string;
  adminFirstName: string;
  adminLastName?: string;
  password: string;
}
