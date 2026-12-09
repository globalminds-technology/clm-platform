import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { AuthModule } from '../../shared/auth/auth.module';
import { IdentityService } from '../identity/identity.service';
import { KeycloakClient } from '../identity/keycloak.client';
import { PlatformProductsService } from './platform-products.service';
import { AccountController, OwnerProductsController, SsoLoginController } from './account.controller';

@Module({
  imports: [AuditLogsModule, AuthModule],
  controllers: [AccountController, OwnerProductsController, SsoLoginController],
  providers: [PlatformProductsService, IdentityService, KeycloakClient],
  exports: [PlatformProductsService, IdentityService],
})
export class AccountModule {}
