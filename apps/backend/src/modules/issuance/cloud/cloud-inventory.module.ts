import { Module } from '@nestjs/common';
import { TenancyModule } from '../../../shared/tenancy/tenancy.module';
import { AuditLogsModule } from '../../audit-logs/audit-logs.module';
import { CloudInventoryService } from './cloud-inventory.service';

@Module({
  imports: [TenancyModule, AuditLogsModule],
  providers: [CloudInventoryService],
  exports: [CloudInventoryService],
})
export class CloudInventoryModule {}
