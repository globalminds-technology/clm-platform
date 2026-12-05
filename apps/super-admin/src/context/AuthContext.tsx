import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { Role, type User } from '@clm/shared-types';
import { toast } from '@clm/ui';
import { api, SUPERADMIN_TOKEN_KEY, SUPERADMIN_USER_KEY } from '../config/api';

interface AuthContextType {
  currentUser: User | null;
  isAuthLoaded: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const isAllowedRole = (role?: Role): boolean => role === Role.SUPER_ADMIN;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    try {
      const raw = localStorage.getItem(SUPERADMIN_USER_KEY);
      const parsed = raw ? (JSON.parse(raw) as User) : null;
      return parsed && isAllowedRole(parsed.role) ? parsed : null;
    } catch {
      return null;
    }
  });
  const [isAuthLoaded, setIsAuthLoaded] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem(SUPERADMIN_TOKEN_KEY);
    if (!token) {
      setIsAuthLoaded(true);
      return;
    }

    api.auth
      .me()
      .then((res) => {
        if (res?.user && isAllowedRole(res.user.role)) {
          setCurrentUser(res.user);
          localStorage.setItem(SUPERADMIN_USER_KEY, JSON.stringify(res.user));
        } else {
          localStorage.removeItem(SUPERADMIN_TOKEN_KEY);
          localStorage.removeItem(SUPERADMIN_USER_KEY);
          setCurrentUser(null);
        }
      })
      .catch(() => {
        localStorage.removeItem(SUPERADMIN_TOKEN_KEY);
        localStorage.removeItem(SUPERADMIN_USER_KEY);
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
      throw new Error('Access denied: SUPER_ADMIN role is required for this portal.');
    }

    localStorage.setItem(SUPERADMIN_TOKEN_KEY, accessToken);
    localStorage.setItem(SUPERADMIN_USER_KEY, JSON.stringify(user));
    setCurrentUser(user);
    toast.success('Authenticated', `Signed in as ${user.email}`);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      // Ignore network errors during logout cleanup
    } finally {
      localStorage.removeItem(SUPERADMIN_TOKEN_KEY);
      localStorage.removeItem(SUPERADMIN_USER_KEY);
      setCurrentUser(null);
      toast.info('Signed Out', 'Super Admin session ended.');
    }
  }, []);

  return (
    <AuthContext.Provider value={{ currentUser, isAuthLoaded, login, logout }}>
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
