import { Module, forwardRef } from '@nestjs/common';
import { CertificatesController } from './certificates.controller';
import { CertificatesService } from './certificates.service';
import { CertificatesRepository } from './certificates.repository';
import { CaDriverService } from './ca-driver.service';
import { InternalCaService } from './internal-ca.service';
import { PkiController } from './pki.controller';
import { TenancyModule } from '../../shared/tenancy/tenancy.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { CryptoModule } from '../../shared/crypto/crypto.module';
import { CloudAccountsModule } from '../cloud-accounts/cloud-accounts.module';
import { TenantsModule } from '../tenants/tenants.module';
import { GatewaysModule } from '../gateways/gateways.module';
import { CaIntegrationsModule } from '../ca-integrations/ca-integrations.module';
import { DnsModule } from '../issuance/dns/dns.module';

@Module({
  imports: [
    TenancyModule,
    DnsModule,
    AuditLogsModule,
    CryptoModule,
    forwardRef(() => CloudAccountsModule),
    TenantsModule,
    forwardRef(() => GatewaysModule),
    CaIntegrationsModule,
  ],
  controllers: [CertificatesController, PkiController],
  providers: [CertificatesService, CertificatesRepository, CaDriverService, InternalCaService],
  exports: [CertificatesService, CertificatesRepository, CaDriverService, InternalCaService],
})
export class CertificatesModule { }
