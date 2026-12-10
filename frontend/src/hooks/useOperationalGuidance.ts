import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { OperationalGuidanceResponse } from '@ops/contracts';
import { useAuth } from '../app/AuthContext.js';
import { useClientContext } from '../app/ClientContext.js';
import { useWarehouse } from '../app/WarehouseContext.js';
import {
  acknowledgeGuidanceOrientation,
  fetchCurrentGuidance,
} from '../services/guidanceClient.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useOperationalGuidance() {
  const { status, user } = useAuth();
  const { selectedWarehouseId } = useWarehouse();
  const clientCtx = useClientContext();
  const selectedClientId = clientCtx?.selectedClientId ?? '';
  const location = useLocation();

  // Respect route-specific /warehouses/:id or /clients/:id when active
  const routeContext = useMemo(() => {
    const parts = location.pathname.split('/').filter(Boolean);
    let routeWhId = '';
    let routeClientId = '';
    if (parts[0] === 'warehouses' && parts[1] && UUID_RE.test(parts[1])) {
      routeWhId = parts[1];
    }
    if (parts[0] === 'clients' && parts[1] && UUID_RE.test(parts[1])) {
      routeClientId = parts[1];
    }
    return { routeWhId, routeClientId };
  }, [location.pathname]);

  const effectiveWarehouseId = routeContext.routeWhId || selectedWarehouseId;
  const effectiveClientId = routeContext.routeClientId || selectedClientId;

  const [data, setData] = useState<OperationalGuidanceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (status !== 'authenticated' || !user) {
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCurrentGuidance({
        ...(effectiveWarehouseId ? { warehouseId: effectiveWarehouseId } : {}),
        ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load operational guidance.');
    } finally {
      setLoading(false);
    }
  }, [status, user, effectiveWarehouseId, effectiveClientId]);

  useEffect(() => {
    void refresh();
  }, [refresh, location.pathname]);

  useEffect(() => {
    const onMutation = () => {
      void refresh();
    };
    window.addEventListener('wk:guidance-refresh', onMutation);
    return () => window.removeEventListener('wk:guidance-refresh', onMutation);
  }, [refresh]);

  const acknowledgeOrientation = useCallback(async () => {
    await acknowledgeGuidanceOrientation();
    await refresh();
  }, [refresh]);

  return {
    data,
    loading,
    error,
    refresh,
    acknowledgeOrientation,
  };
}
