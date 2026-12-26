import { Module, forwardRef } from '@nestjs/common';
import { TenancyModule } from '../../shared/tenancy/tenancy.module';
import { MailModule } from '../../shared/mail/mail.module';
import { LifecycleSchedulerService } from './lifecycle-scheduler.service';
import { LifecycleSchedulerController } from './lifecycle-scheduler.controller';
import { CertificatesModule } from '../certificates/certificates.module';
import { GatewaysModule } from '../gateways/gateways.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { WorkflowModule } from '../workflow/workflow.module';

@Module({
  imports: [
    TenancyModule,
    MailModule,
    NotificationsModule,
    forwardRef(() => CertificatesModule),
    forwardRef(() => GatewaysModule),
    forwardRef(() => WorkflowModule),
  ],
  controllers: [LifecycleSchedulerController],
  providers: [LifecycleSchedulerService],
  exports: [LifecycleSchedulerService],
})
export class LifecycleSchedulerModule {}

