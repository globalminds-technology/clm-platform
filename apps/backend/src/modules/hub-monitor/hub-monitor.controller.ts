import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsISO8601, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { GatewayJobStatus, GatewayJobType, Role } from '@clm/shared-types';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { HubMonitorService } from './hub-monitor.service';

const HEALTH = ['HEALTHY', 'LATE', 'MISSED', 'OFFLINE', 'UNKNOWN'];

class HubJobsQueryDto {
  @IsOptional() @IsUUID() tenantId?: string;
  @IsOptional() @IsUUID() gatewayId?: string;
  /** A customer main gateway id, or 'shared' for the shared one. */
  @IsOptional() @Matches(/^(shared|[0-9a-f-]{36})$/i) mainGatewayId?: string;
  @IsOptional() @IsIn(Object.values(GatewayJobType)) type?: string;
  @IsOptional() @IsIn(Object.values(GatewayJobStatus)) status?: string;
  @IsOptional() @IsIn(['upcoming', 'stuck', 'failed', 'all']) view?: 'upcoming' | 'stuck' | 'failed' | 'all';
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) offset?: number;
}

class HubSubstationsQueryDto {
  @IsOptional() @IsUUID() tenantId?: string;
  @IsOptional() @IsIn(HEALTH) state?: string;
  @IsOptional() @Matches(/^(shared|[0-9a-f-]{36})$/i) mainGatewayId?: string;
}

/** Main gateway monitoring for platform staff. View-only: there are no write routes. */
@ApiTags('Admin Main Gateway')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
@Controller('admin/hub')
export class HubMonitorController {
  constructor(private readonly hub: HubMonitorService) {}

  @Get('status')
  @ApiOperation({ summary: 'Hub up/down, certificates, substation health counts and job queue counts' })
  status() {
    return this.hub.status();
  }

  @Get('substations')
  @ApiOperation({ summary: 'All tenants’ substations with health, version and pending jobs' })
  substations(@Query() q: HubSubstationsQueryDto) {
    return this.hub.substations(q);
  }

  @Get('jobs')
  @ApiOperation({ summary: 'Job queue across tenants (no payloads)' })
  jobs(@Query() q: HubJobsQueryDto) {
    return this.hub.jobs(q);
  }

  @Get('jobs/:id')
  @ApiOperation({ summary: 'One job with its timeline and events (no payload)' })
  job(@Param('id', ParseUUIDPipe) id: string) {
    return this.hub.job(id);
  }

  @Get('tenants')
  @ApiOperation({ summary: 'Tenants that have substations (for filters)' })
  tenants() {
    return this.hub.tenants();
  }
}
