/** Phase 5: platform products (CLM, Monitoring) enabled per tenant and per substation. */
export type PlatformProductCode = 'CLM' | 'MONITORING';

export interface PlatformProduct {
  code: PlatformProductCode;
  name: string;
  description: string;
  status: 'AVAILABLE' | 'COMING_SOON' | 'RETIRED';
  runsOnSubstation: boolean;
}

export interface TenantProductState extends PlatformProduct {
  enabled: boolean;
  changedBy: string | null;
  changedAt: string | null;
}

export interface SubstationProducts {
  gatewayId: string;
  gatewayName: string;
  status: string;
  products: PlatformProductCode[];
}

export interface AccountOverview {
  tenant: { id: string; name: string; slug: string; status: string; tier: string; createdAt: string };
  products: TenantProductState[];
  counts: { users: number; ssoUsers: number; substations: number; certificates: number; identityProviders: number };
  passwordLoginEnabled: boolean;
  keycloakOrganization: string | null;
}
