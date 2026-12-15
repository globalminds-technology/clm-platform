import { RequireProduct } from '../../shared/auth/product.decorator';
import { RequirePermission } from '../../shared/auth/permissions.decorator';
import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, Role } from '@clm/shared-types';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { GatewayJobsService } from './gateway-jobs.service';
import { CreateDiscoveryJobDto, UpdateGatewayPlacementDto } from './dto/gateway-jobs.dto';

const READERS = [Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY];
const OPERATORS = [Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.DEVOPS_ENGINEER, Role.SECURITY_LEAD];

@ApiTags('Gateway Jobs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireProduct('CLM')
@Controller('gateways/:gatewayId')
export class GatewayJobsController {
  constructor(private readonly jobs: GatewayJobsService) {}

  @Get('summary')
  @Roles(...READERS)
  @ApiOperation({ summary: 'Location, version, health, client certificate expiry and job counters' })
  summary(@CurrentTenant() tenantId: string, @Param('gatewayId', ParseUUIDPipe) gatewayId: string) {
    return this.jobs.getSummary(tenantId, gatewayId);
  }

  @Patch('placement')
  @RequirePermission(Permission.GATEWAY_MANAGE)
  @ApiOperation({ summary: 'Set environment, location, region/site, poll interval and prefetch window' })
  placement(
    @CurrentTenant() tenantId: string,
    @Param('gatewayId', ParseUUIDPipe) gatewayId: string,
    @Body() dto: UpdateGatewayPlacementDto,
    @CurrentUser() user: any,
  ) {
    return this.jobs.updatePlacement(tenantId, gatewayId, dto, user);
  }

  @Get('jobs')
  @Roles(...READERS)
  @ApiOperation({ summary: 'List jobs for this gateway' })
  list(
    @CurrentTenant() tenantId: string,
    @Param('gatewayId', ParseUUIDPipe) gatewayId: string,
    @Query('status') status?: string,
    @Query('kind') kind?: string,
    @Query('limit') limit?: string,
  ) {
    return this.jobs.listJobs(tenantId, gatewayId, { status, kind, limit: limit ? Number(limit) : undefined });
  }

  @Get('jobs/:jobId')
  @Roles(...READERS)
  @ApiOperation({ summary: 'Job detail with its progress events' })
  get(
    @CurrentTenant() tenantId: string,
    @Param('gatewayId', ParseUUIDPipe) gatewayId: string,
    @Param('jobId', ParseUUIDPipe) jobId: string,
  ) {
    return this.jobs.getJob(tenantId, gatewayId, jobId);
  }

  @Post('jobs/:jobId/cancel')
  @HttpCode(HttpStatus.OK)
  @Roles(...OPERATORS)
  @ApiOperation({ summary: 'Cancel a job that has not started (a substation holding it drops it on its next poll)' })
  cancel(
    @CurrentTenant() tenantId: string,
    @Param('gatewayId', ParseUUIDPipe) gatewayId: string,
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @CurrentUser() user: any,
  ) {
    return this.jobs.cancelJob(tenantId, gatewayId, jobId, user);
  }

  @Post('discovery-jobs')
  @Roles(...OPERATORS)
  @ApiOperation({ summary: 'Schedule a network and/or file discovery scan on this substation' })
  discovery(
    @CurrentTenant() tenantId: string,
    @Param('gatewayId', ParseUUIDPipe) gatewayId: string,
    @Body() dto: CreateDiscoveryJobDto,
    @CurrentUser() user: any,
  ) {
    return this.jobs.createDiscoveryJob(tenantId, gatewayId, dto, user);
  }
}
