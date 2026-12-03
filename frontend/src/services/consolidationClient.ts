import type {
  AssignPutWallRequest,
  CartonizationPlan,
  CartonType,
  CreateCartonTypeRequest,
  CreatePutWallRequest,
  DecideCartonizationPlanRequest,
  PutWall,
  PutWallCompartment,
  RecommendCartonizationRequest,
  ScanPutWallRequest,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listPutWalls(warehouseId: string): Promise<PutWall[]> {
  return apiFetch<PutWall[]>(
    `/api/v1/consolidation/put-walls?warehouseId=${encodeURIComponent(warehouseId)}`,
  );
}

export async function createPutWall(input: CreatePutWallRequest): Promise<PutWall> {
  return apiFetch<PutWall>('/api/v1/consolidation/put-walls', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function assignToPutWall(
  wallId: string,
  input: AssignPutWallRequest,
): Promise<PutWall> {
  return apiFetch<PutWall>(`/api/v1/consolidation/put-walls/${wallId}/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function scanIntoCompartment(
  compartmentId: string,
  input: ScanPutWallRequest,
): Promise<PutWallCompartment> {
  return apiFetch<PutWallCompartment>(
    `/api/v1/consolidation/compartments/${compartmentId}/scan`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function releaseCompartmentToPack(
  compartmentId: string,
): Promise<{ compartment: PutWallCompartment; packTaskId: string }> {
  return apiFetch<{ compartment: PutWallCompartment; packTaskId: string }>(
    `/api/v1/consolidation/compartments/${compartmentId}/release-to-pack`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  );
}

export async function listCartonTypes(warehouseId: string): Promise<CartonType[]> {
  return apiFetch<CartonType[]>(
    `/api/v1/cartonization/carton-types?warehouseId=${encodeURIComponent(warehouseId)}`,
  );
}

export async function createCartonType(
  input: CreateCartonTypeRequest,
): Promise<CartonType> {
  return apiFetch<CartonType>('/api/v1/cartonization/carton-types', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function recommendCartonization(
  input: RecommendCartonizationRequest,
): Promise<CartonizationPlan> {
  return apiFetch<CartonizationPlan>('/api/v1/cartonization/recommend', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function decideCartonizationPlan(
  planId: string,
  input: DecideCartonizationPlanRequest,
): Promise<CartonizationPlan> {
  return apiFetch<CartonizationPlan>(`/api/v1/cartonization/plans/${planId}/decide`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
