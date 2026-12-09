import { Role } from './roles';

/** Single source of truth for what each role may do (backend guard and portals). */
export enum Permission {
  // tenant: certificates
  CERTIFICATE_READ = 'CERTIFICATE_READ',
  CERTIFICATE_REQUEST = 'CERTIFICATE_REQUEST', // request / purchase / renew, choose placements
  CERTIFICATE_IMPORT = 'CERTIFICATE_IMPORT',
  CERTIFICATE_APPROVE = 'CERTIFICATE_APPROVE', // still limited to the products where the user is owner/approver
  CERTIFICATE_ALLOCATE = 'CERTIFICATE_ALLOCATE', // move existing certificates between substations
  CERTIFICATE_DEPLOY = 'CERTIFICATE_DEPLOY', // apply / deploy jobs
  CERTIFICATE_REVOKE = 'CERTIFICATE_REVOKE',
  POLICY_MANAGE = 'POLICY_MANAGE',
  PRODUCT_MANAGE = 'PRODUCT_MANAGE', // certificate products, owners, approvers, domains
  INTEGRATION_MANAGE = 'INTEGRATION_MANAGE', // CA integrations, DNS providers, cloud accounts, ACME keys
  // tenant: substations
  GATEWAY_READ = 'GATEWAY_READ',
  GATEWAY_ENROLL = 'GATEWAY_ENROLL',
  GATEWAY_MANAGE = 'GATEWAY_MANAGE',
  // tenant: account
  USER_MANAGE = 'USER_MANAGE',
  SSO_MANAGE = 'SSO_MANAGE',
  ACCOUNT_MANAGE = 'ACCOUNT_MANAGE', // account console: products per substation, settings
  BILLING_READ = 'BILLING_READ',
  AUDIT_READ = 'AUDIT_READ',
  SECURITY_MANAGE = 'SECURITY_MANAGE', // security alerts, SIEM forwarding
  // owner (vendor)
  TENANT_MANAGE = 'TENANT_MANAGE',
  PLAN_MANAGE = 'PLAN_MANAGE',
  PLATFORM_BILLING = 'PLATFORM_BILLING',
  RELEASE_MANAGE = 'RELEASE_MANAGE',
  PLATFORM_ADMIN = 'PLATFORM_ADMIN',
}

const P = Permission;
const TENANT_ALL: Permission[] = [
  P.CERTIFICATE_READ, P.CERTIFICATE_REQUEST, P.CERTIFICATE_IMPORT, P.CERTIFICATE_APPROVE, P.CERTIFICATE_ALLOCATE, P.CERTIFICATE_DEPLOY,
  P.CERTIFICATE_REVOKE, P.POLICY_MANAGE, P.PRODUCT_MANAGE, P.INTEGRATION_MANAGE, P.GATEWAY_READ, P.GATEWAY_ENROLL, P.GATEWAY_MANAGE,
  P.USER_MANAGE, P.SSO_MANAGE, P.ACCOUNT_MANAGE, P.BILLING_READ, P.AUDIT_READ, P.SECURITY_MANAGE,
];
const CERT_MANAGER: Permission[] = [
  P.CERTIFICATE_READ, P.CERTIFICATE_REQUEST, P.CERTIFICATE_IMPORT, P.CERTIFICATE_APPROVE, P.CERTIFICATE_ALLOCATE, P.CERTIFICATE_DEPLOY,
  P.GATEWAY_READ, P.AUDIT_READ,
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  [Role.SUPER_ADMIN]: Object.values(Permission),
  [Role.SAAS_OPERATOR]: [P.TENANT_MANAGE, P.PLAN_MANAGE, P.RELEASE_MANAGE, P.PLATFORM_BILLING],
  [Role.BILLING_MANAGER]: [P.PLAN_MANAGE, P.PLATFORM_BILLING],

  [Role.TENANT_ADMIN]: TENANT_ALL,
  [Role.CERT_MANAGER]: CERT_MANAGER,
  [Role.CERT_CREATOR]: [P.CERTIFICATE_READ, P.CERTIFICATE_REQUEST, P.CERTIFICATE_IMPORT, P.GATEWAY_READ],
  [Role.APPROVER]: [P.CERTIFICATE_READ, P.CERTIFICATE_APPROVE],
  [Role.AUDITOR]: [P.CERTIFICATE_READ, P.GATEWAY_READ, P.AUDIT_READ, P.BILLING_READ],

  // legacy
  [Role.SECURITY_LEAD]: [P.CERTIFICATE_READ, P.CERTIFICATE_REQUEST, P.CERTIFICATE_IMPORT, P.CERTIFICATE_APPROVE, P.CERTIFICATE_REVOKE, P.POLICY_MANAGE, P.GATEWAY_READ, P.AUDIT_READ, P.SECURITY_MANAGE],
  [Role.DEVOPS_ENGINEER]: [...CERT_MANAGER, P.GATEWAY_ENROLL, P.GATEWAY_MANAGE],
  [Role.GATEWAY_OPERATOR]: [P.CERTIFICATE_READ, P.CERTIFICATE_DEPLOY, P.GATEWAY_READ],
  [Role.READ_ONLY]: [P.CERTIFICATE_READ, P.GATEWAY_READ],
};

export const hasPermission = (role: Role | string | null | undefined, permission: Permission): boolean =>
  !!role && !!ROLE_PERMISSIONS[role as Role]?.includes(permission);

/**
 * Endpoints still declared with @Roles(...) lists of the older roles: a newer role passes when the
 * list contains a role it stands in for. Endpoints that need finer control use @RequirePermission.
 */
export const ROLE_STANDS_IN_FOR: Partial<Record<Role, readonly Role[]>> = {
  [Role.CERT_MANAGER]: [Role.DEVOPS_ENGINEER, Role.GATEWAY_OPERATOR, Role.READ_ONLY],
  [Role.CERT_CREATOR]: [Role.READ_ONLY],
  [Role.APPROVER]: [Role.READ_ONLY],
  [Role.BILLING_MANAGER]: [],
};

/** Roles whose certificate view is limited to the products they belong to. */
export const PRODUCT_SCOPED_ROLES: readonly Role[] = [Role.CERT_CREATOR, Role.APPROVER];
