import { Module, forwardRef } from '@nestjs/common';
import { TenancyModule } from '../../shared/tenancy/tenancy.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { CertificatesModule } from '../certificates/certificates.module';
import { GatewaysModule } from '../gateways/gateways.module';
import { IssuanceModule } from '../issuance/issuance.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProductsService } from './products.service';
import { CertificateRequestsService } from './requests.service';
import { PlacementsService } from './placements.service';
import { ChecklistService } from './checklist.service';
import { CertificateRequestsController, ProductsController } from './workflow.controller';

@Module({
  imports: [TenancyModule, AuditLogsModule, forwardRef(() => CertificatesModule), forwardRef(() => GatewaysModule), forwardRef(() => IssuanceModule), NotificationsModule],
  controllers: [ProductsController, CertificateRequestsController],
  providers: [ProductsService, CertificateRequestsService, PlacementsService, ChecklistService],
  exports: [CertificateRequestsService, PlacementsService],
})
export class WorkflowModule {}
