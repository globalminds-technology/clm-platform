import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@clm/shared-types';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { RequireProduct } from '../../shared/auth/product.decorator';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { TenantMainGatewayService } from './tenant-main-gateway.service';

/** Customer "Main Gateway" overview (Tenant Portal). Read-only; same readers as the Gateways page. */
@ApiTags('Main Gateway')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireProduct('CLM')
@Controller('main-gateway')
export class TenantMainGatewayController {
  constructor(private readonly svc: TenantMainGatewayService) {}

  @Get('overview')
  @Roles(
    Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY,
    Role.CERT_MANAGER, Role.CERT_CREATOR, Role.APPROVER,
  )
  @ApiOperation({ summary: 'Certificates by location, expiries, sources, plan, substations and scheduled jobs' })
  overview(@CurrentTenant() tenantId: string) {
    return this.svc.overview(tenantId);
  }
}
