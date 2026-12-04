import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  WH04_RECEIVE_ROLES,
  WH05_EXECUTE_ROLES,
  WH09_EXECUTE_ROLES,
  WH10_EXECUTE_ROLES,
  type AuthUser,
  type Role,
} from '@ops/contracts';
import { ApiClientError, setBearerToken, setCsrfToken, setUnauthorizedHandler } from '../services/apiClient.js';
import { clearOfflineMutations, setOfflineQueueUser } from '../services/offlineQueue.js';
import {
  fetchCurrentSession,
  loginWithCredentials,
  logoutSession,
} from '../services/scanApi.js';

export const SCAN_OPERATOR_ROLES: readonly Role[] = [
  ...new Set([
    ...WH04_RECEIVE_ROLES,
    ...WH05_EXECUTE_ROLES,
    ...WH09_EXECUTE_ROLES,
    ...WH10_EXECUTE_ROLES,
  ]),
];

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'expired' | 'error';

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  errorMessage: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  hasAnyRole: (allowedRoles: readonly Role[]) => boolean;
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
      setOfflineQueueUser(session.user.id);
      setUser(session.user);
      setStatus('authenticated');
    } catch (err: unknown) {
      setUser(null);
      setCsrfToken(null);
      setBearerToken(null);
      setOfflineQueueUser(null);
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
      setBearerToken(null);
      setOfflineQueueUser(null);
      setStatus('expired');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setErrorMessage(null);
    const session = await loginWithCredentials({ email, password });
    setOfflineQueueUser(session.user.id);
    setUser(session.user);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutSession();
    } finally {
      clearOfflineMutations();
      setOfflineQueueUser(null);
      setBearerToken(null);
      setCsrfToken(null);
      setUser(null);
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
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
