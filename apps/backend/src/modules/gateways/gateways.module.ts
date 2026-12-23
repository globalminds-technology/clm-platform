import { Module, forwardRef } from '@nestjs/common';
import { GatewaysController } from './gateways.controller';
import { GatewayIngressController } from './gateway-ingress.controller';
import { GatewaysService } from './gateways.service';
import { SsmInstallService } from './ssm-install.service';
import { GatewaysRepository } from './gateways.repository';
import { TenancyModule } from '../../shared/tenancy/tenancy.module';
import { CryptoModule } from '../../shared/crypto/crypto.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { CloudAccountsModule } from '../cloud-accounts/cloud-accounts.module';
import { CertificatesModule } from '../certificates/certificates.module';
import { GatewayJobsService } from './gateway-jobs.service';
import { GatewayJobsController } from './gateway-jobs.controller';

@Module({
  imports: [TenancyModule, CryptoModule, AuditLogsModule, forwardRef(() => CloudAccountsModule), forwardRef(() => CertificatesModule)],
  controllers: [GatewaysController, GatewayJobsController, GatewayIngressController],
  providers: [GatewaysService, GatewaysRepository, GatewayJobsService, SsmInstallService],
  exports: [GatewaysService, GatewaysRepository, GatewayJobsService],
})
export class GatewaysModule { }
