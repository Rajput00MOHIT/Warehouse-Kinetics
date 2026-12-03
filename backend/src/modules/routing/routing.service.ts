import { randomUUID } from 'node:crypto';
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
import type { DbPool } from '../../db/connection.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { computeShortestPath, solveMultiStopRoute } from './routing.engine.js';
import {
  mapLocationSpatial,
  mapPathwayEdge,
  mapPathwayNode,
  RoutingRepository,
  type LocationSpatialRow,
  type PathwayEdgeRow,
  type PathwayNodeRow,
} from './routing.repository.js';

export class RoutingService {
  private readonly repo = new RoutingRepository();

  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    return this.pool;
  }

  public async getLayout(principal: RequestPrincipal, warehouseId: string) {
    const pool = this.requirePool();
    assertWarehouseScope(principal, warehouseId);
    const nodes = await this.repo.listNodes(pool, warehouseId);
    const edges = await this.repo.listEdges(pool, warehouseId);
    const locations = await this.repo.listLocationSpatial(pool, warehouseId);
    const mappedCount = locations.filter((l) => l.spatialNodeId !== null).length;
    return {
      nodes,
      edges,
      locations,
      stats: {
        totalStorableLocations: locations.length,
        mappedLocations: mappedCount,
        activeNodes: nodes.filter((n) => n.isActive).length,
        activeEdges: edges.filter((e) => !e.isBlocked).length,
        blockedEdges: edges.filter((e) => e.isBlocked).length,
      },
    };
  }

  public async createNode(
    principal: RequestPrincipal,
    input: CreatePathwayNodeInput,
    actor: AuditActorContext,
  ): Promise<PathwayNode> {
    const pool = this.requirePool();
    assertWarehouseScope(principal, input.warehouseId);

    const id = randomUUID();
    if (input.isStartPoint) {
      await pool.query(
        `UPDATE warehouse_pathway_nodes SET is_start_point = false WHERE warehouse_id = $1`,
        [input.warehouseId],
      );
    }

    const res = await pool.query<PathwayNodeRow>(
      `INSERT INTO warehouse_pathway_nodes (
         id, warehouse_id, node_code, node_type, zone_id, aisle_code, coord_x, coord_y, is_start_point
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        id,
        input.warehouseId,
        input.nodeCode,
        input.nodeType,
        input.zoneId ?? null,
        input.aisleCode ?? null,
        input.coordX,
        input.coordY,
        input.isStartPoint,
      ],
    );

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'pathway_node', $2, $3, 'pathway_node_created', $4, $5, 'routing', $6, $7::jsonb)`,
      [
        randomUUID(),
        id,
        input.warehouseId,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify({ nodeCode: input.nodeCode, coordX: input.coordX, coordY: input.coordY }),
      ],
    );

    return mapPathwayNode(res.rows[0]!);
  }

  public async createEdge(
    principal: RequestPrincipal,
    input: CreatePathwayEdgeInput,
    actor: AuditActorContext,
  ): Promise<PathwayEdge> {
    const pool = this.requirePool();
    assertWarehouseScope(principal, input.warehouseId);

    const nodesRes = await pool.query<PathwayNodeRow>(
      `SELECT * FROM warehouse_pathway_nodes
       WHERE warehouse_id = $1 AND id = ANY($2::uuid[])`,
      [input.warehouseId, [input.fromNodeId, input.toNodeId]],
    );
    if (nodesRes.rows.length !== 2) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Both pathway nodes must exist within the same warehouse.',
      });
    }

    const fromNode = nodesRes.rows.find((n) => n.id === input.fromNodeId)!;
    const toNode = nodesRes.rows.find((n) => n.id === input.toNodeId)!;
    const euclidean = Math.hypot(
      Number(toNode.coord_x) - Number(fromNode.coord_x),
      Number(toNode.coord_y) - Number(fromNode.coord_y),
    );
    const distanceM = input.distanceM ?? Math.max(0.1, Math.round(euclidean * 1000) / 1000);

    const id = randomUUID();
    await pool.query(
      `INSERT INTO warehouse_pathway_edges (
         id, warehouse_id, from_node_id, to_node_id, distance_m, is_bidirectional, penalty_factor
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        id,
        input.warehouseId,
        input.fromNodeId,
        input.toNodeId,
        distanceM,
        input.isBidirectional,
        input.penaltyFactor,
      ],
    );

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'pathway_edge', $2, $3, 'pathway_edge_created', $4, $5, 'routing', $6, $7::jsonb)`,
      [
        randomUUID(),
        id,
        input.warehouseId,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify({ from: fromNode.node_code, to: toNode.node_code, distanceM }),
      ],
    );

    const fullRes = await pool.query<PathwayEdgeRow>(
      `SELECT e.*, fn.node_code AS from_node_code, tn.node_code AS to_node_code
       FROM warehouse_pathway_edges e
       JOIN warehouse_pathway_nodes fn ON fn.id = e.from_node_id
       JOIN warehouse_pathway_nodes tn ON tn.id = e.to_node_id
       WHERE e.id = $1`,
      [id],
    );
    return mapPathwayEdge(fullRes.rows[0]!);
  }

  public async updateEdge(
    principal: RequestPrincipal,
    edgeId: string,
    input: UpdatePathwayEdgeInput,
    actor: AuditActorContext,
  ): Promise<PathwayEdge> {
    const pool = this.requirePool();
    const existing = await pool.query<PathwayEdgeRow>(
      `SELECT * FROM warehouse_pathway_edges WHERE id = $1`,
      [edgeId],
    );
    const row = existing.rows[0];
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pathway edge not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);

    await pool.query(
      `UPDATE warehouse_pathway_edges
       SET is_blocked = $2,
           block_reason = $3,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [edgeId, input.isBlocked, input.blockReason ?? null],
    );

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'pathway_edge', $2, $3, 'pathway_edge_updated', $4, $5, 'routing', $6, $7::jsonb)`,
      [
        randomUUID(),
        edgeId,
        row.warehouse_id,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify({ isBlocked: input.isBlocked, blockReason: input.blockReason ?? null }),
      ],
    );

    const fullRes = await pool.query<PathwayEdgeRow>(
      `SELECT e.*, fn.node_code AS from_node_code, tn.node_code AS to_node_code
       FROM warehouse_pathway_edges e
       JOIN warehouse_pathway_nodes fn ON fn.id = e.from_node_id
       JOIN warehouse_pathway_nodes tn ON tn.id = e.to_node_id
       WHERE e.id = $1`,
      [edgeId],
    );
    return mapPathwayEdge(fullRes.rows[0]!);
  }

  public async updateLocationSpatial(
    principal: RequestPrincipal,
    locationId: string,
    input: UpdateLocationSpatialInput,
    actor: AuditActorContext,
  ): Promise<LocationSpatialInfo> {
    const pool = this.requirePool();
    const locRes = await pool.query<{ id: string; warehouse_id: string }>(
      `SELECT id, warehouse_id FROM locations WHERE id = $1`,
      [locationId],
    );
    const loc = locRes.rows[0];
    if (!loc) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Location not found.' });
    }
    assertWarehouseScope(principal, loc.warehouse_id);

    if (input.spatialNodeId) {
      const nodeCheck = await pool.query<{ id: string }>(
        `SELECT id FROM warehouse_pathway_nodes WHERE id = $1 AND warehouse_id = $2`,
        [input.spatialNodeId, loc.warehouse_id],
      );
      if (nodeCheck.rows.length === 0) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Spatial node must belong to the same warehouse as the location.',
        });
      }
    }

    await pool.query(
      `UPDATE locations
       SET aisle_code = COALESCE($2, aisle_code),
           coord_x = COALESCE($3, coord_x),
           coord_y = COALESCE($4, coord_y),
           coord_z = COALESCE($5, coord_z),
           facing_direction = COALESCE($6, facing_direction),
           spatial_node_id = COALESCE($7, spatial_node_id),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [
        locationId,
        input.aisleCode ?? null,
        input.coordX ?? null,
        input.coordY ?? null,
        input.coordZ ?? null,
        input.facingDirection ?? null,
        input.spatialNodeId ?? null,
      ],
    );

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'location_spatial', $2, $3, 'location_spatial_updated', $4, $5, 'routing', $6, $7::jsonb)`,
      [
        randomUUID(),
        locationId,
        loc.warehouse_id,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify(input),
      ],
    );

    const updatedRes = await pool.query<LocationSpatialRow>(
      `SELECT l.id, l.warehouse_id, l.location_code, l.location_type, l.zone_id,
              l.aisle_code, l.coord_x::text, l.coord_y::text, l.coord_z::text,
              l.coord_unit, l.facing_direction, l.spatial_node_id,
              pn.node_code AS spatial_node_code,
              l.is_picking_eligible, l.status
       FROM locations l
       LEFT JOIN warehouse_pathway_nodes pn ON pn.id = l.spatial_node_id
       WHERE l.id = $1`,
      [locationId],
    );
    return mapLocationSpatial(updatedRes.rows[0]!);
  }

  public async calculateRoute(
    principal: RequestPrincipal,
    input: CalculateRouteInput,
  ): Promise<RouteResult> {
    const pool = this.requirePool();
    assertWarehouseScope(principal, input.warehouseId);
    return this.computeRouteForWarehouseLocations(
      input.warehouseId,
      input.locationIds,
      input.startNodeId,
    );
  }

  /**
   * Internal helper used by WaveService, SlottingService, and API calculateRoute.
   */
  public async computeRouteForWarehouseLocations(
    warehouseId: string,
    locationIds: string[],
    startNodeId?: string,
  ): Promise<RouteResult> {
    const pool = this.requirePool();
    const nodes = await this.repo.listNodes(pool, warehouseId);
    const edges = await this.repo.listEdges(pool, warehouseId);
    const locRes = await pool.query<{
      id: string;
      location_code: string;
      spatial_node_id: string | null;
    }>(
      `SELECT id, location_code, spatial_node_id
       FROM locations
       WHERE warehouse_id = $1 AND id = ANY($2::uuid[])`,
      [warehouseId, locationIds],
    );

    return solveMultiStopRoute({
      nodes,
      edges,
      startNodeId: startNodeId ?? null,
      stops: locRes.rows.map((l) => ({
        locationId: l.id,
        locationCode: l.location_code,
        spatialNodeId: l.spatial_node_id,
      })),
    });
  }

  /**
   * Computes round-trip travel distance from warehouse start node to a single location,
   * returning null if spatial mapping or graph connectivity is incomplete.
   */
  public async computeLocationRoundTripDistance(
    warehouseId: string,
    locationId: string,
  ): Promise<number | null> {
    const res = await this.computeRouteForWarehouseLocations(warehouseId, [locationId]);
    if (res.routeMode !== 'spatial_optimized' || res.totalDistanceM === null) {
      return null;
    }
    return Math.round(res.totalDistanceM * 2 * 1000) / 1000;
  }
}

export { computeShortestPath };
