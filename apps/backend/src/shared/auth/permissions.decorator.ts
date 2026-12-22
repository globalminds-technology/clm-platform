import { SetMetadata } from '@nestjs/common';
import type { Permission } from '@clm/shared-types';

export const PERMISSIONS_KEY = 'permissions';
/** The caller needs ANY of these permissions (ROLE_PERMISSIONS). Takes precedence over @Roles. */
export const RequirePermission = (...permissions: Permission[]) => SetMetadata(PERMISSIONS_KEY, permissions);
