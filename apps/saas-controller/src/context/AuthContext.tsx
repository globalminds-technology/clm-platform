import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { Role, hasPermission, isOwnerRole, type Permission, type User } from '@clm/shared-types';
import { toast } from '@clm/ui';
import { api, SAAS_TOKEN_KEY, SAAS_USER_KEY } from '../config/api';

interface AuthContextType {
  currentUser: User | null;
  isAuthLoaded: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** owner = vendor staff (Super Admin, Operator, Billing); account = a tenant's admin console */
  area: 'owner' | 'account' | null;
  can: (permission: Permission) => boolean;
  /** Stores a session obtained elsewhere (company SSO callback). */
  adoptSession: (accessToken: string, user: User) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Owner roles get the owner area; Tenant Admins get their organization's account console. */
const isAllowedRole = (role?: Role): boolean => !!role && (isOwnerRole(role) || role === Role.TENANT_ADMIN);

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
      throw new Error('Access denied: the SaaS Controller is for platform staff and organization admins.');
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

  const area: 'owner' | 'account' | null = !currentUser ? null : isOwnerRole(currentUser.role) ? 'owner' : 'account';
  const can = useCallback((p: Permission) => !!currentUser && hasPermission(currentUser.role, p), [currentUser]);
  const adoptSession = useCallback((accessToken: string, user: User) => {
    if (!isAllowedRole(user.role)) throw new Error('Access denied: the SaaS Controller is for organization admins.');
    localStorage.setItem(SAAS_TOKEN_KEY, accessToken);
    localStorage.setItem(SAAS_USER_KEY, JSON.stringify(user));
    setCurrentUser(user);
  }, []);

  return (
    <AuthContext.Provider value={{ currentUser, isAuthLoaded, login, logout, area, can, adoptSession }}>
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
