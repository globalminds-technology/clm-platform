import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { GatewaysModule } from '../gateways/gateways.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';

@Module({
  imports: [GatewaysModule, AuditLogsModule],
  controllers: [AdminController],
  providers: [AdminService],
  exports: [AdminService],
})
export class AdminModule {}
