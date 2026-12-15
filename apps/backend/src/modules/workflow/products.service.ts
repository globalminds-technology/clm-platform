import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditActorType, AuditAction, type DomainEntry, type Product, type UpsertProductRequest } from '@clm/shared-types';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { isValidDnsName, normalizeName } from './names';

type Actor = { id?: string; email?: string };

export function periodStart(period: string, now = new Date()): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  if (period === 'QUARTER') d.setUTCMonth(Math.floor(now.getUTCMonth() / 3) * 3);
  if (period === 'YEAR') d.setUTCMonth(0);
  return d;
}

/** Products own domains and budgets; their owners/approvers approve certificate requests. */
@Injectable()
export class ProductsService {
  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async list(tenantId: string): Promise<Product[]> {
    return this.tenantContext.withTenantContext(tenantId, async client => {
      const products = (await client.query(`SELECT * FROM products ORDER BY name`)).rows;
      if (!products.length) return [];
      const members = (
        await client.query(
          `SELECT pm.product_id, pm.user_id, pm.role, u.email, u.first_name, u.last_name
             FROM product_members pm JOIN users u ON u.id = pm.user_id ORDER BY pm.role DESC, u.email`,
        )
      ).rows;
      const domains = (await client.query(`SELECT product_id, name FROM domain_entries WHERE product_id IS NOT NULL ORDER BY name`)).rows;
      const spend = (
        await client.query(
          `SELECT product_id, created_at, COALESCE(estimated_cost_cents, 0) AS cost
             FROM certificate_requests WHERE status IN ('APPROVED', 'ISSUING', 'ISSUED') AND product_id IS NOT NULL`,
        )
      ).rows;
      return products.map(p => this.map(p, members, domains, spend));
    });
  }

  async get(tenantId: string, id: string): Promise<Product> {
    const p = (await this.list(tenantId)).find(x => x.id === id);
    if (!p) throw new NotFoundException('Product not found');
    return p;
  }

  async create(tenantId: string, dto: UpsertProductRequest, actor: Actor): Promise<Product> {
    const id = await this.tenantContext.withTenantContext(tenantId, async client => {
      const res = await client
        .query(
          `INSERT INTO products (tenant_id, name, description, budget_cents, budget_period, approvals_required, auto_approve_renewals)
           VALUES ($1, $2, $3, $4, COALESCE($5, 'YEAR'), COALESCE($6, 1), COALESCE($7, true)) RETURNING id`,
          [tenantId, dto.name.trim(), dto.description ?? null, dto.budgetCents ?? null, dto.budgetPeriod ?? null, dto.approvalsRequired ?? null, dto.autoApproveRenewals ?? null],
        )
        .catch(e => {
          if (e.code === '23505') throw new ConflictException(`A product named '${dto.name}' already exists`);
          throw e;
        });
      const pid = res.rows[0].id;
      await this.replaceMembersAndDomains(client, tenantId, pid, dto);
      return pid;
    });
    await this.audit(tenantId, actor, AuditAction.PRODUCT_CREATED, id, { name: dto.name });
    return this.get(tenantId, id);
  }

  async update(tenantId: string, id: string, dto: Partial<UpsertProductRequest>, actor: Actor): Promise<Product> {
    await this.tenantContext.withTenantContext(tenantId, async client => {
      const res = await client.query(
        `UPDATE products SET name = COALESCE($2, name), description = COALESCE($3, description),
                budget_cents = CASE WHEN $4::boolean THEN $5 ELSE budget_cents END,
                budget_period = COALESCE($6, budget_period), approvals_required = COALESCE($7, approvals_required),
                auto_approve_renewals = COALESCE($8, auto_approve_renewals), updated_at = NOW()
          WHERE id = $1 RETURNING id`,
        [id, dto.name?.trim() ?? null, dto.description ?? null, dto.budgetCents !== undefined, dto.budgetCents ?? null,
         dto.budgetPeriod ?? null, dto.approvalsRequired ?? null, dto.autoApproveRenewals ?? null],
      );
      if (!res.rows[0]) throw new NotFoundException('Product not found');
      await this.replaceMembersAndDomains(client, tenantId, id, dto);
    });
    await this.audit(tenantId, actor, AuditAction.PRODUCT_UPDATED, id, { ...dto });
    return this.get(tenantId, id);
  }

  async remove(tenantId: string, id: string, actor: Actor) {
    await this.tenantContext.withTenantContext(tenantId, async client => {
      const open = await client.query(
        `SELECT 1 FROM certificate_requests WHERE product_id = $1 AND status IN ('PENDING_APPROVAL', 'APPROVED', 'ISSUING') LIMIT 1`,
        [id],
      );
      if (open.rows[0]) throw new ConflictException('This product has requests in progress');
      const res = await client.query(`DELETE FROM products WHERE id = $1 RETURNING name`, [id]);
      if (!res.rows[0]) throw new NotFoundException('Product not found');
      await client.query(`UPDATE domain_entries SET status = 'UNASSIGNED' WHERE product_id IS NULL AND status = 'ASSIGNED'`);
    });
    await this.audit(tenantId, actor, AuditAction.PRODUCT_DELETED, id, {});
    return { success: true };
  }

  async listDomainEntries(tenantId: string, status?: string): Promise<DomainEntry[]> {
    return this.tenantContext.withTenantContext(tenantId, async client => {
      const res = await client.query(
        `SELECT d.*, p.name AS product_name FROM domain_entries d LEFT JOIN products p ON p.id = d.product_id
          WHERE ($1::text IS NULL OR d.status = $1) ORDER BY d.status DESC, d.name`,
        [status || null],
      );
      return res.rows.map(r => ({
        id: r.id,
        name: r.name,
        productId: r.product_id,
        productName: r.product_name,
        status: r.status,
        autoCreated: r.auto_created,
        createdAt: new Date(r.created_at).toISOString(),
      }));
    });
  }

  async assignDomainEntry(tenantId: string, entryId: string, productId: string, actor: Actor) {
    await this.tenantContext.withTenantContext(tenantId, async client => {
      const p = await client.query(`SELECT 1 FROM products WHERE id = $1`, [productId]);
      if (!p.rows[0]) throw new NotFoundException('Product not found');
      const res = await client.query(
        `UPDATE domain_entries SET product_id = $2, status = 'ASSIGNED' WHERE id = $1 RETURNING name`,
        [entryId, productId],
      );
      if (!res.rows[0]) throw new NotFoundException('Domain entry not found');
    });
    await this.audit(tenantId, actor, AuditAction.DOMAIN_ENTRY_ASSIGNED, entryId, { productId });
  }

  private async replaceMembersAndDomains(client: any, tenantId: string, productId: string, dto: Partial<UpsertProductRequest>) {
    if (dto.members) {
      const ids = [...new Set(dto.members.map(m => m.userId))];
      if (ids.length) {
        const found = await client.query(`SELECT id FROM users WHERE id = ANY($1::uuid[])`, [ids]);
        if (found.rows.length !== ids.length) throw new BadRequestException('Unknown user in members');
      }
      await client.query(`DELETE FROM product_members WHERE product_id = $1`, [productId]);
      for (const m of dto.members) {
        if (!['OWNER', 'APPROVER'].includes(m.role)) throw new BadRequestException('Member role must be OWNER or APPROVER');
        await client.query(
          `INSERT INTO product_members (tenant_id, product_id, user_id, role) VALUES ($1, $2, $3, $4)
           ON CONFLICT (product_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
          [tenantId, productId, m.userId, m.role],
        );
      }
    }
    if (dto.domains) {
      const names = dto.domains.map(normalizeName);
      for (const n of names) {
        if (!isValidDnsName(n, false)) throw new BadRequestException(`'${n}' is not a valid domain name`);
      }
      await client.query(`UPDATE domain_entries SET product_id = NULL, status = 'UNASSIGNED' WHERE product_id = $1 AND NOT (name = ANY($2::text[]))`, [productId, names]);
      for (const n of names) {
        await client.query(
          `INSERT INTO domain_entries (tenant_id, name, product_id, status) VALUES ($1, $2, $3, 'ASSIGNED')
           ON CONFLICT (tenant_id, name) DO UPDATE SET product_id = EXCLUDED.product_id, status = 'ASSIGNED'`,
          [tenantId, n, productId],
        );
      }
    }
  }

  private map(p: any, members: any[], domains: any[], spend: any[]): Product {
    const start = periodStart(p.budget_period);
    return {
      id: p.id,
      name: p.name,
      description: p.description,
      budgetCents: p.budget_cents === null ? null : Number(p.budget_cents),
      budgetPeriod: p.budget_period,
      spentThisPeriodCents: spend
        .filter(s => s.product_id === p.id && new Date(s.created_at) >= start)
        .reduce((a, s) => a + Number(s.cost), 0),
      approvalsRequired: p.approvals_required,
      autoApproveRenewals: p.auto_approve_renewals,
      members: members
        .filter(m => m.product_id === p.id)
        .map(m => ({ userId: m.user_id, email: m.email, name: `${m.first_name} ${m.last_name}`.trim(), role: m.role })),
      domains: domains.filter(d => d.product_id === p.id).map(d => d.name),
      createdAt: new Date(p.created_at).toISOString(),
    };
  }

  private audit(tenantId: string, actor: Actor, action: AuditAction, id: string, metadata: Record<string, unknown>) {
    return this.auditLogs.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: actor?.id || 'system',
      actorEmail: actor?.email,
      action,
      resourceType: 'PRODUCT',
      resourceId: id,
      metadata,
    });
  }
}
