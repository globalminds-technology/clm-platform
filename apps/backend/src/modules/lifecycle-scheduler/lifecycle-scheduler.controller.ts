import { Controller, Get, Post, Body, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Role } from '@clm/shared-types';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { LifecycleSchedulerService, type SchedulerExecutionStats } from './lifecycle-scheduler.service';

@ApiTags('Lifecycle Scheduler')
@Controller('lifecycle-scheduler')
export class LifecycleSchedulerController {
  constructor(private readonly schedulerService: LifecycleSchedulerService) {}

  @Get('status')
  @ApiOperation({ summary: 'Get current health and statistics of the automated lifecycle watchdog engine' })
  @ApiResponse({ status: 200, description: 'Scheduler engine status and telemetry' })
  getStatus(): Promise<SchedulerExecutionStats> {
    return this.schedulerService.getStatus();
  }

  @Post('evaluate-now')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD)
  @ApiOperation({ summary: 'Scan now and queue due renewals/alerts (own tenant; platform admins: all tenants)' })
  @ApiResponse({ status: 200, description: 'Scan executed; renewals and alerts queued as background jobs' })
  async evaluateNow(
    @CurrentTenant() tenantId: string,
    @CurrentUser('role') role: string,
  ): Promise<SchedulerExecutionStats> {
    // Tenant users may only trigger work for their own tenant.
    return this.schedulerService.evaluateLifecycle(role === Role.SUPER_ADMIN ? undefined : tenantId);
  }

  @Post('send-test-alert')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER)
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  @ApiOperation({ summary: 'Send a test alert through the email and Slack/Teams settings (saved, or the given form values)' })
  @ApiResponse({ status: 200, description: 'Per-channel delivery result' })
  async sendTestAlert(
    @CurrentTenant() tenantId: string,
    @CurrentUser('email') userEmail: string,
    @Body() body: { recipientEmail?: string; webhookUrl?: string; targetEmail?: string },
  ) {
    const recipientEmail = body?.recipientEmail ?? body?.targetEmail;
    return this.schedulerService.sendTestAlert(tenantId, { email: userEmail }, {
      recipientEmail: typeof recipientEmail === 'string' ? recipientEmail : undefined,
      webhookUrl: typeof body?.webhookUrl === 'string' ? body.webhookUrl : undefined,
    });
  }
}


