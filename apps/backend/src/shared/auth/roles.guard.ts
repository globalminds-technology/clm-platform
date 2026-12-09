import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, ROLE_STANDS_IN_FOR, hasPermission, type Permission } from '@clm/shared-types';
import { ROLES_KEY } from './roles.decorator';
import { PERMISSIONS_KEY } from './permissions.decorator';
import { PRODUCT_KEY, tenantProductCache } from './product.decorator';
import { TenantContextService } from '../tenancy/tenant-context.service';

/**
 * Authorisation, after JwtAuthGuard:
 *  1. @RequireProduct(code): the tenant must have the platform product enabled.
 *  2. @RequirePermission(...) when present (ROLE_PERMISSIONS), otherwise @Roles(...) where newer
 *     tenant roles pass through ROLE_STANDS_IN_FOR. No metadata = any signed-in user.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector, private readonly tenantContext: TenantContextService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const { user } = context.switchToHttp().getRequest();

    const product = this.reflector.getAllAndOverride<string>(PRODUCT_KEY, targets);
    if (product && user?.tenantId && user.role !== Role.SUPER_ADMIN && !(await this.enabled(user.tenantId)).includes(product)) {
      throw new ForbiddenException(`${product} is not enabled for your organization`);
    }

    const permissions = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, targets);
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, targets);
    if (permissions?.length) {
      return !!user?.role && permissions.some(p => hasPermission(user.role, p));
    }
    if (!requiredRoles || requiredRoles.length === 0) return true;
    if (!user || !user.role) return false;
    if (user.role === Role.SUPER_ADMIN) return true;
    if (requiredRoles.includes(user.role)) return true;
    const standsIn = ROLE_STANDS_IN_FOR[user.role as Role] ?? [];
    return standsIn.some(r => requiredRoles.includes(r));
  }

  private async enabled(tenantId: string): Promise<string[]> {
    const hit = tenantProductCache.get(tenantId);
    if (hit && Date.now() - hit.at < 30_000) return hit.codes;
    const codes = await this.tenantContext.withTenantContext(tenantId, async c =>
      (await c.query(`SELECT product_code FROM tenant_products WHERE enabled`)).rows.map(r => r.product_code as string),
    );
    tenantProductCache.set(tenantId, { codes, at: Date.now() });
    return codes;
  }
}
