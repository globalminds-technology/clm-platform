import { Controller, Get, Patch, Param, Body, UseGuards, NotFoundException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { SubscriptionTier, type PlanDefinition, Role } from '@clm/shared-types';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { Public } from '../../shared/auth/public.decorator';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';

@ApiTags('Plans')
@Controller('plans')
export class PlansController {
  constructor(private readonly tenantContextService: TenantContextService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'List all subscription plan tiers and specifications from PostgreSQL' })
  @ApiResponse({ status: 200, description: 'Plans list returned' })
  async findAll(): Promise<PlanDefinition[]> {
    return this.tenantContextService.withSystemContext(async (client) => {
      const res = await client.query(
        'SELECT * FROM plans ORDER BY price_monthly ASC;',
      );
      return res.rows.map((r) => ({
        id: r.id,
        tier: r.tier as SubscriptionTier,
        name: r.name,
        maxCertificates: Number(r.max_certificates),
        maxGateways: Number(r.max_gateways),
        priceMonthly: Number(r.price_monthly),
        features: typeof r.features === 'string' ? JSON.parse(r.features) : r.features || [],
        effectiveDate:
          r.effective_date instanceof Date ? r.effective_date.toISOString() : r.effective_date,
      }));
    });
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.SAAS_OPERATOR)
  @Patch(':tier')
  @ApiOperation({ summary: 'Update plan quotas, pricing, and scheduled effective date (Super Admin / SaaS Operator)' })
  @ApiResponse({ status: 200, description: 'Plan updated successfully' })
  async update(
    @Param('tier') tier: SubscriptionTier,
    @Body() body: Partial<PlanDefinition>,
  ): Promise<PlanDefinition> {
    return this.tenantContextService.withSystemContext(async (client) => {
      const existingRes = await client.query('SELECT * FROM plans WHERE tier = $1;', [tier]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundException(`Plan tier ${tier} not found`);
      }
      const existing = existingRes.rows[0];

      const res = await client.query(
        `UPDATE plans
         SET name = $1,
             max_certificates = $2,
             max_gateways = $3,
             price_monthly = $4,
             features = $5::jsonb,
             effective_date = $6,
             updated_at = NOW()
         WHERE tier = $7
         RETURNING *;`,
        [
          body.name ?? existing.name,
          body.maxCertificates ?? existing.max_certificates,
          body.maxGateways ?? existing.max_gateways,
          body.priceMonthly ?? existing.price_monthly,
          JSON.stringify(body.features ?? (typeof existing.features === 'string' ? JSON.parse(existing.features) : existing.features)),
          body.effectiveDate ?? existing.effective_date,
          tier,
        ],
      );

      const r = res.rows[0];
      return {
        id: r.id,
        tier: r.tier as SubscriptionTier,
        name: r.name,
        maxCertificates: Number(r.max_certificates),
        maxGateways: Number(r.max_gateways),
        priceMonthly: Number(r.price_monthly),
        features: typeof r.features === 'string' ? JSON.parse(r.features) : r.features || [],
        effectiveDate:
          r.effective_date instanceof Date ? r.effective_date.toISOString() : r.effective_date,
      };
    });
  }
}
