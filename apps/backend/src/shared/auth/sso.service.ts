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
      realm: this.configService.get<string>('KEYCLOAK_REALM', 'clm'),
      // Browsers sign in here, so this is the public address (KEYCLOAK_URL may be an internal one).
      authServerUrl: (
        this.configService.get<string>('KEYCLOAK_PUBLIC_URL') ||
        this.configService.get<string>('KEYCLOAK_URL') ||
        'http://localhost:8085'
      ).replace(/\/$/, ''),
      clientIds: {
        superAdmin: 'clm-super-admin',
        saasController: 'clm-saas-controller',
        tenantPortal: 'clm-tenant-portal',
      },
    };
  }
}
