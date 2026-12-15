import { Module } from '@nestjs/common';
import { TenancyModule } from '../../../shared/tenancy/tenancy.module';
import { CryptoModule } from '../../../shared/crypto/crypto.module';
import { AuditLogsModule } from '../../audit-logs/audit-logs.module';
import { DnsService } from './dns.service';

@Module({
  imports: [TenancyModule, CryptoModule, AuditLogsModule],
  providers: [DnsService],
  exports: [DnsService],
})
export class DnsModule {}
