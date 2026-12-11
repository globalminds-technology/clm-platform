import { type HttpClient } from '../http';
import type {
  AccountOverview,
  CreateIdentityProviderRequest,
  PlatformProductCode,
  SsoGroupMapping,
  SubstationProducts,
  TenantIdentityProvider,
  TenantProductState,
} from '@clm/shared-types';

export interface IdentityState {
  keycloakConfigured: boolean;
  realm: string;
  issuer: string;
  providers: TenantIdentityProvider[];
  mappings: SsoGroupMapping[];
  passwordLoginEnabled: boolean;
  organization: string | null;
}

/** Tenant account console (products, identity) and the owner's per-tenant product switches. */
export class AccountEndpoint {
  constructor(private http: HttpClient) {}

  overview() { return this.http.get<AccountOverview>('account/overview'); }
  products() { return this.http.get<TenantProductState[]>('account/products'); }
  setProduct(code: PlatformProductCode, enabled: boolean) { return this.http.put<TenantProductState[]>(`account/products/${code}`, { enabled }); }
  substations() { return this.http.get<SubstationProducts[]>('account/substations'); }
  setSubstationProducts(gatewayId: string, products: PlatformProductCode[]) {
    return this.http.put<SubstationProducts[]>(`account/substations/${gatewayId}/products`, { products });
  }

  identity() { return this.http.get<IdentityState>('account/identity'); }
  createProvider(data: CreateIdentityProviderRequest) { return this.http.post<TenantIdentityProvider>('account/identity/providers', data); }
  updateProvider(id: string, data: Partial<CreateIdentityProviderRequest> & { enabled?: boolean }) {
    return this.http.patch<TenantIdentityProvider>(`account/identity/providers/${id}`, data);
  }
  syncProvider(id: string) { return this.http.post<TenantIdentityProvider>(`account/identity/providers/${id}/sync`, {}); }
  deleteProvider(id: string) { return this.http.delete<{ success: boolean }>(`account/identity/providers/${id}`); }
  addMapping(data: { idpGroup: string; role: string; productId?: string; productRole?: string }) {
    return this.http.post<SsoGroupMapping[]>('account/identity/mappings', data);
  }
  removeMapping(id: string) { return this.http.delete<SsoGroupMapping[]>(`account/identity/mappings/${id}`); }
  setPasswordLogin(enabled: boolean) { return this.http.put<{ passwordLoginEnabled: boolean }>('account/identity/password-login', { enabled }); }

  // owner area
  tenantProducts(tenantId: string) { return this.http.get<TenantProductState[]>(`admin/tenants/${tenantId}/products`); }
  setTenantProduct(tenantId: string, code: PlatformProductCode, enabled: boolean) {
    return this.http.put<TenantProductState[]>(`admin/tenants/${tenantId}/products/${code}`, { enabled });
  }
}
