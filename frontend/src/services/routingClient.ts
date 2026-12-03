import type {
  CalculateRouteInput,
  CreatePathwayEdgeInput,
  CreatePathwayNodeInput,
  LocationSpatialInfo,
  PathwayEdge,
  PathwayNode,
  RouteResult,
  UpdateLocationSpatialInput,
  UpdatePathwayEdgeInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export interface WarehouseSpatialLayout {
  nodes: PathwayNode[];
  edges: PathwayEdge[];
  locations: LocationSpatialInfo[];
  stats: {
    totalStorableLocations: number;
    mappedLocations: number;
    activeNodes: number;
    activeEdges: number;
    blockedEdges: number;
  };
}

export async function getWarehouseSpatialLayout(
  warehouseId: string,
): Promise<WarehouseSpatialLayout> {
  return apiFetch<WarehouseSpatialLayout>(
    `/api/v1/routing/warehouses/${warehouseId}/layout`,
  );
}

export async function createPathwayNode(input: CreatePathwayNodeInput): Promise<PathwayNode> {
  return apiFetch<PathwayNode>('/api/v1/routing/nodes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function createPathwayEdge(input: CreatePathwayEdgeInput): Promise<PathwayEdge> {
  return apiFetch<PathwayEdge>('/api/v1/routing/edges', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updatePathwayEdge(
  edgeId: string,
  input: UpdatePathwayEdgeInput,
): Promise<PathwayEdge> {
  return apiFetch<PathwayEdge>(`/api/v1/routing/edges/${edgeId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function updateLocationSpatial(
  locationId: string,
  input: UpdateLocationSpatialInput,
): Promise<LocationSpatialInfo> {
  return apiFetch<LocationSpatialInfo>(`/api/v1/routing/locations/${locationId}/spatial`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function calculatePickRoute(input: CalculateRouteInput): Promise<RouteResult> {
  return apiFetch<RouteResult>('/api/v1/routing/calculate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
