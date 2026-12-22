import { type HttpClient } from '../http';
import {
  type User,
  type AuthSession,
  type RegisterTenantRequest,
  type ForgotPasswordRequest,
  type ForgotPasswordResponse,
  type ResetPasswordRequest,
  type ResetPasswordResponse,
  type KeycloakConfigResponse,
  type SsoDiscoveryResponse,
  type SsoCallbackRequest,
} from '@clm/shared-types';

export interface LoginRequest {
  email: string;
  password: string;
}

export class AuthEndpoint {
  constructor(private http: HttpClient) {}

  login(data: LoginRequest): Promise<AuthSession> {
    return this.http.post<AuthSession>('auth/login', data);
  }

  registerTenant(data: RegisterTenantRequest): Promise<any> {
    return this.http.post<any>('auth/register-tenant', data);
  }

  forgotPassword(data: ForgotPasswordRequest): Promise<ForgotPasswordResponse> {
    return this.http.post<ForgotPasswordResponse>('auth/forgot-password', data);
  }

  resetPassword(data: ResetPasswordRequest): Promise<ResetPasswordResponse> {
    return this.http.post<ResetPasswordResponse>('auth/reset-password', data);
  }

  logout(): Promise<void> {
    return this.http.post<void>('auth/logout');
  }

  checkEmail(email: string): Promise<{ exists: boolean; message: string }> {
    return this.http.get<{ exists: boolean; message: string }>(`auth/check-email?email=${encodeURIComponent(email)}`);
  }

  getMe(): Promise<User> {
    return this.http.get<User>('auth/me');
  }

  me(): Promise<{ user: User; tenant: any; enabledProducts?: string[]; permissions?: string[] }> {
    return this.http.get('auth/me');
  }

  /** Home-IdP discovery: with PKCE params it also returns the Keycloak authorization URL. */
  ssoDiscover(q: { email: string; client?: string; redirectUri?: string; codeChallenge?: string; state?: string }): Promise<SsoDiscoveryResponse> {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => !!v) as [string, string][]);
    return this.http.get<SsoDiscoveryResponse>(`auth/sso/discover?${p}`);
  }

  ssoCallback(data: SsoCallbackRequest): Promise<{ tokens: AuthSession['tokens']; user: User }> {
    return this.http.post('auth/sso/callback', data);
  }

  getKeycloakConfig(): Promise<KeycloakConfigResponse> {
    return this.http.get<KeycloakConfigResponse>('auth/sso/config');
  }
}




