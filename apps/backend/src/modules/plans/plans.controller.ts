import { RequirePermission } from '../../shared/auth/permissions.decorator';
import { Controller, Get, Post, Patch, Param, Body, UseGuards, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { SubscriptionTier, type PlanDefinition, Permission } from '@clm/shared-types';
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
  @RequirePermission(Permission.PLAN_MANAGE)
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

      const newMaxCerts = body.maxCertificates ?? existing.max_certificates;
      const newMaxGateways = body.maxGateways ?? existing.max_gateways;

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
          newMaxCerts,
          newMaxGateways,
          body.priceMonthly ?? existing.price_monthly,
          JSON.stringify(body.features ?? (typeof existing.features === 'string' ? JSON.parse(existing.features) : existing.features)),
          body.effectiveDate ?? existing.effective_date,
          tier,
        ],
      );

      // Dynamically sync updated plan quotas to all tenants on this tier
      await client.query(
        `UPDATE tenants
         SET max_certificates = $1,
             max_gateways = $2,
             updated_at = NOW()
         WHERE tier = $3;`,
        [newMaxCerts, newMaxGateways, tier],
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

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @RequirePermission(Permission.PLAN_MANAGE)
  @Post()
  @ApiOperation({ summary: 'Create a new commercial subscription plan (Super Admin / SaaS Operator)' })
  @ApiResponse({ status: 201, description: 'Plan created successfully' })
  async create(@Body() body: Partial<PlanDefinition>): Promise<PlanDefinition> {
    const tier = body.tier?.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_');
    const name = body.name?.trim();
    if (!tier || !name) {
      throw new BadRequestException('Plan tier and name are required.');
    }

    return this.tenantContextService.withSystemContext(async (client) => {
      const existing = await client.query('SELECT id FROM plans WHERE tier = $1;', [tier]);
      if (existing.rows.length > 0) {
        throw new ConflictException(`Plan tier '${tier}' already exists.`);
      }

      const id = `plan-${tier.toLowerCase().replace(/[^a-z0-9_]+/g, '-')}`;
      const res = await client.query(
        `INSERT INTO plans (
          id, tier, name, max_certificates, max_gateways, price_monthly, features, effective_date
        ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
        RETURNING *;`,
        [
          id,
          tier,
          name,
          Number(body.maxCertificates) || 50,
          Number(body.maxGateways) || 2,
          Number(body.priceMonthly) || 0,
          JSON.stringify(body.features || []),
          body.effectiveDate || new Date().toISOString(),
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
