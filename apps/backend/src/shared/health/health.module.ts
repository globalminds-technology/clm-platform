import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { KeycloakClient } from '../../modules/identity/keycloak.client';

@Module({
  controllers: [HealthController],
  providers: [HealthService, KeycloakClient],
})
export class HealthModule {}
