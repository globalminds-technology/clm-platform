import { Module, forwardRef } from '@nestjs/common';
import { GatewaysController } from './gateways.controller';
import { GatewayIngressController } from './gateway-ingress.controller';
import { GatewaysService } from './gateways.service';
import { GatewaysRepository } from './gateways.repository';
import { TenancyModule } from '../../shared/tenancy/tenancy.module';
import { CryptoModule } from '../../shared/crypto/crypto.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { CloudAccountsModule } from '../cloud-accounts/cloud-accounts.module';

@Module({
  imports: [TenancyModule, CryptoModule, AuditLogsModule, forwardRef(() => CloudAccountsModule)],
  controllers: [GatewaysController, GatewayIngressController],
  providers: [GatewaysService, GatewaysRepository],
  exports: [GatewaysService, GatewaysRepository],
})
export class GatewaysModule { }
