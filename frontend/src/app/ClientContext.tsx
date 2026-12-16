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
import { listWarehouses } from '../services/wh01Client.js';
import { listClients } from '../services/wh02Client.js';
import { useAuth } from './AuthContext.js';
import { useWarehouse } from './WarehouseContext.js';

const STORAGE_KEY = 'wk_selected_client_id';

export interface ClientContextValue {
  clients: Client[];
  selectedClientId: string;
  selectedClient: Client | null;
  allocatedWarehouseIds: string[] | null;
  loading: boolean;
  setSelectedClientId: (id: string) => void;
  refreshClients: () => Promise<void>;
}

const ClientContext = createContext<ClientContextValue | null>(null);

export function ClientProvider({ children }: { children: ReactNode }) {
  const { status, hasAnyRole } = useAuth();
  const { selectedWarehouseId } = useWarehouse();
  const [clients, setClients] = useState<Client[]>([]);
  const [allocatedWarehouseIds, setAllocatedWarehouseIds] = useState<string[] | null>(null);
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
      const res = await listClients({
        page: 1,
        pageSize: 100,
        ...(selectedWarehouseId ? { warehouseId: selectedWarehouseId } : {}),
      });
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
  }, [status, canListClients, selectedWarehouseId]);

  useEffect(() => {
    if (status !== 'authenticated' || !selectedClientId) {
      setAllocatedWarehouseIds(null);
      return;
    }
    let active = true;
    void listWarehouses({ page: 1, pageSize: 100, clientId: selectedClientId })
      .then((res) => {
        if (active) {
          setAllocatedWarehouseIds((res.items ?? []).map((w) => w.id));
        }
      })
      .catch(() => {
        if (active) setAllocatedWarehouseIds(null);
      });
    return () => {
      active = false;
    };
  }, [status, selectedClientId]);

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
      allocatedWarehouseIds,
      loading,
      setSelectedClientId,
      refreshClients,
    }),
    [clients, selectedClientId, selectedClient, allocatedWarehouseIds, loading, setSelectedClientId, refreshClients],
  );

  return <ClientContext.Provider value={value}>{children}</ClientContext.Provider>;
}

export function useClientContext(): ClientContextValue | null {
  return useContext(ClientContext);
}

export function useSyncedClientFilter() {
  const ctx = useClientContext();
  const [clientFilter, setLocalClientFilter] = useState<string>(ctx?.selectedClientId ?? '');

  useEffect(() => {
    if (ctx) {
      setLocalClientFilter(ctx.selectedClientId);
    }
  }, [ctx?.selectedClientId]);

  const setClientFilter = useCallback(
    (nextId: string) => {
      setLocalClientFilter(nextId);
      ctx?.setSelectedClientId(nextId);
    },
    [ctx],
  );

  return {
    clientFilter,
    setClientFilter,
    selectedClient: ctx?.selectedClient ?? null,
    clients: ctx?.clients ?? [],
  };
}
