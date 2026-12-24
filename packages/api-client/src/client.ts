import { HttpClient, type HttpClientConfig } from './http';
import { CertificatesEndpoint } from './endpoints/certificates';
import { GatewaysEndpoint } from './endpoints/gateways';
import { TenantsEndpoint } from './endpoints/tenants';
import { DeploymentsEndpoint } from './endpoints/deployments';
import { AuditEndpoint } from './endpoints/audit';
import { AuthEndpoint } from './endpoints/auth';
import { UsersEndpoint } from './endpoints/users';
import { PlansEndpoint } from './endpoints/plans';
import { CloudAccountsEndpoint } from './endpoints/cloud-accounts';
import { CaIntegrationsEndpoint } from './endpoints/ca-integrations';
import { SchedulerEndpoint } from './endpoints/scheduler';
import { AdminEndpoint } from './endpoints/admin';
import { DomainsEndpoint } from './endpoints/domains';
import { WorkflowEndpoint } from './endpoints/workflow';
import { IssuanceEndpoint } from './endpoints/issuance';
import { AccountEndpoint } from './endpoints/account';
import { MarketplaceEndpoint } from './endpoints/marketplace';
import { SecurityEndpoint } from './endpoints/security';
import { NotificationsEndpoint } from './endpoints/notifications';

export type ApiClientConfig = Partial<HttpClientConfig>;

export interface ApiClient {
  certificates: CertificatesEndpoint;
  gateways: GatewaysEndpoint;
  tenants: TenantsEndpoint;
  deployments: DeploymentsEndpoint;
  audit: AuditEndpoint;
  auth: AuthEndpoint;
  users: UsersEndpoint;
  plans: PlansEndpoint;
  cloudAccounts: CloudAccountsEndpoint;
  caIntegrations: CaIntegrationsEndpoint;
  scheduler: SchedulerEndpoint;
  admin: AdminEndpoint;
  domains: DomainsEndpoint;
  workflow: WorkflowEndpoint;
  issuance: IssuanceEndpoint;
  account: AccountEndpoint;
  marketplace: MarketplaceEndpoint;
  security: SecurityEndpoint;
  notifications: NotificationsEndpoint;
  http: HttpClient;
  setDefaultHeaders?: (headers: Record<string, string>) => void;
}

export function createApiClient(config: ApiClientConfig = {}): ApiClient {
  const http = new HttpClient({
    baseUrl: config.baseUrl || 'http://localhost:4000/api/v1',
    getAuthToken: config.getAuthToken,
    onUnauthorized: config.onUnauthorized,
    defaultHeaders: config.defaultHeaders,
    appId: config.appId,
    onTokenRefreshed: config.onTokenRefreshed,
  });

  return {
    http,
    setDefaultHeaders: (headers: Record<string, string>) => http.setDefaultHeaders(headers),
    certificates: new CertificatesEndpoint(http),
    gateways: new GatewaysEndpoint(http),
    tenants: new TenantsEndpoint(http),
    deployments: new DeploymentsEndpoint(http),
    audit: new AuditEndpoint(http),
    auth: new AuthEndpoint(http),
    users: new UsersEndpoint(http),
    plans: new PlansEndpoint(http),
    cloudAccounts: new CloudAccountsEndpoint(http),
    caIntegrations: new CaIntegrationsEndpoint(http),
    scheduler: new SchedulerEndpoint(http),
    admin: new AdminEndpoint(http),
    domains: new DomainsEndpoint(http),
    workflow: new WorkflowEndpoint(http),
    issuance: new IssuanceEndpoint(http),
    account: new AccountEndpoint(http),
    marketplace: new MarketplaceEndpoint(http),
    security: new SecurityEndpoint(http),
    notifications: new NotificationsEndpoint(http),
  };
}

