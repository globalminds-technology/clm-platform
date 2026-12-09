import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { KeycloakConfigResponse } from '@clm/shared-types';

@Injectable()
export class SsoService {
  constructor(
    private readonly configService: ConfigService,
  ) {}

  getKeycloakConfig(): KeycloakConfigResponse {
    return {
      realm: this.configService.get<string>('KEYCLOAK_REALM', 'clm-realm'),
      authServerUrl: this.configService.get<string>('KEYCLOAK_URL', 'http://localhost:8085'),
      clientIds: {
        superAdmin: 'clm-super-admin',
        saasController: 'clm-saas-controller',
        tenantPortal: 'clm-tenant-portal',
      },
    };
  }
}
