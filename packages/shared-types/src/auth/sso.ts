export interface KeycloakConfigResponse {
  realm: string;
  authServerUrl: string;
  clientIds: {
    superAdmin: string;
    saasController: string;
    tenantPortal: string;
  };
}


// ---------------------------------------------------------------- Phase 5: customer IdPs via Keycloak organizations
export type IdentityProviderKind = 'ENTRA_ID' | 'GOOGLE' | 'AWS_IAM_IDENTITY_CENTER' | 'AD_FS' | 'OKTA' | 'OIDC' | 'SAML';

export interface TenantIdentityProvider {
  id: string;
  alias: string;
  kind: IdentityProviderKind;
  protocol: 'OIDC' | 'SAML';
  displayName: string;
  domains: string[];
  /** non-secret settings: issuer / discoveryUrl / clientId (OIDC), metadataUrl / entityId (SAML) */
  config: Record<string, string>;
  hasSecret: boolean;
  groupsClaim: string | null;
  defaultRole: string;
  status: 'PENDING' | 'ACTIVE' | 'ERROR' | 'DISABLED';
  lastError: string | null;
  lastLoginAt: string | null;
  /** Redirect URI to register in the customer's IdP */
  redirectUri: string;
  /** SAML: our service-provider entity id / metadata */
  spEntityId?: string;
  spMetadataUrl?: string;
  createdAt: string;
}

export interface CreateIdentityProviderRequest {
  kind: IdentityProviderKind;
  displayName: string;
  domains: string[];
  /** OIDC: tenantId (Entra), issuer or discoveryUrl, clientId, clientSecret. SAML: metadataUrl. */
  config: Record<string, string>;
  clientSecret?: string;
  groupsClaim?: string;
  defaultRole?: string;
}

export interface SsoGroupMapping {
  id: string;
  idpGroup: string;
  role: string;
  productId: string | null;
  productName?: string | null;
  productRole: 'OWNER' | 'APPROVER' | 'MANAGER' | 'CREATOR' | 'VIEWER' | null;
}

export interface SsoDiscoveryResponse {
  /** true when the email domain belongs to a tenant IdP: continue with SSO */
  sso: boolean;
  /** false when the tenant turned password login off */
  passwordAllowed: boolean;
  authorizationUrl?: string;
  idpAlias?: string;
  idpName?: string;
}

export interface SsoCallbackRequest {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  /** which portal is completing the login (selects the Keycloak client) */
  client?: 'tenant-portal' | 'saas-controller';
}
