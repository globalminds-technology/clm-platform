import { RequirePermission } from '../../shared/auth/permissions.decorator';
import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Permission, Role } from '@clm/shared-types';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { AdminService } from './admin.service';

@ApiTags('Admin Fleet & Platform Ops')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('fleet/overview')
  @ApiOperation({ summary: 'Cross-tenant fleet, cloud, and PostgreSQL health overview' })
  getFleetOverview() {
    return this.adminService.getFleetOverview();
  }

  @Get('fleet/gateways')
  @ApiOperation({ summary: 'List all gateways across all tenants' })
  listFleetGateways() {
    return this.adminService.listFleetGateways();
  }

  @Post('fleet/gateways/:id/sync-aws-status')
  @ApiOperation({ summary: 'Trigger AWS EC2 termination status sync for any gateway' })
  syncGatewayAwsStatus(@Param('id') id: string) {
    return this.adminService.syncGatewayAwsStatus(id);
  }

  @Post('fleet/gateways/:id/upgrade')
  @ApiOperation({ summary: 'Trigger rolling upgrade for any gateway in the fleet' })
  upgradeGateway(
    @Param('id') id: string,
    @Body() body: { targetVersion: string },
    @CurrentUser() user: any,
  ) {
    return this.adminService.upgradeGateway(id, body.targetVersion, user);
  }

  @Get('ca-providers/health')
  @ApiOperation({ summary: 'Get upstream CA provider API health and BYO-CA integration counts' })
  getCaProvidersHealth() {
    return this.adminService.getCaProvidersHealth();
  }

  @Get('audit/operational')
  @ApiOperation({ summary: 'Retrieve cross-tenant operational audit logs' })
  listOperationalAudit(
    @Query('limit') limit?: number,
    @Query('action') action?: string,
  ) {
    return this.adminService.listOperationalAuditLogs(
      limit ? Number(limit) : 100,
      action,
    );
  }

  // =========================================================================
  // SaaS Controller Endpoints (SAAS_OPERATOR & SUPER_ADMIN)
  // =========================================================================

  @Get('tenants')
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  @ApiOperation({ summary: 'List all customer organizations with usage and MRR' })
  listSaasTenants() {
    return this.adminService.listSaasTenants();
  }

  @Patch('tenants/:id/tier')
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  @ApiOperation({ summary: 'Update tenant subscription tier and quotas' })
  updateTenantTier(
    @Param('id') id: string,
    @Body() body: { tier: string; maxCertificates?: number; maxGateways?: number },
  ) {
    return this.adminService.updateTenantTier(id, body);
  }

  @Patch('tenants/:id/status')
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  @ApiOperation({ summary: 'Update tenant status (ACTIVE, SUSPENDED)' })
  updateTenantStatus(
    @Param('id') id: string,
    @Body() body: { status: string },
  ) {
    return this.adminService.updateTenantStatus(id, body.status);
  }

  @Get('billing/overview')
  @RequirePermission(Permission.PLATFORM_BILLING)
  @ApiOperation({ summary: 'Get metered billing overview and persisted invoices' })
  getBillingOverview() {
    return this.adminService.getBillingOverview();
  }

  @Post('billing/generate-invoices')
  @RequirePermission(Permission.PLATFORM_BILLING)
  @ApiOperation({ summary: 'Generate and persist monthly metered billing invoices' })
  generateBillingInvoices() {
    return this.adminService.generateBillingInvoices();
  }

  @Get('audit/regulatory')
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  @ApiOperation({ summary: 'Retrieve compliance and legal regulatory audit logs' })
  listRegulatoryAudit(@Query('limit') limit?: number) {
    return this.adminService.listRegulatoryAuditLogs(limit ? Number(limit) : 150);
  }
}
