import { Module, forwardRef } from '@nestjs/common';
import { TenancyModule } from '../../shared/tenancy/tenancy.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { CertificatesModule } from '../certificates/certificates.module';
import { DnsModule } from './dns/dns.module';
import { IssuerOrdersService } from './issuer-orders.service';
import { IssuanceController } from './issuance.controller';
import { CloudInventoryModule } from './cloud/cloud-inventory.module';

@Module({
  imports: [TenancyModule, AuditLogsModule, DnsModule, CloudInventoryModule, forwardRef(() => CertificatesModule)],
  controllers: [IssuanceController],
  providers: [IssuerOrdersService],
  exports: [IssuerOrdersService, DnsModule],
})
export class IssuanceModule {}
