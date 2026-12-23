import { RequirePermission } from '../../shared/auth/permissions.decorator';
import { Controller, Get, Post, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import {
  Role,
  AuditActorType,
  AuditAction,
  type Gateway,
  type EnrollmentTokenResponse,
  type DirectCloudGatewayProvisionRequest,
  type DirectCloudGatewayProvisionResponse,
  type GatewayStackStatusResponse,
  type GatewayVersionRelease,
  type PublishGatewayReleaseRequest,
  type TriggerGatewayUpgradeRequest,
  type TriggerGatewayUpgradeResponse,
  Permission,
} from '@clm/shared-types';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { GatewaysService } from './gateways.service';
import { EnrollGatewayDto } from './dto/enroll-gateway.dto';
import { SsmInstallDto, SsmStatusDto } from './dto/ssm-install.dto';
import { SsmInstallService } from './ssm-install.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

@ApiTags('Gateways')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('gateways')
export class GatewaysController {
  constructor(
    private readonly gatewaysService: GatewaysService,
    private readonly auditLogsService: AuditLogsService,
    private readonly ssmInstall: SsmInstallService,
  ) { }

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY)
  @ApiOperation({ summary: 'List all enrolled satellite gateways for the tenant' })
  @ApiResponse({ status: 200, description: 'List of gateways returned' })
  async findAll(@CurrentTenant() tenantId: string): Promise<Gateway[]> {
    return this.gatewaysService.findAll(tenantId);
  }

  @Get('releases')
  @Roles(
    Role.SUPER_ADMIN,
    Role.SAAS_OPERATOR,
    Role.TENANT_ADMIN,
    Role.SECURITY_LEAD,
    Role.DEVOPS_ENGINEER,
    Role.AUDITOR,
    Role.READ_ONLY,
  )
  @ApiOperation({ summary: 'List all published gateway daemon versions' })
  @ApiResponse({ status: 200, description: 'List of gateway releases returned' })
  async listReleases(): Promise<GatewayVersionRelease[]> {
    return this.gatewaysService.listReleases();
  }

  @Post('releases')
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  @ApiOperation({ summary: 'Publish a new gateway daemon release version' })
  @ApiResponse({ status: 201, description: 'Release published' })
  async publishRelease(
    @CurrentTenant() tenantId: string,
    @Body() dto: PublishGatewayReleaseRequest,
    @CurrentUser() user: any,
  ): Promise<GatewayVersionRelease> {
    const release = await this.gatewaysService.publishRelease(dto);

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: user?.id || 'system',
      actorEmail: user?.email,
      action: AuditAction.GATEWAY_VERSION_PUBLISHED,
      resourceType: 'GATEWAY_RELEASE',
      resourceId: release.id,
      metadata: {
        version: release.version,
        channel: release.channel,
        cvePatches: release.cvePatches,
        pqcEnabled: release.pqcEnabled,
      },
    });

    return release;
  }

  // Declared before ':id' so it is not read as a gateway id.
  @Get('ssm-setup')
  @RequirePermission(Permission.GATEWAY_ENROLL)
  @ApiOperation({ summary: 'Who the IAM role must trust and the External ID to require' })
  async ssmSetup(@CurrentTenant() tenantId: string) {
    return this.ssmInstall.setup(tenantId);
  }

  @Get(':id')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY)
  @ApiOperation({ summary: 'Get gateway fleet details' })
  @ApiResponse({ status: 200, description: 'Gateway details returned' })
  @ApiResponse({ status: 404, description: 'Gateway not found' })
  async findOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<Gateway> {
    return this.gatewaysService.findById(tenantId, id);
  }

  @Post('enroll')
  @RequirePermission(Permission.GATEWAY_ENROLL)
  @ApiOperation({ summary: 'Generate a single-use token to enroll a new gateway daemon' })
  @ApiResponse({ status: 201, description: 'Enrollment token generated' })
  async enroll(
    @CurrentTenant() tenantId: string,
    @Body() enrollDto: EnrollGatewayDto,
    @CurrentUser() user: any,
  ): Promise<EnrollmentTokenResponse> {
    const res = await this.gatewaysService.createEnrollmentToken(tenantId, enrollDto);

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: user?.id || 'system',
      actorEmail: user?.email,
      action: AuditAction.GATEWAY_ENROLLED,
      resourceType: 'GATEWAY',
      resourceId: res.gatewayId,
      metadata: { name: enrollDto.name, targetTypes: enrollDto.targetTypesSupported },
    });

    return res;
  }

  @Post(':id/preflight')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.DEVOPS_ENGINEER)
  @ApiOperation({ summary: 'Run a non-destructive pre-flight syntax check and connectivity dry run on a target gateway' })
  @ApiResponse({ status: 200, description: 'Pre-flight check report returned' })
  async preflight(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() body: { targetType: string; domain?: string },
    @CurrentUser() user: any,
  ) {
    const report = await this.gatewaysService.runPreflight(tenantId, id, body);

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: user?.id || 'system',
      actorEmail: user?.email,
      action: AuditAction.COMMAND_DISPATCHED,
      resourceType: 'GATEWAY',
      resourceId: id,
      metadata: { targetType: body.targetType, domain: body.domain, passed: report?.success },
    });

    return report;
  }

  @Delete('cleanup/offline')
  @RequirePermission(Permission.GATEWAY_MANAGE)
  @ApiOperation({ summary: 'Clean up all offline/unused gateways' })
  @ApiResponse({ status: 200, description: 'Offline gateways deleted' })
  async deleteOffline(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: any,
  ) {
    const res = await this.gatewaysService.deleteOffline(tenantId);
    if (res.deletedCount > 0) {
      await this.auditLogsService.log(tenantId, {
        actorType: AuditActorType.USER,
        actorId: user?.id || 'system',
        actorEmail: user?.email,
        action: AuditAction.GATEWAY_DECOMMISSIONED,
        resourceType: 'GATEWAY',
        resourceId: 'bulk_cleanup',
        metadata: { deletedCount: res.deletedCount },
      });
    }
    return res;
  }

  @Delete(':id')
  @RequirePermission(Permission.GATEWAY_MANAGE)
  @ApiOperation({ summary: 'Delete a gateway daemon registration (and optionally its AWS CloudFormation stack)' })
  @ApiResponse({ status: 200, description: 'Gateway deleted' })
  async delete(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Query('deleteAwsStack') deleteAwsStack?: string,
  ) {
    const shouldDeleteStack = deleteAwsStack === 'true';
    const res = await this.gatewaysService.delete(tenantId, id, shouldDeleteStack);
    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: user?.id || 'system',
      actorEmail: user?.email,
      action: AuditAction.GATEWAY_DECOMMISSIONED,
      resourceType: 'GATEWAY',
      resourceId: id,
      metadata: { deleted: true, deleteAwsStack: shouldDeleteStack, awsStackDeleted: res.awsStackDeleted },
    });
    return res;
  }

  @Post(':id/sync-aws-status')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.DEVOPS_ENGINEER, Role.SECURITY_LEAD)
  @ApiOperation({ summary: 'Check whether the gateway AWS CloudFormation stack is still active or terminated in AWS' })
  async syncAwsStatus(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.gatewaysService.syncAwsTerminationStatus(tenantId, id);
  }

  @Get(':id/certificates')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY)
  @ApiOperation({ summary: 'List certificates managed or discovered by this gateway' })
  @ApiResponse({ status: 200, description: 'List of certificates returned' })
  async getCertificates(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.gatewaysService.findCertificates(tenantId, id);
  }

  @Post('provision-cloud')
  @RequirePermission(Permission.GATEWAY_ENROLL)
  @ApiOperation({ summary: 'Automated direct cloud gateway deployment into customer VPC (CloudFormation)' })
  @ApiResponse({ status: 201, description: 'CloudFormation stack deployment initiated' })
  async provisionCloud(
    @CurrentTenant() tenantId: string,
    @Body() dto: DirectCloudGatewayProvisionRequest,
    @CurrentUser() user: any,
  ): Promise<DirectCloudGatewayProvisionResponse> {
    const res = await this.gatewaysService.provisionCloudGateway(tenantId, dto);

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: user?.id || 'system',
      actorEmail: user?.email,
      action: AuditAction.GATEWAY_ENROLLED,
      resourceType: 'GATEWAY',
      resourceId: res.gatewayId,
      metadata: {
        mode: 'AUTOMATED_CLOUDFORMATION',
        stackId: res.stackId,
        vpcId: dto.vpcId,
        region: dto.region,
      },
    });

    return res;
  }

  @Post('install-via-ssm')
  @RequirePermission(Permission.GATEWAY_ENROLL)
  @ApiOperation({ summary: 'Install the substation on an existing EC2 instance with AWS Systems Manager (no terminal needed)' })
  async installViaSsm(
    @CurrentTenant() tenantId: string,
    @Body() dto: SsmInstallDto,
    @CurrentUser() user: any,
  ) {
    const res = await this.ssmInstall.install(tenantId, dto);
    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: user?.id || 'system',
      actorEmail: user?.email,
      action: AuditAction.GATEWAY_ENROLLED,
      resourceType: 'GATEWAY',
      resourceId: res.gatewayId,
      metadata: { mode: 'AWS_SSM', instanceId: dto.instanceId, region: dto.region, roleArn: dto.awsRoleArn, commandId: res.commandId },
    });
    return res;
  }

  @Post('ssm-status')
  @RequirePermission(Permission.GATEWAY_ENROLL)
  @ApiOperation({ summary: 'Progress and output of an SSM install command' })
  async ssmStatus(@CurrentTenant() tenantId: string, @Body() dto: SsmStatusDto) {
    return this.ssmInstall.status(tenantId, dto);
  }

  @Get(':id/stack-status')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY)
  @ApiOperation({ summary: 'Get CloudFormation stack events and heartbeat activation status' })
  @ApiResponse({ status: 200, description: 'Stack events and activation status returned' })
  async getStackStatus(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<GatewayStackStatusResponse> {
    return this.gatewaysService.getStackStatus(tenantId, id);
  }

  @Post(':id/upgrade')
  @RequirePermission(Permission.GATEWAY_MANAGE)
  @ApiOperation({ summary: 'Trigger rolling upgrade of a gateway daemon to a target version' })
  @ApiResponse({ status: 200, description: 'Upgrade command dispatched' })
  async triggerUpgrade(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: TriggerGatewayUpgradeRequest,
    @CurrentUser() user: any,
  ): Promise<TriggerGatewayUpgradeResponse> {
    const res = await this.gatewaysService.triggerUpgrade(tenantId, id, dto.targetVersion);

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: user?.id || 'system',
      actorEmail: user?.email,
      action: AuditAction.GATEWAY_UPGRADED,
      resourceType: 'GATEWAY',
      resourceId: id,
      metadata: {
        targetVersion: dto.targetVersion,
        commandId: res.commandId,
      },
    });

    return res;
  }

  @Post(':id/scan-network')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.DEVOPS_ENGINEER, Role.SECURITY_LEAD)
  @ApiOperation({ summary: 'Dispatch an in-VPC TLS network scan command to a Satellite Gateway' })
  @ApiResponse({ status: 201, description: 'Network scan command queued for gateway' })
  async dispatchNetworkScan(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() body: { targets: string[]; ports?: number[] },
  ) {
    return this.gatewaysService.dispatchNetworkScan(
      tenantId,
      id,
      body.targets || [],
      body.ports || [443],
    );
  }
}
