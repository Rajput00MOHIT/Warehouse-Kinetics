import type {
  PickWave,
  PickWaveOrderItem,
  PickWaveStatus,
  PickWaveType,
  WaveConsolidatedPickLine,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export interface PickWaveRow {
  id: string;
  wave_number: string;
  warehouse_id: string;
  warehouse_code?: string;
  wave_type: PickWaveType;
  status: PickWaveStatus;
  priority: 'normal' | 'high' | 'urgent';
  cutoff_at: string | Date | null;
  assigned_to: string | null;
  notes: string | null;
  released_at: string | Date | null;
  completed_at: string | Date | null;
  cancelled_at: string | Date | null;
  cancel_reason: string | null;
  version: number;
  created_at: string | Date;
  order_count?: string;
  route_mode?: 'spatial_optimized' | 'fallback_code_order';
  route_distance_m?: string | null;
  route_snapshot?: {
    orderedLocationIds?: string[];
    missingLocationCodes?: string[];
    unreachableLocationCodes?: string[];
  } | null;
}

export interface PickWaveOrderRow {
  id: string;
  wave_id: string;
  order_id: string;
  order_number: string;
  order_status: string;
  client_id: string;
  client_code?: string;
  tote_code: string | null;
  pick_task_id: string | null;
  pick_task_number: string | null;
  pick_task_status: string | null;
}

export interface WaveLineAggRow {
  pick_task_id: string;
  pick_task_line_id: string;
  order_id: string;
  order_number: string;
  tote_code: string | null;
  location_id: string;
  location_code: string;
  product_id: string;
  sku_code: string;
  product_name: string;
  batch_number: string | null;
  required_qty_base: string;
  picked_qty_base: string;
  line_version: number;
}

function toIso(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

export function mapPickWave(
  r: PickWaveRow,
  orders?: PickWaveOrderItem[],
  consolidatedLines?: WaveConsolidatedPickLine[],
): PickWave {
  return {
    id: r.id,
    waveNumber: r.wave_number,
    warehouseId: r.warehouse_id,
    ...(r.warehouse_code ? { warehouseCode: r.warehouse_code } : {}),
    waveType: r.wave_type,
    status: r.status,
    priority: r.priority,
    cutoffAt: toIso(r.cutoff_at),
    assignedTo: r.assigned_to,
    notes: r.notes,
    releasedAt: toIso(r.released_at),
    completedAt: toIso(r.completed_at),
    cancelledAt: toIso(r.cancelled_at),
    cancelReason: r.cancel_reason,
    version: r.version,
    createdAt: toIso(r.created_at)!,
    ...(r.order_count !== undefined ? { orderCount: Number(r.order_count) } : {}),
    ...(r.route_mode ? { routeMode: r.route_mode } : {}),
    ...(r.route_distance_m !== undefined
      ? { routeDistanceM: r.route_distance_m !== null ? Number(r.route_distance_m) : null }
      : {}),
    ...(r.route_snapshot?.missingLocationCodes
      ? { missingLocationCodes: r.route_snapshot.missingLocationCodes }
      : {}),
    ...(r.route_snapshot?.unreachableLocationCodes
      ? { unreachableLocationCodes: r.route_snapshot.unreachableLocationCodes }
      : {}),
    ...(orders ? { orders } : {}),
    ...(consolidatedLines ? { consolidatedLines } : {}),
  };
}

export class WaveRepository {
  public async findById(db: SqlQueryable, waveId: string): Promise<PickWaveRow | null> {
    const res = await db.query<PickWaveRow>(
      `SELECT pw.*, w.code AS warehouse_code,
              (SELECT COUNT(*)::text FROM pick_wave_orders pwo WHERE pwo.wave_id = pw.id) AS order_count
       FROM pick_waves pw
       JOIN warehouses w ON w.id = pw.warehouse_id
       WHERE pw.id = $1`,
      [waveId],
    );
    return res.rows[0] ?? null;
  }

  public async listWaves(
    db: SqlQueryable,
    warehouseIds: string[] | null,
    filters: {
      status?: string;
      waveType?: string;
      search?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<{ items: PickWave[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (warehouseIds) {
      params.push(warehouseIds);
      conditions.push(`pw.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`pw.status = $${params.length}`);
    }
    if (filters.waveType) {
      params.push(filters.waveType);
      conditions.push(`pw.wave_type = $${params.length}`);
    }
    if (filters.search) {
      params.push(`%${filters.search}%`);
      conditions.push(`(pw.wave_number ILIKE $${params.length} OR COALESCE(pw.notes, '') ILIKE $${params.length})`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM pick_waves pw ${where}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (filters.page - 1) * filters.pageSize;
    params.push(filters.pageSize, offset);
    const rowsRes = await db.query<PickWaveRow>(
      `SELECT pw.*, w.code AS warehouse_code,
              (SELECT COUNT(*)::text FROM pick_wave_orders pwo WHERE pwo.wave_id = pw.id) AS order_count
       FROM pick_waves pw
       JOIN warehouses w ON w.id = pw.warehouse_id
       ${where}
       ORDER BY pw.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      items: rowsRes.rows.map((r) => mapPickWave(r)),
      totalItems,
    };
  }

  public async listWaveOrders(db: SqlQueryable, waveId: string): Promise<PickWaveOrderItem[]> {
    const res = await db.query<PickWaveOrderRow>(
      `SELECT pwo.id, pwo.wave_id, pwo.order_id, oo.order_number, oo.status AS order_status,
              pwo.client_id, c.code AS client_code, pwo.tote_code,
              pwo.pick_task_id, pt.task_number AS pick_task_number, pt.status AS pick_task_status
       FROM pick_wave_orders pwo
       JOIN outbound_orders oo ON oo.id = pwo.order_id
       JOIN clients c ON c.id = pwo.client_id
       LEFT JOIN pick_tasks pt ON pt.id = pwo.pick_task_id
       WHERE pwo.wave_id = $1
       ORDER BY oo.order_number ASC`,
      [waveId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      waveId: r.wave_id,
      orderId: r.order_id,
      orderNumber: r.order_number,
      orderStatus: r.order_status,
      clientId: r.client_id,
      ...(r.client_code ? { clientCode: r.client_code } : {}),
      toteCode: r.tote_code,
      pickTaskId: r.pick_task_id,
      pickTaskNumber: r.pick_task_number,
      pickTaskStatus: r.pick_task_status,
    }));
  }

  public async listConsolidatedLines(
    db: SqlQueryable,
    waveId: string,
  ): Promise<WaveConsolidatedPickLine[]> {
    const res = await db.query<WaveLineAggRow>(
      `SELECT pt.id AS pick_task_id,
              ptl.id AS pick_task_line_id,
              pwo.order_id,
              oo.order_number,
              pwo.tote_code,
              ptl.location_id AS location_id,
              l.location_code,
              ptl.product_id,
              p.sku_code,
              p.name AS product_name,
              ptl.batch_number,
              ptl.target_base_qty::text AS required_qty_base,
              ptl.picked_base_qty::text AS picked_qty_base,
              ptl.version AS line_version
       FROM pick_wave_orders pwo
       JOIN pick_tasks pt ON pt.id = pwo.pick_task_id
       JOIN pick_task_lines ptl ON ptl.task_id = pt.id
       JOIN outbound_orders oo ON oo.id = pwo.order_id
       JOIN locations l ON l.id = ptl.location_id
       JOIN products p ON p.id = ptl.product_id
       WHERE pwo.wave_id = $1
         AND pwo.is_active = true
         AND pt.status NOT IN ('cancelled', 'short_closed')
         AND ptl.status NOT IN ('cancelled', 'short_closed')
       ORDER BY l.location_code ASC, p.sku_code ASC, oo.order_number ASC`,
      [waveId],
    );

    const groups = new Map<string, WaveConsolidatedPickLine>();
    for (const r of res.rows) {
      const key = `${r.location_id}:${r.product_id}:${r.batch_number ?? ''}`;
      const req = Number(r.required_qty_base);
      const picked = Number(r.picked_qty_base);
      const rem = Math.max(0, Math.round((req - picked) * 10000) / 10000);

      let grp = groups.get(key);
      if (!grp) {
        grp = {
          key,
          locationId: r.location_id,
          locationCode: r.location_code,
          productId: r.product_id,
          skuCode: r.sku_code,
          productName: r.product_name,
          batchNumber: r.batch_number,
          totalRequiredQty: 0,
          totalPickedQty: 0,
          remainingQty: 0,
          allocations: [],
        };
        groups.set(key, grp);
      }

      grp.totalRequiredQty = Math.round((grp.totalRequiredQty + req) * 10000) / 10000;
      grp.totalPickedQty = Math.round((grp.totalPickedQty + picked) * 10000) / 10000;
      grp.remainingQty = Math.round((grp.remainingQty + rem) * 10000) / 10000;
      grp.allocations.push({
        pickTaskId: r.pick_task_id,
        pickTaskLineId: r.pick_task_line_id,
        orderId: r.order_id,
        orderNumber: r.order_number,
        toteCode: r.tote_code,
        requiredQty: req,
        pickedQty: picked,
        remainingQty: rem,
        lineVersion: r.line_version,
      });
    }

    return Array.from(groups.values());
  }
}
