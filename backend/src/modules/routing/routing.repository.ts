import type {
  FacingDirection,
  LocationSpatialInfo,
  PathwayEdge,
  PathwayNode,
  PathwayNodeType,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export interface PathwayNodeRow {
  id: string;
  warehouse_id: string;
  node_code: string;
  node_type: PathwayNodeType;
  zone_id: string | null;
  aisle_code: string | null;
  coord_x: string;
  coord_y: string;
  is_start_point: boolean;
  is_active: boolean;
  created_at: string | Date;
}

export interface PathwayEdgeRow {
  id: string;
  warehouse_id: string;
  from_node_id: string;
  from_node_code?: string;
  to_node_id: string;
  to_node_code?: string;
  distance_m: string;
  is_bidirectional: boolean;
  is_blocked: boolean;
  block_reason: string | null;
  penalty_factor: string;
  created_at: string | Date;
}

export interface LocationSpatialRow {
  id: string;
  warehouse_id: string;
  location_code: string;
  location_type: string;
  zone_id: string;
  aisle_code: string | null;
  coord_x: string | null;
  coord_y: string | null;
  coord_z: string | null;
  coord_unit: string;
  facing_direction: FacingDirection | null;
  spatial_node_id: string | null;
  spatial_node_code?: string | null;
  is_picking_eligible: boolean;
  status: string;
}

function toIso(v: string | Date): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

export function mapPathwayNode(r: PathwayNodeRow): PathwayNode {
  return {
    id: r.id,
    warehouseId: r.warehouse_id,
    nodeCode: r.node_code,
    nodeType: r.node_type,
    zoneId: r.zone_id,
    aisleCode: r.aisle_code,
    coordX: Number(r.coord_x),
    coordY: Number(r.coord_y),
    isStartPoint: r.is_start_point,
    isActive: r.is_active,
    createdAt: toIso(r.created_at),
  };
}

export function mapPathwayEdge(r: PathwayEdgeRow): PathwayEdge {
  return {
    id: r.id,
    warehouseId: r.warehouse_id,
    fromNodeId: r.from_node_id,
    ...(r.from_node_code ? { fromNodeCode: r.from_node_code } : {}),
    toNodeId: r.to_node_id,
    ...(r.to_node_code ? { toNodeCode: r.to_node_code } : {}),
    distanceM: Number(r.distance_m),
    isBidirectional: r.is_bidirectional,
    isBlocked: r.is_blocked,
    blockReason: r.block_reason,
    penaltyFactor: Number(r.penalty_factor),
    createdAt: toIso(r.created_at),
  };
}

export function mapLocationSpatial(r: LocationSpatialRow): LocationSpatialInfo {
  return {
    id: r.id,
    warehouseId: r.warehouse_id,
    locationCode: r.location_code,
    locationType: r.location_type,
    zoneId: r.zone_id,
    aisleCode: r.aisle_code,
    coordX: r.coord_x !== null ? Number(r.coord_x) : null,
    coordY: r.coord_y !== null ? Number(r.coord_y) : null,
    coordZ: r.coord_z !== null ? Number(r.coord_z) : null,
    coordUnit: r.coord_unit,
    facingDirection: r.facing_direction,
    spatialNodeId: r.spatial_node_id,
    spatialNodeCode: r.spatial_node_code ?? null,
    isPickingEligible: r.is_picking_eligible,
    status: r.status,
  };
}

export class RoutingRepository {
  public async listNodes(db: SqlQueryable, warehouseId: string): Promise<PathwayNode[]> {
    const res = await db.query<PathwayNodeRow>(
      `SELECT * FROM warehouse_pathway_nodes
       WHERE warehouse_id = $1
       ORDER BY node_code ASC`,
      [warehouseId],
    );
    return res.rows.map(mapPathwayNode);
  }

  public async listEdges(db: SqlQueryable, warehouseId: string): Promise<PathwayEdge[]> {
    const res = await db.query<PathwayEdgeRow>(
      `SELECT e.*, fn.node_code AS from_node_code, tn.node_code AS to_node_code
       FROM warehouse_pathway_edges e
       JOIN warehouse_pathway_nodes fn ON fn.id = e.from_node_id
       JOIN warehouse_pathway_nodes tn ON tn.id = e.to_node_id
       WHERE e.warehouse_id = $1
       ORDER BY fn.node_code ASC, tn.node_code ASC`,
      [warehouseId],
    );
    return res.rows.map(mapPathwayEdge);
  }

  public async listLocationSpatial(
    db: SqlQueryable,
    warehouseId: string,
  ): Promise<LocationSpatialInfo[]> {
    const res = await db.query<LocationSpatialRow>(
      `SELECT l.id, l.warehouse_id, l.location_code, l.location_type, l.zone_id,
              l.aisle_code, l.coord_x::text, l.coord_y::text, l.coord_z::text,
              l.coord_unit, l.facing_direction, l.spatial_node_id,
              pn.node_code AS spatial_node_code,
              l.is_picking_eligible, l.status
       FROM locations l
       LEFT JOIN warehouse_pathway_nodes pn ON pn.id = l.spatial_node_id
       WHERE l.warehouse_id = $1 AND l.is_leaf_storable = true
       ORDER BY l.location_code ASC`,
      [warehouseId],
    );
    return res.rows.map(mapLocationSpatial);
  }
}
