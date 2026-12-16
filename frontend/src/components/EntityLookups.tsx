import { useCallback } from 'react';
import type { LocationType, OutboundOrderStatus } from '@ops/contracts';
import { useAuth } from '../app/AuthContext.js';
import { getWarehouse, listLocations, listWarehouses } from '../services/wh01Client.js';
import { getClient, listClients } from '../services/wh02Client.js';
import { getProductDetail, listProducts } from '../services/wh03Client.js';
import { getReceiptDetail, listReceipts } from '../services/wh04Client.js';
import { getOrderDetail, listOrders } from '../services/wh08Client.js';
import {
  getDispatchLoad,
  getShipment,
  listDispatchLoads,
  listShipments,
} from '../services/wh11Client.js';
import { getGatePass, listGatePasses } from '../services/gateClient.js';
import { getEmployeeDetail, listEmployees } from '../services/usersClient.js';
import { getPickWave, listPickWaves } from '../services/waveClient.js';
import {
  SearchableLookup,
  type LookupOption,
  type LookupPageResult,
} from './SearchableLookup.js';

export interface EntityLookupProps {
  id?: string | undefined;
  ariaLabel?: string | undefined;
  value: string;
  onChange: (value: string) => void;
  emptyOptionLabel?: string | undefined;
  required?: boolean | undefined;
  disabled?: boolean | undefined;
}

export interface WarehouseLookupProps extends EntityLookupProps {
  statusFilter?: 'active' | 'inactive' | undefined;
  clientId?: string | undefined;
}

export interface ClientLookupProps extends EntityLookupProps {
  statusFilter?: 'active' | 'onboarding' | 'suspended' | 'offboarded' | undefined;
  warehouseId?: string | undefined;
}

export function WarehouseLookup({
  id,
  ariaLabel = 'Warehouse',
  value,
  onChange,
  emptyOptionLabel = 'Select warehouse...',
  required = false,
  disabled = false,
  statusFilter,
  clientId,
}: WarehouseLookupProps) {
  const { canAccessWarehouse } = useAuth();

  const fetchPage = useCallback(
    async ({
      page,
      pageSize,
      search,
    }: {
      page: number;
      pageSize: number;
      search: string;
    }): Promise<LookupPageResult> => {
      const res = await listWarehouses({
        page,
        pageSize,
        ...(search ? { search } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(clientId ? { clientId } : {}),
      });
      const items = (res.items ?? [])
        .filter((w) => canAccessWarehouse(w.id))
        .map((w) => ({
          value: w.id,
          label: `${w.code} — ${w.name}`,
        }));
      return {
        items,
        page: res.pagination?.page ?? page,
        totalPages: res.pagination?.totalPages ?? 1,
        totalItems: res.pagination?.totalItems ?? items.length,
      };
    },
    [canAccessWarehouse, statusFilter, clientId],
  );

  const resolveById = useCallback(
    async (warehouseId: string): Promise<LookupOption | null> => {
      if (!canAccessWarehouse(warehouseId)) return null;
      const w = await getWarehouse(warehouseId);
      return { value: w.id, label: `${w.code} — ${w.name}` };
    },
    [canAccessWarehouse],
  );

  return (
    <SearchableLookup
      {...(id !== undefined ? { id } : {})}
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      fetchPage={fetchPage}
      resolveById={resolveById}
      emptyOptionLabel={emptyOptionLabel}
      searchPlaceholder="Search warehouse code or name..."
      required={required}
      disabled={disabled}
    />
  );
}

export function ClientLookup({
  id,
  ariaLabel = 'Client',
  value,
  onChange,
  emptyOptionLabel = 'Select client...',
  required = false,
  disabled = false,
  statusFilter,
  warehouseId,
}: ClientLookupProps) {
  const fetchPage = useCallback(
    async ({
      page,
      pageSize,
      search,
    }: {
      page: number;
      pageSize: number;
      search: string;
    }): Promise<LookupPageResult> => {
      const res = await listClients({
        page,
        pageSize,
        ...(search ? { search } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      });
      const items = (res.items ?? []).map((c) => ({
        value: c.id,
        label: `${c.code} — ${c.displayName}`,
      }));
      return {
        items,
        page: res.pagination?.page ?? page,
        totalPages: res.pagination?.totalPages ?? 1,
        totalItems: res.pagination?.totalItems ?? items.length,
      };
    },
    [statusFilter, warehouseId],
  );

  const resolveById = useCallback(async (clientId: string): Promise<LookupOption | null> => {
    const c = await getClient(clientId);
    return { value: c.id, label: `${c.code} — ${c.displayName}` };
  }, []);

  return (
    <SearchableLookup
      {...(id !== undefined ? { id } : {})}
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      fetchPage={fetchPage}
      resolveById={resolveById}
      emptyOptionLabel={emptyOptionLabel}
      searchPlaceholder="Search client code or name..."
      required={required}
      disabled={disabled}
    />
  );
}

export interface ProductLookupProps extends EntityLookupProps {
  clientId?: string | undefined;
  statusFilter?: 'draft' | 'active' | 'discontinued' | undefined;
  searchPlaceholder?: string | undefined;
}

export function ProductLookup({
  id,
  ariaLabel = 'Product',
  value,
  onChange,
  emptyOptionLabel = 'Select product / SKU...',
  searchPlaceholder = 'Search SKU code or product name...',
  required = false,
  disabled = false,
  clientId,
  statusFilter = 'active',
}: ProductLookupProps) {
  const fetchPage = useCallback(
    async ({
      page,
      pageSize,
      search,
    }: {
      page: number;
      pageSize: number;
      search: string;
    }): Promise<LookupPageResult> => {
      const res = await listProducts({
        page,
        pageSize,
        ...(search ? { search } : {}),
        ...(clientId ? { clientId } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      });
      const items = (res.items ?? []).map((p) => ({
        value: p.id,
        label: `${p.skuCode} — ${p.name}`,
      }));
      return {
        items,
        page: res.pagination?.page ?? page,
        totalPages: res.pagination?.totalPages ?? 1,
        totalItems: res.pagination?.totalItems ?? items.length,
      };
    },
    [clientId, statusFilter],
  );

  const resolveById = useCallback(async (productId: string): Promise<LookupOption | null> => {
    try {
      const p = await getProductDetail(productId);
      return { value: p.id, label: `${p.skuCode} — ${p.name}` };
    } catch {
      return null;
    }
  }, []);

  return (
    <SearchableLookup
      {...(id !== undefined ? { id } : {})}
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      fetchPage={fetchPage}
      resolveById={resolveById}
      emptyOptionLabel={emptyOptionLabel}
      searchPlaceholder={searchPlaceholder}
      required={required}
      disabled={disabled}
    />
  );
}

export interface OrderLookupProps extends EntityLookupProps {
  warehouseId?: string | undefined;
  clientId?: string | undefined;
  statusFilter?: OutboundOrderStatus | undefined;
  searchPlaceholder?: string | undefined;
}

export function OrderLookup({
  id,
  ariaLabel = 'Outbound Order',
  value,
  onChange,
  emptyOptionLabel = 'Select outbound order...',
  searchPlaceholder = 'Search order # or reference...',
  required = false,
  disabled = false,
  warehouseId,
  clientId,
  statusFilter,
}: OrderLookupProps) {
  const { canAccessWarehouse } = useAuth();

  const fetchPage = useCallback(
    async ({
      page,
      pageSize,
      search,
    }: {
      page: number;
      pageSize: number;
      search: string;
    }): Promise<LookupPageResult> => {
      const res = await listOrders({
        page,
        pageSize,
        ...(search ? { search } : {}),
        ...(warehouseId ? { warehouseId } : {}),
        ...(clientId ? { clientId } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      });
      const items = (res.items ?? [])
        .filter((o) => canAccessWarehouse(o.warehouseId))
        .map((o) => ({
          value: o.id,
          label: `${o.orderNumber} — ${o.orderReference} (${o.status})`,
        }));
      return {
        items,
        page: res.pagination?.page ?? page,
        totalPages: res.pagination?.totalPages ?? 1,
        totalItems: res.pagination?.totalItems ?? items.length,
      };
    },
    [canAccessWarehouse, warehouseId, clientId, statusFilter],
  );

  const resolveById = useCallback(
    async (orderId: string): Promise<LookupOption | null> => {
      try {
        const detail = await getOrderDetail(orderId);
        if (!canAccessWarehouse(detail.order.warehouseId)) return null;
        return {
          value: detail.order.id,
          label: `${detail.order.orderNumber} — ${detail.order.orderReference} (${detail.order.status})`,
        };
      } catch {
        return null;
      }
    },
    [canAccessWarehouse],
  );

  return (
    <SearchableLookup
      {...(id !== undefined ? { id } : {})}
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      fetchPage={fetchPage}
      resolveById={resolveById}
      emptyOptionLabel={emptyOptionLabel}
      searchPlaceholder={searchPlaceholder}
      required={required}
      disabled={disabled}
    />
  );
}


export interface LocationLookupProps extends EntityLookupProps {
  warehouseId: string;
  locationType?: LocationType | undefined;
  statusFilter?: 'active' | 'blocked' | 'inactive' | undefined;
  searchPlaceholder?: string | undefined;
}

export function LocationLookup({
  id,
  ariaLabel = 'Location',
  value,
  onChange,
  emptyOptionLabel = 'Select location...',
  searchPlaceholder = 'Search location code...',
  required = false,
  disabled = false,
  warehouseId,
  locationType,
  statusFilter = 'active',
}: LocationLookupProps) {
  const fetchPage = useCallback(
    async ({
      page,
      pageSize,
      search,
    }: {
      page: number;
      pageSize: number;
      search: string;
    }): Promise<LookupPageResult> => {
      if (!warehouseId) {
        return { items: [], page: 1, totalPages: 1, totalItems: 0 };
      }
      const res = await listLocations(warehouseId, {
        page,
        pageSize,
        ...(search ? { search } : {}),
        ...(locationType ? { locationType } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      });
      const items = (res.items ?? []).map((l) => ({
        value: l.id,
        label: `${l.locationCode} (${l.locationType})`,
      }));
      return {
        items,
        page: res.pagination?.page ?? page,
        totalPages: res.pagination?.totalPages ?? 1,
        totalItems: res.pagination?.totalItems ?? items.length,
      };
    },
    [warehouseId, locationType, statusFilter],
  );

  const resolveById = useCallback(
    async (locationId: string): Promise<LookupOption | null> => {
      if (!warehouseId) return null;
      try {
        const res = await listLocations(warehouseId, { page: 1, pageSize: 100 });
        const loc = (res.items ?? []).find((l) => l.id === locationId);
        if (!loc) return null;
        return {
          value: loc.id,
          label: `${loc.locationCode} (${loc.locationType})`,
        };
      } catch {
        return null;
      }
    },
    [warehouseId],
  );

  return (
    <SearchableLookup
      {...(id !== undefined ? { id } : {})}
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      fetchPage={fetchPage}
      resolveById={resolveById}
      emptyOptionLabel={emptyOptionLabel}
      searchPlaceholder={searchPlaceholder}
      required={required}
      disabled={disabled || !warehouseId}
    />
  );
}

export interface ScopedEntityLookupProps extends EntityLookupProps {
  warehouseId?: string | undefined;
  clientId?: string | undefined;
  searchPlaceholder?: string | undefined;
}

export function UserLookup({
  id,
  ariaLabel = 'Employee',
  value,
  onChange,
  emptyOptionLabel = 'Select employee...',
  searchPlaceholder = 'Search employee name or email...',
  required = false,
  disabled = false,
  warehouseId,
}: ScopedEntityLookupProps) {
  const fetchPage = useCallback(
    async ({ page, pageSize, search }: { page: number; pageSize: number; search: string }): Promise<LookupPageResult> => {
      const res = await listEmployees({
        page,
        pageSize,
        isActive: true,
        ...(search ? { search } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      });
      const items = (res.items ?? []).map((u) => ({
        value: u.id,
        label: `${u.fullName} (${u.email})`,
      }));
      return {
        items,
        page: res.pagination?.page ?? page,
        totalPages: res.pagination?.totalPages ?? 1,
        totalItems: res.pagination?.totalItems ?? items.length,
      };
    },
    [warehouseId],
  );

  const resolveById = useCallback(async (userId: string): Promise<LookupOption | null> => {
    try {
      const res = await getEmployeeDetail(userId);
      const u = res.employee;
      return { value: u.id, label: `${u.fullName} (${u.email})` };
    } catch {
      return null;
    }
  }, []);

  return (
    <SearchableLookup
      {...(id !== undefined ? { id } : {})}
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      fetchPage={fetchPage}
      resolveById={resolveById}
      emptyOptionLabel={emptyOptionLabel}
      searchPlaceholder={searchPlaceholder}
      required={required}
      disabled={disabled}
    />
  );
}

export function WaveLookup({
  id,
  ariaLabel = 'Pick Wave',
  value,
  onChange,
  emptyOptionLabel = 'Select pick wave...',
  searchPlaceholder = 'Search wave number...',
  required = false,
  disabled = false,
  warehouseId,
}: ScopedEntityLookupProps) {
  const fetchPage = useCallback(
    async ({ page, pageSize, search }: { page: number; pageSize: number; search: string }): Promise<LookupPageResult> => {
      const res = await listPickWaves({
        page,
        pageSize,
        ...(search ? { search } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      });
      const items = (res.items ?? []).map((w) => ({
        value: w.id,
        label: `${w.waveNumber} (${w.status})`,
      }));
      return {
        items,
        page: res.pagination?.page ?? page,
        totalPages: res.pagination?.totalPages ?? 1,
        totalItems: res.pagination?.totalItems ?? items.length,
      };
    },
    [warehouseId],
  );

  const resolveById = useCallback(async (waveId: string): Promise<LookupOption | null> => {
    try {
      const w = await getPickWave(waveId);
      return { value: w.id, label: `${w.waveNumber} (${w.status})` };
    } catch {
      return null;
    }
  }, []);

  return (
    <SearchableLookup
      {...(id !== undefined ? { id } : {})}
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      fetchPage={fetchPage}
      resolveById={resolveById}
      emptyOptionLabel={emptyOptionLabel}
      searchPlaceholder={searchPlaceholder}
      required={required}
      disabled={disabled}
    />
  );
}

export function ShipmentLookup({
  id,
  ariaLabel = 'Shipment',
  value,
  onChange,
  emptyOptionLabel = 'Select shipment...',
  searchPlaceholder = 'Search shipment...',
  required = false,
  disabled = false,
  warehouseId,
}: ScopedEntityLookupProps) {
  const fetchPage = useCallback(
    async ({ page, pageSize }: { page: number; pageSize: number; search: string }): Promise<LookupPageResult> => {
      const res = await listShipments({
        page,
        pageSize,
        ...(warehouseId ? { warehouseId } : {}),
      });
      const items = (res.items ?? []).map((s) => ({
        value: s.id,
        label: `${s.shipmentNumber} (${s.status})`,
      }));
      return {
        items,
        page: res.pagination?.page ?? page,
        totalPages: res.pagination?.totalPages ?? 1,
        totalItems: res.pagination?.totalItems ?? items.length,
      };
    },
    [warehouseId],
  );

  const resolveById = useCallback(async (shipmentId: string): Promise<LookupOption | null> => {
    try {
      const s = await getShipment(shipmentId);
      return { value: s.id, label: `${s.shipmentNumber} (${s.status})` };
    } catch {
      return null;
    }
  }, []);

  return (
    <SearchableLookup
      {...(id !== undefined ? { id } : {})}
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      fetchPage={fetchPage}
      resolveById={resolveById}
      emptyOptionLabel={emptyOptionLabel}
      searchPlaceholder={searchPlaceholder}
      required={required}
      disabled={disabled}
    />
  );
}

export function DispatchLoadLookup({
  id,
  ariaLabel = 'Dispatch Load',
  value,
  onChange,
  emptyOptionLabel = 'Select dispatch load...',
  searchPlaceholder = 'Search load...',
  required = false,
  disabled = false,
  warehouseId,
}: ScopedEntityLookupProps) {
  const fetchPage = useCallback(
    async ({ page, pageSize }: { page: number; pageSize: number; search: string }): Promise<LookupPageResult> => {
      const res = await listDispatchLoads({
        page,
        pageSize,
        ...(warehouseId ? { warehouseId } : {}),
      });
      const items = (res.items ?? []).map((l) => ({
        value: l.id,
        label: `${l.loadNumber} (${l.status})`,
      }));
      return {
        items,
        page: res.pagination?.page ?? page,
        totalPages: res.pagination?.totalPages ?? 1,
        totalItems: res.pagination?.totalItems ?? items.length,
      };
    },
    [warehouseId],
  );

  const resolveById = useCallback(async (loadId: string): Promise<LookupOption | null> => {
    try {
      const l = await getDispatchLoad(loadId);
      return { value: l.id, label: `${l.loadNumber} (${l.status})` };
    } catch {
      return null;
    }
  }, []);

  return (
    <SearchableLookup
      {...(id !== undefined ? { id } : {})}
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      fetchPage={fetchPage}
      resolveById={resolveById}
      emptyOptionLabel={emptyOptionLabel}
      searchPlaceholder={searchPlaceholder}
      required={required}
      disabled={disabled}
    />
  );
}

export function GatePassLookup({
  id,
  ariaLabel = 'Gate Pass',
  value,
  onChange,
  emptyOptionLabel = 'Select gate pass...',
  searchPlaceholder = 'Search gate pass or vehicle...',
  required = false,
  disabled = false,
  warehouseId,
}: ScopedEntityLookupProps) {
  const fetchPage = useCallback(
    async ({ page, pageSize, search }: { page: number; pageSize: number; search: string }): Promise<LookupPageResult> => {
      const res = await listGatePasses({
        page,
        pageSize,
        ...(search ? { search } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      });
      const items = (res.items ?? []).map((g) => ({
        value: g.id,
        label: `${g.passNumber} · ${g.vehicleNumber ?? g.direction} (${g.status})`,
      }));
      return {
        items,
        page: res.pagination?.page ?? page,
        totalPages: res.pagination?.totalPages ?? 1,
        totalItems: res.pagination?.totalItems ?? items.length,
      };
    },
    [warehouseId],
  );

  const resolveById = useCallback(async (passId: string): Promise<LookupOption | null> => {
    try {
      const g = await getGatePass(passId);
      return { value: g.id, label: `${g.passNumber} · ${g.vehicleNumber ?? g.direction} (${g.status})` };
    } catch {
      return null;
    }
  }, []);

  return (
    <SearchableLookup
      {...(id !== undefined ? { id } : {})}
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      fetchPage={fetchPage}
      resolveById={resolveById}
      emptyOptionLabel={emptyOptionLabel}
      searchPlaceholder={searchPlaceholder}
      required={required}
      disabled={disabled}
    />
  );
}

export function ReceiptLookup({
  id,
  ariaLabel = 'Receipt / GRN',
  value,
  onChange,
  emptyOptionLabel = 'Select receipt / GRN...',
  searchPlaceholder = 'Search receipt...',
  required = false,
  disabled = false,
  warehouseId,
  clientId,
}: ScopedEntityLookupProps) {
  const fetchPage = useCallback(
    async ({ page, pageSize }: { page: number; pageSize: number; search: string }): Promise<LookupPageResult> => {
      const res = await listReceipts({
        page,
        pageSize,
        ...(warehouseId ? { warehouseId } : {}),
        ...(clientId ? { clientId } : {}),
      });
      const items = (res.items ?? []).map((r) => ({
        value: r.id,
        label: `${r.grnNumber ?? r.id.slice(0, 8)} (${r.status})`,
      }));
      return {
        items,
        page: res.pagination?.page ?? page,
        totalPages: res.pagination?.totalPages ?? 1,
        totalItems: res.pagination?.totalItems ?? items.length,
      };
    },
    [warehouseId, clientId],
  );

  const resolveById = useCallback(async (receiptId: string): Promise<LookupOption | null> => {
    try {
      const r = await getReceiptDetail(receiptId);
      return { value: r.id, label: `${r.grnNumber ?? r.id.slice(0, 8)} (${r.status})` };
    } catch {
      return null;
    }
  }, []);

  return (
    <SearchableLookup
      {...(id !== undefined ? { id } : {})}
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      fetchPage={fetchPage}
      resolveById={resolveById}
      emptyOptionLabel={emptyOptionLabel}
      searchPlaceholder={searchPlaceholder}
      required={required}
      disabled={disabled}
    />
  );
}
