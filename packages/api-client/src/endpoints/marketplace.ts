import { type HttpClient } from '../http';
import type {
  BillingChangeKind,
  BillingTerm,
  BillingChangeRequest,
  CompleteMarketplaceOnboardingRequest,
  MarketplaceDimension,
  MarketplaceOnboardingInfo,
  MarketplaceOverview,
  MarketplaceSubscription,
  TenantBillingView,
  User,
} from '@clm/shared-types';

/** AWS Marketplace onboarding (public), tenant billing, and the owner's marketplace console. */
export class MarketplaceEndpoint {
  constructor(private http: HttpClient) {}

  // public onboarding (buyer coming from AWS Marketplace)
  onboardingInfo(token: string) {
    return this.http.get<MarketplaceOnboardingInfo>(`marketplace/aws/onboarding?token=${encodeURIComponent(token)}`);
  }
  completeOnboarding(data: CompleteMarketplaceOnboardingRequest) {
    return this.http.post<{ tenant: any; user: User; tokens: { accessToken: string; refreshToken: string; expiresIn: number } }>('marketplace/aws/onboarding/complete', data);
  }

  // tenant
  billing() {
    return this.http.get<TenantBillingView>('account/billing');
  }
  requestChange(data: { kind: BillingChangeKind; requestedTier?: string; term?: BillingTerm; message?: string }) {
    return this.http.post<TenantBillingView>('account/billing/change-requests', data);
  }
  withdrawChange(id: string) {
    return this.http.delete<TenantBillingView>(`account/billing/change-requests/${id}`);
  }

  // owner
  overview() {
    return this.http.get<MarketplaceOverview>('admin/marketplace');
  }
  syncSubscription(id: string) {
    return this.http.post<MarketplaceSubscription>(`admin/marketplace/subscriptions/${id}/sync`, {});
  }
  runMetering() {
    return this.http.post<{ recorded: number; sent: number; failed?: number; skipped?: string }>('admin/marketplace/metering/run', {});
  }
  upsertDimension(d: MarketplaceDimension) {
    return this.http.put<MarketplaceDimension[]>('admin/marketplace/dimensions', d);
  }
  updateChange(id: string, data: { status: BillingChangeRequest['status']; ownerNote?: string }) {
    return this.http.patch<BillingChangeRequest[]>(`admin/marketplace/change-requests/${id}`, data);
  }
}
