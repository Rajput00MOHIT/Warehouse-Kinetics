import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Warehouse } from '@ops/contracts';
import { useAuth } from './AuthContext.js';
import { listWarehouses } from '../services/wh01Client.js';

const STORAGE_KEY = 'wk_selected_warehouse_id';

interface WarehouseContextValue {
  warehouses: Warehouse[];
  selectedWarehouseId: string;
  selectedWarehouse: Warehouse | null;
  setSelectedWarehouseId: (id: string) => void;
  loading: boolean;
}

const WarehouseContext = createContext<WarehouseContextValue | null>(null);

export function WarehouseProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseIdState] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (status !== 'authenticated') {
      setWarehouses([]);
      return;
    }
    let active = true;
    setLoading(true);
    listWarehouses({ page: 1, pageSize: 100 })
      .then((res) => {
        if (!active) return;
        const items = res.items ?? [];
        setWarehouses(items);
        setSelectedWarehouseIdState((prev) => {
          const valid = prev && items.some((w) => w.id === prev);
          const next = valid ? prev : (items[0]?.id ?? '');
          try {
            if (next) localStorage.setItem(STORAGE_KEY, next);
          } catch {
            // ignore
          }
          return next;
        });
      })
      .catch(() => {
        if (active) setWarehouses([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [status]);

  const setSelectedWarehouseId = useCallback((id: string) => {
    setSelectedWarehouseIdState(id);
    try {
      if (id) {
        localStorage.setItem(STORAGE_KEY, id);
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, []);

  const selectedWarehouse =
    warehouses.find((w) => w.id === selectedWarehouseId) ?? null;

  return (
    <WarehouseContext.Provider
      value={{
        warehouses,
        selectedWarehouseId,
        selectedWarehouse,
        setSelectedWarehouseId,
        loading,
      }}
    >
      {children}
    </WarehouseContext.Provider>
  );
}

export function useWarehouse(): WarehouseContextValue {
  const ctx = useContext(WarehouseContext);
  if (!ctx) {
    return {
      warehouses: [],
      selectedWarehouseId: '',
      selectedWarehouse: null,
      setSelectedWarehouseId: () => undefined,
      loading: false,
    };
  }
  return ctx;
}

/**
 * Two-way syncs a page's warehouse selector with the global header WarehouseContext,
 * while falling back to listWarehouses() when rendered standalone in unit tests.
 */
export function useSyncedWarehouse() {
  const {
    warehouses: globalWarehouses,
    selectedWarehouseId: globalWarehouseId,
    setSelectedWarehouseId: setGlobalWarehouseId,
    loading: globalLoading,
  } = useWarehouse();
  const [localWarehouses, setLocalWarehouses] = useState<Warehouse[]>([]);
  const [localWarehouseId, setLocalWarehouseId] = useState('');
  const [warehouseError, setWarehouseError] = useState<string | null>(null);

  useEffect(() => {
    if (globalWarehouses.length > 0) return;
    let active = true;
    listWarehouses({ page: 1, pageSize: 100 })
      .then((res) => {
        if (!active) return;
        const items = res.items ?? [];
        setLocalWarehouses(items);
        if (items[0] && !localWarehouseId) {
          setLocalWarehouseId(items[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setWarehouseError(err instanceof Error ? err.message : 'Failed to load warehouses.');
      });
    return () => {
      active = false;
    };
  }, [globalWarehouses.length, localWarehouseId]);

  const warehouses = globalWarehouses.length > 0 ? globalWarehouses : localWarehouses;
  const selectedWarehouseId = globalWarehouseId || localWarehouseId;
  const setSelectedWarehouseId = useCallback(
    (id: string) => {
      setLocalWarehouseId(id);
      if (globalWarehouses.length > 0) {
        setGlobalWarehouseId(id);
      }
    },
    [globalWarehouses.length, setGlobalWarehouseId],
  );

  return {
    warehouses,
    selectedWarehouseId,
    setSelectedWarehouseId,
    loading: globalLoading,
    warehouseError,
  };
}

/**
 * Two-way syncs a page's optional warehouseFilter (supporting "" = All Warehouses)
 * with the global header WarehouseContext, with listWarehouses() fallback for unit tests.
 */
export function useSyncedWarehouseFilter() {
  const {
    warehouses: globalWarehouses,
    selectedWarehouseId: globalWarehouseId,
    setSelectedWarehouseId: setGlobalWarehouseId,
  } = useWarehouse();
  const [localWarehouses, setLocalWarehouses] = useState<Warehouse[]>([]);
  const [warehouseFilter, setLocalFilter] = useState<string>(globalWarehouseId);

  useEffect(() => {
    if (globalWarehouseId) {
      setLocalFilter(globalWarehouseId);
    }
  }, [globalWarehouseId]);

  useEffect(() => {
    if (globalWarehouses.length > 0) return;
    let active = true;
    listWarehouses({ page: 1, pageSize: 100 })
      .then((res) => {
        if (active) setLocalWarehouses(res.items ?? []);
      })
      .catch(() => {
        if (active) setLocalWarehouses([]);
      });
    return () => {
      active = false;
    };
  }, [globalWarehouses.length]);

  const warehouses = globalWarehouses.length > 0 ? globalWarehouses : localWarehouses;
  const setWarehouseFilter = useCallback(
    (id: string) => {
      setLocalFilter(id);
      if (id && globalWarehouses.length > 0) {
        setGlobalWarehouseId(id);
      }
    },
    [globalWarehouses.length, setGlobalWarehouseId],
  );

  return { warehouses, warehouseFilter, setWarehouseFilter };
}
