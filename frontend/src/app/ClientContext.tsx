import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { WH02_READ_ROLES, type Client } from '@ops/contracts';
import { listClients } from '../services/wh02Client.js';
import { useAuth } from './AuthContext.js';

const STORAGE_KEY = 'wk_selected_client_id';

export interface ClientContextValue {
  clients: Client[];
  selectedClientId: string;
  selectedClient: Client | null;
  loading: boolean;
  setSelectedClientId: (id: string) => void;
  refreshClients: () => Promise<void>;
}

const ClientContext = createContext<ClientContextValue | null>(null);

export function ClientProvider({ children }: { children: ReactNode }) {
  const { status, hasAnyRole } = useAuth();
  const [clients, setClients] = useState<Client[]>([]);
  const [selectedClientId, setSelectedClientIdState] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [loading, setLoading] = useState(false);

  const canListClients = hasAnyRole(WH02_READ_ROLES);

  const refreshClients = useCallback(async () => {
    if (status !== 'authenticated' || !canListClients) {
      setClients([]);
      return;
    }
    setLoading(true);
    try {
      const res = await listClients({ page: 1, pageSize: 100 });
      setClients(res.items);
      setSelectedClientIdState((prev) => {
        if (!prev) return '';
        const valid = res.items.some((c) => c.id === prev);
        if (!valid) {
          try {
            localStorage.removeItem(STORAGE_KEY);
          } catch {
            // ignore
          }
          return '';
        }
        return prev;
      });
    } catch {
      setClients([]);
    } finally {
      setLoading(false);
    }
  }, [status, canListClients]);

  useEffect(() => {
    if (status === 'authenticated') {
      void refreshClients();
    } else if (status === 'unauthenticated' || status === 'expired') {
      setClients([]);
      setSelectedClientIdState('');
    }
  }, [status, refreshClients]);

  const setSelectedClientId = useCallback((id: string) => {
    setSelectedClientIdState(id);
    try {
      if (id) localStorage.setItem(STORAGE_KEY, id);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) ?? null,
    [clients, selectedClientId],
  );

  const value = useMemo<ClientContextValue>(
    () => ({
      clients,
      selectedClientId,
      selectedClient,
      loading,
      setSelectedClientId,
      refreshClients,
    }),
    [clients, selectedClientId, selectedClient, loading, setSelectedClientId, refreshClients],
  );

  return <ClientContext.Provider value={value}>{children}</ClientContext.Provider>;
}

export function useClientContext(): ClientContextValue | null {
  return useContext(ClientContext);
}
