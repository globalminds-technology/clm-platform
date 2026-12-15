export enum Role {
  // Owner (platform vendor) roles: SaaS Controller owner area and Super Admin only
  SUPER_ADMIN = 'SUPER_ADMIN',
  SAAS_OPERATOR = 'SAAS_OPERATOR', // "Operator": tenants, plans, offers, releases
  BILLING_MANAGER = 'BILLING_MANAGER', // "Billing": plans, invoices, marketplace billing

  // Tenant roles
  TENANT_ADMIN = 'TENANT_ADMIN',
  CERT_MANAGER = 'CERT_MANAGER', // create, import, allocate to substations, deploy
  CERT_CREATOR = 'CERT_CREATOR', // request/purchase/import and choose placements on own requests
  APPROVER = 'APPROVER', // approve or reject requests of their products
  AUDITOR = 'AUDITOR', // read-only inventory, expiry, compliance, audit

  // Legacy tenant roles (kept working; map onto the roles above)
  SECURITY_LEAD = 'SECURITY_LEAD',
  DEVOPS_ENGINEER = 'DEVOPS_ENGINEER',
  GATEWAY_OPERATOR = 'GATEWAY_OPERATOR',
  READ_ONLY = 'READ_ONLY',
}

export const OWNER_ROLES: readonly Role[] = [Role.SUPER_ADMIN, Role.SAAS_OPERATOR, Role.BILLING_MANAGER];
export const TENANT_ROLES: readonly Role[] = [
  Role.TENANT_ADMIN, Role.CERT_MANAGER, Role.CERT_CREATOR, Role.APPROVER, Role.AUDITOR,
  Role.SECURITY_LEAD, Role.DEVOPS_ENGINEER, Role.GATEWAY_OPERATOR, Role.READ_ONLY,
];
/** Roles offered when inviting users or mapping SSO groups (legacy roles are not offered any more). */
export const ASSIGNABLE_TENANT_ROLES: readonly Role[] = [Role.TENANT_ADMIN, Role.CERT_MANAGER, Role.CERT_CREATOR, Role.APPROVER, Role.AUDITOR];
export const isOwnerRole = (r?: string | null) => !!r && (OWNER_ROLES as readonly string[]).includes(r);

export const ROLE_LABELS: Record<Role, string> = {
  [Role.SUPER_ADMIN]: 'Super Admin',
  [Role.SAAS_OPERATOR]: 'Operator',
  [Role.BILLING_MANAGER]: 'Billing',
  [Role.TENANT_ADMIN]: 'Tenant Admin',
  [Role.CERT_MANAGER]: 'Certificate Manager',
  [Role.CERT_CREATOR]: 'Certificate Creator',
  [Role.APPROVER]: 'Approver',
  [Role.AUDITOR]: 'Auditor',
  [Role.SECURITY_LEAD]: 'Security Lead (legacy)',
  [Role.DEVOPS_ENGINEER]: 'DevOps Engineer (legacy)',
  [Role.GATEWAY_OPERATOR]: 'Gateway Operator (legacy)',
  [Role.READ_ONLY]: 'Read only (legacy)',
};

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  INVITED = 'INVITED',
  SUSPENDED = 'SUSPENDED',
  DEACTIVATED = 'DEACTIVATED',
}

export interface User {
  id: string;
  tenantId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  status: UserStatus;
  /** LOCAL password account or SSO (Keycloak) account */
  authSource?: 'LOCAL' | 'SSO';
  identityProvider?: string | null;
  /** Products of the tenant (certificate products) and the user's role in each */
  productRoles?: { productId: string; productName?: string; role: ProductRole }[];
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InviteMemberRequest {
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  password?: string;
}

export interface UpdateMemberRoleRequest {
  userId: string;
  role: Role;
}

export interface UpdateMemberStatusRequest {
  userId: string;
  status: UserStatus;
}

export interface MemberListItem extends User {
  tenantName?: string;
}

export interface AuthSession {
  user: User;
  tenantId: string;
  tenant?: any;
  token?: string;
  expiresAt?: string;
  tokens?: {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
  };
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ForgotPasswordResponse {
  message: string;
  devCode?: string;
}

export interface ResetPasswordRequest {
  email: string;
  token: string;
  newPassword: string;
}

export interface ResetPasswordResponse {
  message: string;
}


export type ProductRole = 'OWNER' | 'APPROVER' | 'MANAGER' | 'CREATOR' | 'VIEWER';
