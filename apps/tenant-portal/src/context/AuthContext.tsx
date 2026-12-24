import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { Role, Permission, hasPermission, type User, type Tenant, TenantStatus } from '@clm/shared-types';
import { api } from '../config/api';
import { toast } from '@clm/ui';

export type TenantAction =
  | 'addCert'
  | 'deploy'
  | 'revoke'
  | 'enrollGateway'
  | 'manageTeam'
  | 'manageSettings'
  | 'managePolicy'
  | 'viewAudit'
  | 'viewCompliance'
  | 'viewGateways';

interface AuthContextType {
  currentUser: User | null;
  currentTenant: Tenant | null;
  setCurrentUser: React.Dispatch<React.SetStateAction<User | null>>;
  setCurrentTenant: React.Dispatch<React.SetStateAction<Tenant | null>>;
  logout: () => void;
  checkTenantVerificationStatus: (manual?: boolean) => Promise<void>;
  isCheckingStatus: boolean;
  isAuthLoaded: boolean;
  can: (action: TenantAction) => boolean;
  /** Platform products enabled for the tenant (CLM, MONITORING). */
  enabledProducts: string[];
  hasProduct: (code: string) => boolean;
  isRole: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    try {
      const u = localStorage.getItem('clm_tenant_user');
      return u ? JSON.parse(u) : null;
    } catch {
      return null;
    }
  });

  const [currentTenant, setCurrentTenant] = useState<Tenant | null>(() => {
    try {
      const o = localStorage.getItem('clm_tenant_org');
      return o ? JSON.parse(o) : null;
    } catch {
      return null;
    }
  });

  const [enabledProducts, setEnabledProducts] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('clm_tenant_products') || '["CLM"]');
    } catch {
      return ['CLM'];
    }
  });
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [isAuthLoaded, setIsAuthLoaded] = useState(false);

  // Sign-out restarts the page; say so once it is back.
  useEffect(() => {
    try {
      if (sessionStorage.getItem('clm_signed_out')) {
        sessionStorage.removeItem('clm_signed_out');
        toast.info('Signed Out', 'You have been safely signed out.');
      }
    } catch {
      /* private mode */
    }
  }, []);

  // Validate token & hydrate from /auth/me on mount and whenever the signed-in user changes
  useEffect(() => {
    const token = localStorage.getItem('clm_tenant_jwt') || localStorage.getItem('clm_access_token');
    // A slow answer for a user who has since signed out must never overwrite the next user.
    let stale = false;
    if (token) {
      api.auth.me()
        .then((res: any) => {
          if (stale) return;
          if (res?.user) {
            setCurrentUser(res.user);
            localStorage.setItem('clm_tenant_user', JSON.stringify(res.user));
          }
          if (Array.isArray(res?.enabledProducts)) {
            setEnabledProducts(res.enabledProducts);
            localStorage.setItem('clm_tenant_products', JSON.stringify(res.enabledProducts));
          }
          if (res?.tenant) {
            setCurrentTenant(res.tenant);
            localStorage.setItem('clm_tenant_org', JSON.stringify(res.tenant));
          }
        })
        .catch((err: any) => {
          if (stale) return;
          if (err?.status === 401 || err?.statusCode === 401) {
            // Token strictly invalid or expired
            localStorage.removeItem('clm_tenant_jwt');
            localStorage.removeItem('clm_access_token');
            localStorage.removeItem('clm_tenant_user');
            localStorage.removeItem('clm_tenant_org');
            localStorage.removeItem('clm_tenant_products');
            setCurrentUser(null);
            setCurrentTenant(null);
            setEnabledProducts(['CLM']);
            toast.error('Session Expired', 'Your session has ended. Please sign in again.');
          } else {
            toast.error(
              'Connection Error',
              err?.message || 'Could not reach the server to verify your session.',
            );
          }
        })
        .finally(() => {
          if (!stale) setIsAuthLoaded(true);
        });
    } else {
      setIsAuthLoaded(true);
    }
    return () => {
      stale = true;
    };
  }, [currentUser?.id]);

  const logout = useCallback(() => {
    void (async () => {
      // End the session on the server first (it also clears the refresh cookie), so a late reply
      // from this session can never arrive after the next person has signed in.
      await Promise.race([api.auth.logout().catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]);
      for (const k of ['clm_tenant_user', 'clm_tenant_org', 'clm_tenant_jwt', 'clm_access_token', 'clm_tenant_products']) localStorage.removeItem(k);
      setCurrentUser(null);
      setCurrentTenant(null);
      setEnabledProducts(['CLM']);
      // Reload so nothing of the previous user (open tab, cached lists, pending requests) is left behind.
      try {
        sessionStorage.setItem('clm_signed_out', '1');
      } catch {
        /* private mode */
      }
      window.location.replace(window.location.pathname);
    })();
  }, []);

  const can = useCallback(
    (action: TenantAction): boolean => {
      if (!currentUser?.role) return false;
      const need: Record<TenantAction, Permission> = {
        addCert: Permission.CERTIFICATE_REQUEST,
        deploy: Permission.CERTIFICATE_DEPLOY,
        revoke: Permission.CERTIFICATE_REVOKE,
        enrollGateway: Permission.GATEWAY_ENROLL,
        manageTeam: Permission.USER_MANAGE,
        manageSettings: Permission.ACCOUNT_MANAGE,
        managePolicy: Permission.POLICY_MANAGE,
        viewAudit: Permission.AUDIT_READ,
        viewCompliance: Permission.AUDIT_READ,
        viewGateways: Permission.GATEWAY_READ,
      };
      // The audit log API admits fewer roles than hold AUDIT_READ; asking anyway is logged as access probing.
      if (action === 'viewAudit') return [Role.SUPER_ADMIN, Role.TENANT_ADMIN, Role.SECURITY_LEAD, Role.AUDITOR].includes(currentUser.role);
      return hasPermission(currentUser.role, need[action]);
    },
    [currentUser?.role],
  );

  const hasProduct = useCallback((code: string) => enabledProducts.includes(code), [enabledProducts]);

  const isRole = useCallback(
    (...roles: Role[]): boolean => {
      return Boolean(currentUser && roles.includes(currentUser.role));
    },
    [currentUser],
  );

  const checkTenantVerificationStatus = useCallback(async (manual = false) => {
    if (manual) setIsCheckingStatus(true);
    try {
      const res = await api.tenants.getMyStatus();
      if (res && res.tenant) {
        setCurrentTenant(res.tenant);
        localStorage.setItem('clm_tenant_org', JSON.stringify(res.tenant));
        if (res.status === TenantStatus.ACTIVE && currentTenant?.status !== TenantStatus.ACTIVE) {
          toast.success('Account Approved!', 'Your organization has been verified and active access unlocked.');
        }
      }
    } catch {
      // Offline / error
    } finally {
      if (manual) setIsCheckingStatus(false);
    }
  }, [currentTenant?.status]);

  // Tenant onboarding is immediate (ACTIVE); no PENDING_APPROVAL polling needed

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        currentTenant,
        setCurrentUser,
        setCurrentTenant,
        logout,
        checkTenantVerificationStatus,
        isCheckingStatus,
        isAuthLoaded,
        can,
        enabledProducts,
        hasProduct,
        isRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    try {
      const u = localStorage.getItem('clm_tenant_user');
      const o = localStorage.getItem('clm_tenant_org');
      return {
        currentUser: u ? JSON.parse(u) : null,
        currentTenant: o ? JSON.parse(o) : null,
        setCurrentUser: () => { },
        setCurrentTenant: () => { },
        logout: () => {
          void api.auth.logout().catch(() => undefined);
          localStorage.removeItem('clm_tenant_user');
          localStorage.removeItem('clm_tenant_org');
          localStorage.removeItem('clm_tenant_jwt');
          localStorage.removeItem('clm_access_token');
          window.location.reload();
        },
        checkTenantVerificationStatus: async () => { },
        isCheckingStatus: false,
        isAuthLoaded: true,
        can: () => false,
        enabledProducts: [] as string[],
        hasProduct: () => false,
        isRole: () => false,
      };
    } catch {
      return {
        currentUser: null,
        currentTenant: null,
        setCurrentUser: () => { },
        setCurrentTenant: () => { },
        logout: () => { },
        checkTenantVerificationStatus: async () => { },
        isCheckingStatus: false,
        isAuthLoaded: false,
        can: () => false,
        enabledProducts: [] as string[],
        hasProduct: () => false,
        isRole: () => false,
      };
    }
  }
  return context;
};
