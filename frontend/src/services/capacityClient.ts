import type {
  CompatibilityCheckRequest,
  CompatibilityCheckResult,
  EnvironmentalViolation,
  EnvironmentalViolationStatus,
  LocationUtilization,
  RecordEnvironmentalReadingInput,
  UpdateLocationCapacityProfileInput,
  UpdateViolationStatusInput,
  WarehouseCapacityOverview,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function getWarehouseCapacityOverview(
  warehouseId: string,
): Promise<WarehouseCapacityOverview> {
  return apiFetch<WarehouseCapacityOverview>(
    `/api/v1/capacity/overview?warehouseId=${encodeURIComponent(warehouseId)}`,
  );
}

export async function listLocationUtilization(
  warehouseId: string,
  zoneId?: string,
): Promise<LocationUtilization[]> {
  const qs = new URLSearchParams({ warehouseId });
  if (zoneId) qs.set('zoneId', zoneId);
  return apiFetch<LocationUtilization[]>(`/api/v1/capacity/locations?${qs.toString()}`);
}

export async function updateLocationCapacityProfile(
  warehouseId: string,
  locationId: string,
  input: UpdateLocationCapacityProfileInput,
): Promise<LocationUtilization> {
  return apiFetch<LocationUtilization>(
    `/api/v1/capacity/locations/${locationId}?warehouseId=${encodeURIComponent(warehouseId)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
  );
}

export async function checkCompatibility(
  input: CompatibilityCheckRequest,
): Promise<CompatibilityCheckResult> {
  return apiFetch<CompatibilityCheckResult>('/api/v1/capacity/compatibility-check', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function recordEnvironmentalReading(
  input: RecordEnvironmentalReadingInput,
): Promise<{ readingId: string; violationsCreated: EnvironmentalViolation[] }> {
  return apiFetch('/api/v1/capacity/environmental-readings', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listEnvironmentalViolations(
  warehouseId: string,
  status?: EnvironmentalViolationStatus,
): Promise<EnvironmentalViolation[]> {
  const qs = new URLSearchParams({ warehouseId });
  if (status) qs.set('status', status);
  return apiFetch<EnvironmentalViolation[]>(
    `/api/v1/capacity/environmental-violations?${qs.toString()}`,
  );
}

export async function updateViolationStatus(
  violationId: string,
  input: UpdateViolationStatusInput,
): Promise<EnvironmentalViolation> {
  return apiFetch<EnvironmentalViolation>(
    `/api/v1/capacity/environmental-violations/${violationId}`,
    { method: 'PATCH', body: JSON.stringify(input) },
  );
}
