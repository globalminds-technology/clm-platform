import { SetMetadata } from '@nestjs/common';
import type { PlatformProductCode } from '@clm/shared-types';

export const PRODUCT_KEY = 'platformProduct';
/** Endpoints of a platform product: refused (403) when the caller's tenant does not have it enabled. */
export const RequireProduct = (code: PlatformProductCode) => SetMetadata(PRODUCT_KEY, code);

/** Enabled products per tenant (30 s); PlatformProductsService clears an entry on change. */
export const tenantProductCache = new Map<string, { codes: string[]; at: number }>();
