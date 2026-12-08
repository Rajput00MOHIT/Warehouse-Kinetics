import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AuthUser, Role } from '@ops/contracts';
import { ApiClientError, setCsrfToken, setUnauthorizedHandler } from '../services/apiClient.js';
import {
  fetchCurrentSession,
  loginWithCredentials,
  logoutSession,
} from '../services/authClient.js';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'expired' | 'error';

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  errorMessage: string | null;
  login: (email: string, password: string, totpCode?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  hasAnyRole: (allowedRoles: readonly Role[]) => boolean;
  canAccessWarehouse: (warehouseId: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const initializedRef = useRef(false);

  const refreshSession = useCallback(async () => {
    setStatus('loading');
    setErrorMessage(null);
    try {
      const session = await fetchCurrentSession();
      setUser(session.user);
      setStatus('authenticated');
    } catch (err: unknown) {
      setUser(null);
      setCsrfToken(null);
      if (err instanceof ApiClientError && err.status === 401) {
        setStatus('unauthenticated');
      } else {
        setStatus('error');
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to reach authentication service.',
        );
      }
    }
  }, []);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setCsrfToken(null);
      setStatus('expired');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(async (email: string, password: string, totpCode?: string) => {
    setErrorMessage(null);
    const session = await loginWithCredentials({
      email,
      password,
      ...(totpCode ? { totpCode } : {}),
    });
    setUser(session.user);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutSession();
    } finally {
      setUser(null);
      setCsrfToken(null);
      setStatus('unauthenticated');
    }
  }, []);

  const hasAnyRole = useCallback(
    (allowedRoles: readonly Role[]) => {
      if (!user) return false;
      return user.roles.some((r) => allowedRoles.includes(r));
    },
    [user],
  );

  const canAccessWarehouse = useCallback(
    (warehouseId: string) => {
      if (!user) return false;
      if (user.hasGlobalWarehouseAccess) return true;
      return user.warehouseIds.includes(warehouseId);
    },
    [user],
  );

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        errorMessage,
        login,
        logout,
        refreshSession,
        hasAnyRole,
        canAccessWarehouse,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return ctx;
}
