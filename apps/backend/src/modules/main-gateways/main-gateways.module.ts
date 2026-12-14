import { Module } from '@nestjs/common';
import { TenancyModule } from '../../shared/tenancy/tenancy.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { GatewaysModule } from '../gateways/gateways.module';
import { MainGatewaysService } from './main-gateways.service';
import { MainGatewaysAdminController, MainGatewaysController, MainGatewaysIngressController } from './main-gateways.controller';

@Module({
  imports: [TenancyModule, AuditLogsModule, GatewaysModule],
  controllers: [MainGatewaysController, MainGatewaysIngressController, MainGatewaysAdminController],
  providers: [MainGatewaysService],
})
export class MainGatewaysModule {}
