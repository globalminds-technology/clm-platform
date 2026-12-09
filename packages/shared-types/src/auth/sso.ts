export interface KeycloakConfigResponse {
  realm: string;
  authServerUrl: string;
  clientIds: {
    superAdmin: string;
    saasController: string;
    tenantPortal: string;
  };
}

