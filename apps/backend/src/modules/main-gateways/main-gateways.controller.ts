import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';
import { Permission, Role } from '@clm/shared-types';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { Public } from '../../shared/auth/public.decorator';
import { RequireProduct } from '../../shared/auth/product.decorator';
import { RequirePermission } from '../../shared/auth/permissions.decorator';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { MainGatewaysService, type Hosting } from './main-gateways.service';

class CreateMainGatewayDto {
  @IsString() @IsNotEmpty() @MaxLength(120) name!: string;
  @IsIn(['DEDICATED', 'ON_PREM']) hosting!: Hosting;
  /** DEDICATED: a region code from GET /main-gateways/regions. ON_PREM: your location label. */
  @IsString() @IsNotEmpty() @MaxLength(120) region!: string;
}

class MoveSubstationDto {
  @IsUUID() substationId!: string;
  /** Target main gateway; null = the shared one. */
  @ValidateIf((_o, v) => v !== null) @IsUUID() mainGatewayId!: string | null;
}

class RegisterHubDto {
  @IsString() @IsNotEmpty() @MaxLength(512) setupToken!: string;
  @IsString() @IsNotEmpty() @MaxLength(512) publicUrl!: string;
  @IsOptional() @IsString() @MaxLength(32) version?: string;
}

class DecisionDto {
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

class ActivateDto {
  @IsString() @IsNotEmpty() @MaxLength(512) publicUrl!: string;
}

class AdminListQuery {
  @IsOptional() @IsIn(['REQUESTED', 'PROVISIONING', 'AWAITING_SETUP', 'ACTIVE', 'REJECTED', 'DECOMMISSIONED']) status?: string;
}

const READERS = [
  Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY,
  Role.CERT_MANAGER, Role.CERT_CREATOR, Role.APPROVER,
];

/** Tenant Portal: the customer's own main gateways. */
@ApiTags('Main Gateways')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireProduct('CLM')
@Controller('main-gateways')
export class MainGatewaysController {
  constructor(private readonly svc: MainGatewaysService) {}

  @Get()
  @Roles(...READERS)
  @ApiOperation({ summary: 'Plan allowance, the shared main gateway, your main gateways and the region list' })
  list(@CurrentTenant() tenantId: string) {
    return this.svc.list(tenantId);
  }

  @Get('regions')
  @Roles(...READERS)
  @ApiOperation({ summary: 'Regions a dedicated main gateway can be hosted in' })
  regions() {
    return this.svc.regions();
  }

  @Post()
  @RequirePermission(Permission.GATEWAY_MANAGE)
  @ApiOperation({ summary: 'Request a dedicated main gateway or add an on-premises one (region required, fixed for life)' })
  create(@CurrentTenant() tenantId: string, @Body() dto: CreateMainGatewayDto, @CurrentUser() user: any) {
    return this.svc.create(tenantId, dto, user);
  }

  @Post('move-substation')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(Permission.GATEWAY_MANAGE)
  @ApiOperation({ summary: 'Move a substation to another main gateway; returns the command that re-registers it' })
  move(@CurrentTenant() tenantId: string, @Body() dto: MoveSubstationDto, @CurrentUser() user: any) {
    return this.svc.moveSubstation(tenantId, dto.substationId, dto.mainGatewayId ?? null, user);
  }

  @Post(':id/setup-token')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(Permission.GATEWAY_MANAGE)
  @ApiOperation({ summary: 'New one-time setup command for an on-premises main gateway' })
  setup(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.svc.issueSetup(tenantId, id, user);
  }

  @Delete(':id')
  @RequirePermission(Permission.GATEWAY_MANAGE)
  @ApiOperation({ summary: 'Cancel a request or retire a main gateway (move its substations first)' })
  remove(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.svc.decommission(tenantId, id, user);
  }
}

/** Called by an on-premises hub on first start. Authenticated by its one-time setup token. */
@ApiTags('Main Gateways')
@Controller('ingress/main-gateways')
export class MainGatewaysIngressController {
  constructor(private readonly svc: MainGatewaysService) {}

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'On-premises hub registers itself with its setup token' })
  register(@Body() dto: RegisterHubDto) {
    return this.svc.register(dto);
  }
}

/** SaaS Controller: staff approve, provision and watch every tenant's main gateways. */
@ApiTags('Admin Main Gateways')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('admin/main-gateways')
export class MainGatewaysAdminController {
  constructor(private readonly svc: MainGatewaysService) {}

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR, Role.BILLING_MANAGER)
  @ApiOperation({ summary: 'All tenants’ main gateways, requests first' })
  list(@Query() q: AdminListQuery) {
    return this.svc.adminList(q.status);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  approve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto, @CurrentUser() user: any) {
    return this.svc.approve(id, dto.note, user);
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto, @CurrentUser() user: any) {
    return this.svc.reject(id, dto.note || '', user);
  }

  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  activate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ActivateDto, @CurrentUser() user: any) {
    return this.svc.activate(id, dto.publicUrl, user);
  }
}
