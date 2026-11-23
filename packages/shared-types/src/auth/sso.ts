import { Role } from './roles';

export interface KeycloakConfigResponse {
  realm: string;
  authServerUrl: string;
  clientIds: {
    superAdmin: string;
    saasController: string;
    tenantPortal: string;
    gatewayPortal: string;
  };
}

export interface GatewayJumpTokenRequest {
  gatewayId: string;
  gatewayHost?: string;
  gatewayPort?: number;
}

export interface GatewayJumpTokenResponse {
  jumpToken: string;
  jumpUrl: string;
  gatewayId: string;
  expiresInSeconds: number;
}

export interface GatewayJumpTokenPayload {
  sub: string;
  email: string;
  tenantId: string;
  gatewayId: string;
  role: Role;
  type: 'GATEWAY_SSO_JUMP';
  exp: number;
  iat: number;
}

export interface VerifyGatewayJumpTokenRequest {
  token: string;
  gatewayId?: string;
}

export interface VerifyGatewayJumpTokenResponse {
  valid: boolean;
  user: {
    id: string;
    email: string;
    tenantId: string;
    role: Role;
  };
  gatewayId: string;
  sessionToken: string;
}
