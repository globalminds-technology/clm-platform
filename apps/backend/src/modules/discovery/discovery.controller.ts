import { RequireProduct } from '../../shared/auth/product.decorator';
import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Role } from '@clm/shared-types';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { DiscoveryService, type DiscoveredInstallationRecord } from './discovery.service';

@ApiTags('Discovery')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireProduct('CLM')
@Controller('discovery')
export class DiscoveryController {
  constructor(private readonly discoveryService: DiscoveryService) {}

  @Get('jobs')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY)
  @ApiOperation({ summary: 'List persisted network discovery jobs for the tenant' })
  async listJobs(@CurrentTenant() tenantId: string) {
    return this.discoveryService.listJobs(tenantId);
  }

  @Post('jobs')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Create a persisted network discovery job' })
  async createJob(
    @CurrentTenant() tenantId: string,
    @Body() body: { id?: string; name: string; targets: string; ports?: string; gateway?: string },
  ) {
    return this.discoveryService.createJob(tenantId, body);
  }

  @Patch('jobs/:id')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Update a network discovery job status or run stats' })
  async updateJob(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() body: { status?: 'IDLE' | 'RUNNING'; lastRunAt?: string; installationsFound?: number },
  ) {
    return this.discoveryService.updateJob(tenantId, id, body);
  }

  @Delete('jobs/:id')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Delete a network discovery job' })
  async deleteJob(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.discoveryService.deleteJob(tenantId, id);
  }

  @Get('installations')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY)
  @ApiOperation({ summary: 'List discovered TLS installations persisted in PostgreSQL' })
  async listInstallations(@CurrentTenant() tenantId: string) {
    return this.discoveryService.listInstallations(tenantId);
  }

  @Post('installations')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Persist a discovered TLS installation in PostgreSQL' })
  async upsertInstallation(
    @CurrentTenant() tenantId: string,
    @Body() body: DiscoveredInstallationRecord,
  ) {
    return this.discoveryService.upsertInstallation(tenantId, body);
  }
}
