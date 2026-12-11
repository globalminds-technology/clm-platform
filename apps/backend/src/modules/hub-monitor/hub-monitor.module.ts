import { Module } from '@nestjs/common';
import { HubMonitorController } from './hub-monitor.controller';
import { HubMonitorService } from './hub-monitor.service';

@Module({
  controllers: [HubMonitorController],
  providers: [HubMonitorService],
})
export class HubMonitorModule {}
