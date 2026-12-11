import { Module } from '@nestjs/common';
import { HubMonitorController } from './hub-monitor.controller';
import { HubMonitorService } from './hub-monitor.service';
import { TenantMainGatewayController } from './tenant-main-gateway.controller';
import { TenantMainGatewayService } from './tenant-main-gateway.service';

@Module({
  controllers: [HubMonitorController, TenantMainGatewayController],
  providers: [HubMonitorService, TenantMainGatewayService],
})
export class HubMonitorModule {}
