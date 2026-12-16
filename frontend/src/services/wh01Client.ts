import type {
  AuditLog,
  BulkLocationCreateInput,
  BulkLocationPreviewInput,
  BulkLocationPreviewResult,
  CreateLocationInput,
  CreateWarehouseInput,
  CreateZoneInput,
  Location,
  LocationListQuery,
  LocationStatusChangeInput,
  MultiTierLocationCreateInput,
  MultiTierLocationPreviewInput,
  MultiTierLocationPreviewResult,
  PaginationMeta,
  UpdateLocationInput,
  UpdateWarehouseInput,
  UpdateZoneInput,
  Warehouse,
  WarehouseListQuery,
  WarehouseReadinessReport,
  WarehouseStatusChangeInput,
  Zone,
  ZoneStatusChangeInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

function toQueryString(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export async function listWarehouses(
  query: Partial<WarehouseListQuery> = {},
): Promise<{ items: Warehouse[]; pagination: PaginationMeta }> {
  const qs = toQueryString({
    page: query.page ?? 1,
    pageSize: query.pageSize ?? 25,
    search: query.search,
    status: query.status,
    warehouseType: query.warehouseType,
    clientId: query.clientId,
  });
  return apiFetch(`/api/v1/warehouses${qs}`);
}

export async function getWarehouse(warehouseId: string): Promise<Warehouse> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}`);
}

export async function createWarehouse(input: CreateWarehouseInput): Promise<Warehouse> {
  return apiFetch('/api/v1/warehouses', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateWarehouse(
  warehouseId: string,
  input: UpdateWarehouseInput,
): Promise<Warehouse> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function changeWarehouseStatus(
  warehouseId: string,
  input: WarehouseStatusChangeInput,
): Promise<Warehouse> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/status`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listZones(
  warehouseId: string,
): Promise<{ items: Zone[]; pagination: PaginationMeta }> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/zones`);
}

export async function createZone(warehouseId: string, input: CreateZoneInput): Promise<Zone> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/zones`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateZone(
  warehouseId: string,
  zoneId: string,
  input: UpdateZoneInput,
): Promise<Zone> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/zones/${zoneId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function changeZoneStatus(
  warehouseId: string,
  zoneId: string,
  input: ZoneStatusChangeInput,
): Promise<Zone> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/zones/${zoneId}/status`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listLocations(
  warehouseId: string,
  query: Partial<LocationListQuery> = {},
): Promise<{ items: Location[]; pagination: PaginationMeta }> {
  const qs = toQueryString({
    page: query.page ?? 1,
    pageSize: query.pageSize ?? 25,
    zoneId: query.zoneId,
    parentLocationId: query.parentLocationId,
    locationType: query.locationType,
    levelType: query.levelType,
    status: query.status,
    search: query.search,
  });
  return apiFetch(`/api/v1/warehouses/${warehouseId}/locations${qs}`);
}

export async function createLocation(
  warehouseId: string,
  input: CreateLocationInput,
): Promise<Location> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/locations`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateLocation(
  warehouseId: string,
  locationId: string,
  input: UpdateLocationInput,
): Promise<Location> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/locations/${locationId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function changeLocationStatus(
  warehouseId: string,
  locationId: string,
  input: LocationStatusChangeInput,
): Promise<Location> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/locations/${locationId}/status`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function previewBulkLocations(
  warehouseId: string,
  input: BulkLocationPreviewInput,
): Promise<BulkLocationPreviewResult> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/locations/bulk-preview`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function bulkCreateLocations(
  warehouseId: string,
  input: BulkLocationCreateInput,
): Promise<{ createdCount: number; skippedCount: number; locations: Location[] }> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/locations/bulk`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listAuditLogs(
  warehouseId: string,
  page = 1,
  pageSize = 25,
): Promise<{ items: AuditLog[]; pagination: PaginationMeta }> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/audit-logs?page=${page}&pageSize=${pageSize}`);
}

export async function getWarehouseReadiness(warehouseId: string): Promise<WarehouseReadinessReport> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/readiness`);
}

export async function previewMultiTierLocations(
  warehouseId: string,
  input: MultiTierLocationPreviewInput,
): Promise<MultiTierLocationPreviewResult> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/locations/multi-tier-preview`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function createMultiTierLocations(
  warehouseId: string,
  input: MultiTierLocationCreateInput,
): Promise<{ createdCount: number; skippedCount: number; locations: Location[] }> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/locations/multi-tier`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getLocationLabel(
  warehouseId: string,
  locationId: string,
): Promise<{ svgMarkup: string; location: Location; warehouseCode: string }> {
  return apiFetch(`/api/v1/warehouses/${warehouseId}/locations/${locationId}/label`);
}
