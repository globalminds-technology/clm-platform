import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditActorType, AuditAction, type PlatformProductCode, type SubstationProducts, type TenantProductState } from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { tenantProductCache } from '../../shared/auth/product.decorator';

type Actor = { id?: string; email?: string };

/** Platform products (CLM now, Monitoring later) switched on per tenant and per substation. */
@Injectable()
export class PlatformProductsService {
  private readonly cache = tenantProductCache as Map<string, { codes: PlatformProductCode[]; at: number }>;

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async catalog() {
    return this.tenantContext.withSystemContext(async c =>
      (await c.query(`SELECT * FROM platform_products ORDER BY sort_order, code`)).rows.map(r => ({
        code: r.code, name: r.name, description: r.description, status: r.status, runsOnSubstation: r.runs_on_substation,
      })),
    );
  }

  async forTenant(tenantId: string): Promise<TenantProductState[]> {
    const rows = await this.tenantContext.withTenantContext(tenantId, async c =>
      (
        await c.query(
          `SELECT p.*, tp.enabled, tp.changed_by, tp.changed_at FROM platform_products p
             LEFT JOIN tenant_products tp ON tp.product_code = p.code AND tp.tenant_id = $1
            WHERE p.status <> 'RETIRED' ORDER BY p.sort_order, p.code`,
          [tenantId],
        )
      ).rows,
    );
    return rows.map(r => ({
      code: r.code, name: r.name, description: r.description, status: r.status, runsOnSubstation: r.runs_on_substation,
      enabled: r.enabled === true, changedBy: r.changed_by, changedAt: r.changed_at ? new Date(r.changed_at).toISOString() : null,
    }));
  }

  /** Enabled product codes for a tenant (cached 30 s; cleared on change). */
  async enabledCodes(tenantId: string): Promise<PlatformProductCode[]> {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < 30_000) return hit.codes;
    const codes = await this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT product_code FROM tenant_products WHERE enabled`)).rows.map(r => r.product_code as PlatformProductCode),
    );
    this.cache.set(tenantId, { codes, at: Date.now() });
    return codes;
  }

  async isEnabled(tenantId: string, code: PlatformProductCode) {
    return (await this.enabledCodes(tenantId)).includes(code);
  }

  async setTenantProduct(tenantId: string, code: PlatformProductCode, enabled: boolean, actor: Actor) {
    const product = await this.tenantContext.withSystemContext(async c => (await c.query(`SELECT * FROM platform_products WHERE code = $1`, [code])).rows[0]);
    if (!product) throw new NotFoundException(`Unknown product ${code}`);
    if (enabled && product.status !== 'AVAILABLE') throw new BadRequestException(`${product.name} is not available yet`);
    await this.tenantContext.withTenantContext(tenantId, async c => {
      await c.query(
        `INSERT INTO tenant_products (tenant_id, product_code, enabled, changed_by, changed_at) VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (tenant_id, product_code) DO UPDATE SET enabled = EXCLUDED.enabled, changed_by = EXCLUDED.changed_by, changed_at = NOW()`,
        [tenantId, code, enabled, actor.email || actor.id || null],
      );
      if (!enabled) await c.query(`DELETE FROM gateway_products WHERE product_code = $1`, [code]);
      // Turning a substation product on runs it on every substation; narrow it per substation afterwards.
      if (enabled && product.runs_on_substation) {
        await c.query(`INSERT INTO gateway_products (tenant_id, gateway_id, product_code) SELECT $1, id, $2 FROM gateways ON CONFLICT DO NOTHING`, [tenantId, code]);
      }
    });
    this.cache.delete(tenantId);
    await this.auditLogs.log(tenantId, {
      actorType: AuditActorType.USER, actorId: actor.id || 'user', actorEmail: actor.email, action: AuditAction.PRODUCTS_CHANGED,
      resourceType: 'TENANT', resourceId: tenantId, metadata: { product: code, enabled },
    });
    return this.forTenant(tenantId);
  }

  async substations(tenantId: string): Promise<SubstationProducts[]> {
    return this.tenantContext.withTenantContext(tenantId, async c =>
      (
        await c.query(
          `SELECT g.id, g.name, g.status, COALESCE(array_agg(gp.product_code ORDER BY gp.product_code) FILTER (WHERE gp.product_code IS NOT NULL), '{}') AS products
             FROM gateways g LEFT JOIN gateway_products gp ON gp.gateway_id = g.id
            GROUP BY g.id ORDER BY g.name`,
        )
      ).rows.map(r => ({ gatewayId: r.id, gatewayName: r.name, status: r.status, products: r.products })),
    );
  }

  async setSubstationProducts(tenantId: string, gatewayId: string, codes: PlatformProductCode[], actor: Actor) {
    const enabled = await this.enabledCodes(tenantId);
    const runsOn = (await this.catalog()).filter(p => p.runsOnSubstation).map(p => p.code);
    const want = [...new Set(codes)];
    for (const c of want) {
      if (!enabled.includes(c)) throw new BadRequestException(`${c} is not enabled for this organization`);
      if (!runsOn.includes(c)) throw new BadRequestException(`${c} does not run on substations`);
    }
    await this.tenantContext.withTenantContext(tenantId, async c => {
      if (!(await c.query(`SELECT 1 FROM gateways WHERE id = $1`, [gatewayId])).rows[0]) throw new NotFoundException('Substation not found');
      await c.query(`DELETE FROM gateway_products WHERE gateway_id = $1 AND NOT (product_code = ANY($2::text[]))`, [gatewayId, want]);
      for (const code of want) {
        await c.query(`INSERT INTO gateway_products (tenant_id, gateway_id, product_code) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [tenantId, gatewayId, code]);
      }
    });
    await this.auditLogs.log(tenantId, {
      actorType: AuditActorType.USER, actorId: actor.id || 'user', actorEmail: actor.email, action: AuditAction.PRODUCTS_CHANGED,
      resourceType: 'GATEWAY', resourceId: gatewayId, metadata: { products: want },
    });
    return this.substations(tenantId);
  }

  /** True when the substation runs the product (used before placing jobs on it). */
  async substationRuns(tenantId: string, gatewayId: string, code: PlatformProductCode) {
    return this.tenantContext.withTenantContext(tenantId, async c =>
      !!(await c.query(`SELECT 1 FROM gateway_products WHERE gateway_id = $1 AND product_code = $2`, [gatewayId, code])).rows[0],
    );
  }

}
