import { Module, forwardRef } from '@nestjs/common';
import { TenancyModule } from '../../shared/tenancy/tenancy.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { CertificatesModule } from '../certificates/certificates.module';
import { IssuanceModule } from '../issuance/issuance.module';
import { AcmeController, AcmeKeysController } from './acme.controller';
import { AcmeService } from './acme.service';

@Module({
  imports: [TenancyModule, AuditLogsModule, forwardRef(() => CertificatesModule), IssuanceModule],
  controllers: [AcmeController, AcmeKeysController],
  providers: [AcmeService],
})
export class AcmeModule {}
