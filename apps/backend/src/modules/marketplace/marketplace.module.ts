import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { TenantsModule } from '../tenants/tenants.module';
import { AuthModule } from '../../shared/auth/auth.module';
import { AwsMarketplaceClient } from './aws-marketplace.client';
import { MarketplaceService } from './marketplace.service';
import { MarketplacePublicController, OwnerMarketplaceController, TenantBillingController } from './marketplace.controller';

@Module({
  imports: [AuditLogsModule, TenantsModule, AuthModule],
  controllers: [MarketplacePublicController, TenantBillingController, OwnerMarketplaceController],
  providers: [AwsMarketplaceClient, MarketplaceService],
  exports: [MarketplaceService],
})
export class MarketplaceModule {}
