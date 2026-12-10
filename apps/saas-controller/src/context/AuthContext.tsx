import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { Role, hasPermission, isOwnerRole, type Permission, type User } from '@clm/shared-types';
import { toast } from '@clm/ui';
import { api, PORTAL_URL, SAAS_TOKEN_KEY, SAAS_USER_KEY } from '../config/api';

interface AuthContextType {
  currentUser: User | null;
  isAuthLoaded: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  can: (permission: Permission) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Platform staff only (Super Admin, Operator, Billing). Tenants use the Tenant Portal. */
const isAllowedRole = (role?: Role): boolean => !!role && isOwnerRole(role);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    try {
      const raw = localStorage.getItem(SAAS_USER_KEY);
      const parsed = raw ? (JSON.parse(raw) as User) : null;
      return parsed && isAllowedRole(parsed.role) ? parsed : null;
    } catch {
      return null;
    }
  });
  const [isAuthLoaded, setIsAuthLoaded] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem(SAAS_TOKEN_KEY);
    if (!token) {
      setIsAuthLoaded(true);
      return;
    }

    api.auth
      .me()
      .then((res) => {
        if (res?.user && isAllowedRole(res.user.role)) {
          setCurrentUser(res.user);
          localStorage.setItem(SAAS_USER_KEY, JSON.stringify(res.user));
        } else {
          localStorage.removeItem(SAAS_TOKEN_KEY);
          localStorage.removeItem(SAAS_USER_KEY);
          setCurrentUser(null);
        }
      })
      .catch(() => {
        localStorage.removeItem(SAAS_TOKEN_KEY);
        localStorage.removeItem(SAAS_USER_KEY);
        setCurrentUser(null);
      })
      .finally(() => {
        setIsAuthLoaded(true);
      });
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const session = await api.auth.login({ email, password });
    const user = session.user;
    const accessToken = session.tokens?.accessToken || session.token;

    if (!user || !accessToken) {
      throw new Error('Authentication response missing session token.');
    }

    if (!isAllowedRole(user.role)) {
      throw new Error(`The SaaS Controller is for platform staff. Manage your organization in the Tenant Portal (${PORTAL_URL}) under Account.`);
    }

    localStorage.setItem(SAAS_TOKEN_KEY, accessToken);
    localStorage.setItem(SAAS_USER_KEY, JSON.stringify(user));
    setCurrentUser(user);
    toast.success('Authenticated', `Signed in as ${user.email}`);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      // Ignore network errors during logout cleanup
    } finally {
      localStorage.removeItem(SAAS_TOKEN_KEY);
      localStorage.removeItem(SAAS_USER_KEY);
      setCurrentUser(null);
      toast.info('Signed Out', 'SaaS Controller session ended.');
    }
  }, []);

  const can = useCallback((p: Permission) => !!currentUser && hasPermission(currentUser.role, p), [currentUser]);

  return (
    <AuthContext.Provider value={{ currentUser, isAuthLoaded, login, logout, can }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
};
