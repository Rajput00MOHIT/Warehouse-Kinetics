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
