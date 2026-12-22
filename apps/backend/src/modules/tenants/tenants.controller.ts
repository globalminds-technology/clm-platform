import { BadRequestException, ForbiddenException, Controller, Get, Post, Patch, Delete, Param, Body, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import { parseRecipients, validateChatWebhook } from '../../shared/notify/webhooks';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Role, TenantStatus, type Tenant } from '@clm/shared-types';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator';
import { CurrentUser } from '../../shared/auth/current-user.decorator';
import { TenantsService } from './tenants.service';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { CreateTenantDto } from './dto/create-tenant.dto';
import { UpdateTenantDto } from './dto/update-tenant.dto';

@ApiTags('Tenants')
@ApiBearerAuth()
@Controller('tenants')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TenantsController {
  constructor(
    private readonly tenantsService: TenantsService,
    private readonly tenantContextService: TenantContextService,
  ) { }

  @Get('my-settings')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY)
  @ApiOperation({ summary: 'Get tenant alert & compliance policy settings from PostgreSQL' })
  async getMySettings(@CurrentTenant() tenantId: string) {
    return this.tenantContextService.withTenantContext(tenantId, async (client) => {
      const res = await client.query(
        'SELECT * FROM tenant_settings WHERE tenant_id = $1;',
        [tenantId],
      );
      if (res.rows.length === 0) {
        return {
          tenantId,
          alertRecipientEmail: '',
          slackWebhookUrl: '',
          alertThresholdDays: 7,
          cryptoPolicies: {},
          onboarding: {},
        };
      }
      return toSettingsResponse(res.rows[0]);
    });
  }

  @Patch('my-settings')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD)
  @ApiOperation({ summary: 'Persist tenant alert & compliance policy settings to PostgreSQL' })
  async updateMySettings(
    @CurrentTenant() tenantId: string,
    @Body()
    body: {
      alertRecipientEmail?: string;
      slackWebhookUrl?: string;
      alertThresholdDays?: number;
      cryptoPolicies?: Record<string, boolean>;
      /** First-run guide: true marks a step done now; false clears it. */
      onboarding?: { wizardDone?: boolean; checklistHidden?: boolean };
    },
    @CurrentUser() user?: { role?: Role },
  ) {
    // Letting people approve their own certificate requests is a control change: admins only.
    if (body.cryptoPolicies && 'allowSelfApproval' in body.cryptoPolicies && user?.role !== Role.TENANT_ADMIN && user?.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException('Only a Tenant Admin can change who may approve their own requests');
    }
    return this.tenantContextService.withTenantContext(tenantId, async (client) => {
      const existingRes = await client.query(
        'SELECT * FROM tenant_settings WHERE tenant_id = $1;',
        [tenantId],
      );
      const existing = existingRes.rows[0];
      const existingPolicies = existing?.crypto_policies
        ? typeof existing.crypto_policies === 'string'
          ? JSON.parse(existing.crypto_policies)
          : existing.crypto_policies
        : {};

      const nextEmail =
        body.alertRecipientEmail !== undefined
          ? parseRecipients(String(body.alertRecipientEmail)).join(', ')
          : existing?.alert_recipient_email ?? '';
      const nextSlack =
        body.slackWebhookUrl !== undefined ? await validateChatWebhook(String(body.slackWebhookUrl)) : existing?.slack_webhook_url ?? '';
      const nextThreshold = body.alertThresholdDays ?? existing?.alert_threshold_days ?? 7;
      if (!Number.isInteger(Number(nextThreshold)) || Number(nextThreshold) < 1 || Number(nextThreshold) > 90) {
        throw new BadRequestException('Alert threshold must be a whole number of days between 1 and 90');
      }
      const nextPolicies = body.cryptoPolicies
        ? { ...existingPolicies, ...body.cryptoPolicies }
        : existingPolicies;
      const nextOnboarding = mergeOnboarding(parseJson(existing?.onboarding), body.onboarding);

      const res = await client.query(
        `INSERT INTO tenant_settings (
          tenant_id, alert_recipient_email, slack_webhook_url, alert_threshold_days, crypto_policies, onboarding, updated_at
        ) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, NOW())
        ON CONFLICT (tenant_id) DO UPDATE SET
          alert_recipient_email = EXCLUDED.alert_recipient_email,
          slack_webhook_url = EXCLUDED.slack_webhook_url,
          alert_threshold_days = EXCLUDED.alert_threshold_days,
          crypto_policies = EXCLUDED.crypto_policies,
          onboarding = EXCLUDED.onboarding,
          updated_at = NOW()
        RETURNING *;`,
        [tenantId, nextEmail, nextSlack, nextThreshold, JSON.stringify(nextPolicies), JSON.stringify(nextOnboarding)],
      );
      return toSettingsResponse(res.rows[0]);
    });
  }

  @Get('my-status')
  @Roles(Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.AUDITOR, Role.READ_ONLY)
  @ApiOperation({ summary: 'Get current tenant verification status' })
  @ApiResponse({ status: 200, description: 'Tenant verification status returned' })
  async getMyStatus(@CurrentTenant() tenantId: string): Promise<{ status: TenantStatus; tenant: Tenant }> {
    const tenant = await this.tenantsService.findById(tenantId);
    return { status: tenant.status, tenant };
  }

  @Patch(':id/status')
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  @ApiOperation({ summary: 'Approve or Reject tenant organization (Super Admin / SaaS Operator)' })
  @ApiResponse({ status: 200, description: 'Tenant status updated' })
  async updateStatus(
    @Param('id') id: string,
    @Body() body: { status: TenantStatus },
  ): Promise<Tenant> {
    return this.tenantsService.updateStatus(id, body.status);
  }

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  @ApiOperation({ summary: 'Provision a new tenant organization (Super Admin / SaaS Operator)' })
  @ApiResponse({ status: 201, description: 'Tenant organization created successfully' })
  @ApiResponse({ status: 409, description: 'Tenant slug already exists' })
  async create(@Body() createTenantDto: CreateTenantDto): Promise<Tenant> {
    return this.tenantsService.create(createTenantDto);
  }

  @Get('metrics')
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  @ApiOperation({ summary: 'Get aggregated tenant usage and billing metrics (Super Admin / SaaS Operator)' })
  @ApiResponse({ status: 200, description: 'Tenant metrics returned' })
  async getMetrics() {
    return this.tenantsService.getMetrics();
  }

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  @ApiOperation({ summary: 'List all tenant organizations (Super Admin / SaaS Operator)' })
  @ApiResponse({ status: 200, description: 'List of tenants returned' })
  async findAll(): Promise<Tenant[]> {
    return this.tenantsService.findAll();
  }

    @Get(':id')
    @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR, Role.TENANT_ADMIN)
    @ApiOperation({ summary: 'Get tenant details by UUID' })
    @ApiResponse({ status: 200, description: 'Tenant details returned' })
    @ApiResponse({ status: 404, description: 'Tenant not found' })
  async findOne(@Param('id') id: string): Promise < Tenant > {
        return this.tenantsService.findById(id);
      }

  @Patch(':id')
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR, Role.TENANT_ADMIN)
  @ApiOperation({ summary: 'Update tenant quotas, subscription tier, status, or organization settings' })
  @ApiResponse({ status: 200, description: 'Tenant updated successfully' })
  @ApiResponse({ status: 404, description: 'Tenant not found' })
  async update(
    @Param('id') id: string,
    @Body() updateTenantDto: UpdateTenantDto,
  ): Promise<Tenant> {
    return this.tenantsService.update(id, updateTenantDto);
  }

      @Delete(':id')
      @HttpCode(HttpStatus.NO_CONTENT)
      @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
      @ApiOperation({ summary: 'Delete or decommission a tenant organization' })
      @ApiResponse({ status: 204, description: 'Tenant decommissioned successfully' })
      @ApiResponse({ status: 404, description: 'Tenant not found' })
      async remove(@Param('id') id: string): Promise < void> {
        return this.tenantsService.delete(id);
      }
    }

type OnboardingState = { wizardDoneAt?: string; checklistHiddenAt?: string };

function parseJson(v: unknown): Record<string, any> {
  if (!v) return {};
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return {}; }
  }
  return typeof v === 'object' ? (v as Record<string, any>) : {};
}

/** Only the two known flags are stored; the server sets the timestamps. */
function mergeOnboarding(current: Record<string, any>, change?: { wizardDone?: boolean; checklistHidden?: boolean }): OnboardingState {
  const next: OnboardingState = {};
  if (typeof current.wizardDoneAt === 'string') next.wizardDoneAt = current.wizardDoneAt;
  if (typeof current.checklistHiddenAt === 'string') next.checklistHiddenAt = current.checklistHiddenAt;
  const now = new Date().toISOString();
  if (change?.wizardDone === true) next.wizardDoneAt ??= now;
  if (change?.wizardDone === false) delete next.wizardDoneAt;
  if (change?.checklistHidden === true) next.checklistHiddenAt ??= now;
  if (change?.checklistHidden === false) delete next.checklistHiddenAt;
  return next;
}

function toSettingsResponse(r: any) {
  return {
    tenantId: r.tenant_id,
    alertRecipientEmail: r.alert_recipient_email || '',
    slackWebhookUrl: r.slack_webhook_url || '',
    alertThresholdDays: Number(r.alert_threshold_days ?? 7),
    cryptoPolicies: parseJson(r.crypto_policies),
    onboarding: mergeOnboarding(parseJson(r.onboarding)),
  };
}
