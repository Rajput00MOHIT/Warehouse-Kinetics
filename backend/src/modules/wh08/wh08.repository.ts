import type {
  OutboundOrderPriority,
  OutboundOrderStatus,
  ReservationEventType,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export type DbClient = SqlQueryable;

export interface Wh08ContextRow {
  warehouse_id: string;
  warehouse_code: string;
  warehouse_status: string;
  client_id: string;
  client_code: string;
  client_status: string;
  allocation_active: boolean | null;
}

export interface Wh08ProductUomRow {
  product_id: string;
  client_id: string;
  sku_code: string;
  name: string;
  base_uom: 'unit' | 'kg' | 'litre';
  status: string;
  picking_rule: 'FIFO' | 'FEFO' | 'LIFO';
  track_batch: boolean;
  track_serial: boolean;
  track_expiry: boolean;
  min_remaining_shelf_life_days: number | null;
  uom_code: 'unit' | 'kg' | 'litre' | 'inner_pack' | 'carton' | 'pallet';
  base_quantity_multiplier: string;
}

export interface OutboundOrderRow {
  id: string;
  order_number: string;
  order_reference: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_code?: string;
  status: OutboundOrderStatus;
  priority: OutboundOrderPriority;
  allow_partial_allocation: boolean;
  shipping_notes: string | null;
  cancel_reason: string | null;
  cancelled_by: string | null;
  cancelled_at: Date | string | null;
  released_by: string | null;
  released_at: Date | string | null;
  idempotency_key: string | null;
  request_fingerprint: string | null;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface OutboundOrderLineRow {
  id: string;
  order_id: string;
  line_number: number;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  sku_code?: string;
  product_name?: string;
  base_uom?: 'unit' | 'kg' | 'litre';
  ordered_uom_code: 'unit' | 'kg' | 'litre' | 'inner_pack' | 'carton' | 'pallet';
  uom_multiplier_snapshot: string;
  ordered_qty: string;
  ordered_base_qty: string;
  allocated_base_qty: string;
  requested_batch_number: string | null;
  requested_serial_number: string | null;
  line_status: 'open' | 'allocated' | 'partially_allocated' | 'backordered' | 'released' | 'cancelled';
  shelf_life_override_requested_by: string | null;
  shelf_life_override_requested_at: Date | string | null;
  shelf_life_override_approved_by: string | null;
  shelf_life_override_approved_at: Date | string | null;
  shelf_life_override_reason: string | null;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface OrderAllocationRow {
  id: string;
  order_id: string;
  order_line_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  location_id: string;
  location_code?: string;
  balance_id: string;
  stock_state: 'available' | 'quarantined' | 'blocked' | 'damaged';
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  allocated_base_qty: string;
  picked_base_qty: string;
  status: 'reserved' | 'unreserved' | 'released_to_picking' | 'partially_picked' | 'picked' | 'short_closed';
  allocated_by: string;
  allocated_at: Date | string;
  released_by: string | null;
  released_at: Date | string | null;
}

export interface ReservationEventRow {
  id: string;
  event_number: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  location_id: string;
  balance_id: string;
  order_id: string;
  order_line_id: string;
  allocation_id: string;
  event_type: ReservationEventType;
  qty_delta_base: string;
  reserved_after_base: string;
  reason_notes: string | null;
  idempotency_key: string | null;
  actor_id: string;
  actor_role: string;
  created_at: Date | string;
}

export interface CandidateBalanceRow {
  id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  location_id: string;
  location_code: string;
  stock_state: 'available' | 'quarantined' | 'blocked' | 'damaged';
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  on_hand_qty_base: string;
  reserved_qty_base: string;
  first_received_at: Date | string | null;
  created_at: Date | string;
}

export class Wh08Repository {
  async findContext(db: DbClient, warehouseId: string, clientId: string): Promise<Wh08ContextRow | null> {
    const res = await db.query<Wh08ContextRow>(
      `
      SELECT
        w.id AS warehouse_id,
        w.code AS warehouse_code,
        w.status AS warehouse_status,
        c.id AS client_id,
        c.code AS client_code,
        c.status AS client_status,
        cwa.is_active AS allocation_active
      FROM warehouses w
      JOIN clients c ON c.id = $2
      LEFT JOIN client_warehouse_allocations cwa
        ON cwa.warehouse_id = w.id AND cwa.client_id = c.id
      WHERE w.id = $1
      LIMIT 1
      `,
      [warehouseId, clientId],
    );
    return res.rows[0] ?? null;
  }

  async findProductWithUom(
    db: DbClient,
    clientId: string,
    productId: string,
    orderedUomCode?: string,
  ): Promise<Wh08ProductUomRow | null> {
    const res = await db.query<Wh08ProductUomRow>(
      `
      SELECT
        p.id AS product_id,
        p.client_id,
        p.sku_code,
        p.name,
        p.base_uom,
        p.status,
        p.picking_rule,
        p.track_batch,
        p.track_serial,
        p.track_expiry,
        p.min_remaining_shelf_life_days,
        pu.uom_code,
        pu.base_quantity_multiplier
      FROM products p
      JOIN product_uoms pu
        ON pu.product_id = p.id
        AND pu.uom_code = COALESCE($3::varchar, p.base_uom)
      WHERE p.id = $1 AND p.client_id = $2
      LIMIT 1
      `,
      [productId, clientId, orderedUomCode ?? null],
    );
    return res.rows[0] ?? null;
  }

  async nextOrderNumber(db: DbClient, warehouseId: string): Promise<string> {
    await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`wh08-ord-${warehouseId}`]);
    const res = await db.query<{ next_seq: number }>(
      `
      SELECT COALESCE(MAX(SUBSTRING(order_number FROM 'ORD-([0-9]+)$')::int), 0) + 1 AS next_seq
      FROM outbound_orders
      WHERE warehouse_id = $1
      `,
      [warehouseId],
    );
    const seq = res.rows[0]?.next_seq ?? 1;
    return `ORD-${String(seq).padStart(6, '0')}`;
  }

  async nextEventNumber(db: DbClient, warehouseId: string): Promise<string> {
    await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`wh08-evt-${warehouseId}`]);
    const res = await db.query<{ next_seq: number }>(
      `
      SELECT COALESCE(MAX(SUBSTRING(event_number FROM 'RES-([0-9]+)$')::int), 0) + 1 AS next_seq
      FROM reservation_events
      WHERE warehouse_id = $1
      `,
      [warehouseId],
    );
    const seq = res.rows[0]?.next_seq ?? 1;
    return `RES-${String(seq).padStart(8, '0')}`;
  }

  async findOrderByIdempotencyKey(
    db: DbClient,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<OutboundOrderRow | null> {
    const res = await db.query<OutboundOrderRow>(
      `
      SELECT o.*, w.code AS warehouse_code, c.code AS client_code
      FROM outbound_orders o
      JOIN warehouses w ON w.id = o.warehouse_id
      JOIN clients c ON c.id = o.client_id
      WHERE o.warehouse_id = $1 AND o.idempotency_key = $2
      LIMIT 1
      `,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }

  async findOrderById(db: DbClient, orderId: string, forUpdate = false): Promise<OutboundOrderRow | null> {
    if (forUpdate) {
      const lockRes = await db.query<OutboundOrderRow>(
        `SELECT * FROM outbound_orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      if (!lockRes.rows[0]) return null;
    }
    const res = await db.query<OutboundOrderRow>(
      `
      SELECT o.*, w.code AS warehouse_code, c.code AS client_code
      FROM outbound_orders o
      JOIN warehouses w ON w.id = o.warehouse_id
      JOIN clients c ON c.id = o.client_id
      WHERE o.id = $1
      LIMIT 1
      `,
      [orderId],
    );
    return res.rows[0] ?? null;
  }

  async listOrders(
    db: DbClient,
    filters: {
      warehouseIds?: string[];
      clientId?: string;
      status?: string;
      priority?: string;
      search?: string;
    },
    limit: number,
    offset: number,
  ): Promise<{ rows: OutboundOrderRow[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.warehouseIds) {
      params.push(filters.warehouseIds);
      conditions.push(`o.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.clientId) {
      params.push(filters.clientId);
      conditions.push(`o.client_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`o.status = $${params.length}`);
    }
    if (filters.priority) {
      params.push(filters.priority);
      conditions.push(`o.priority = $${params.length}`);
    }
    if (filters.search) {
      params.push(`%${filters.search}%`);
      conditions.push(`(o.order_number ILIKE $${params.length} OR o.order_reference ILIKE $${params.length})`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM outbound_orders o ${where}`,
      params,
    );

    const listParams = [...params, limit, offset];
    const rowsRes = await db.query<OutboundOrderRow>(
      `
      SELECT o.*, w.code AS warehouse_code, c.code AS client_code
      FROM outbound_orders o
      JOIN warehouses w ON w.id = o.warehouse_id
      JOIN clients c ON c.id = o.client_id
      ${where}
      ORDER BY o.created_at DESC, o.order_number DESC
      LIMIT $${listParams.length - 1} OFFSET $${listParams.length}
      `,
      listParams,
    );
    return { rows: rowsRes.rows, total: countRes.rows[0]?.total ?? 0 };
  }

  async listOrderLines(db: DbClient, orderId: string, forUpdate = false): Promise<OutboundOrderLineRow[]> {
    if (forUpdate) {
      await db.query(`SELECT id FROM outbound_order_lines WHERE order_id = $1 ORDER BY line_number ASC FOR UPDATE`, [
        orderId,
      ]);
    }
    const res = await db.query<OutboundOrderLineRow>(
      `
      SELECT l.*, p.sku_code, p.name AS product_name, p.base_uom
      FROM outbound_order_lines l
      JOIN products p ON p.id = l.product_id
      WHERE l.order_id = $1
      ORDER BY l.line_number ASC
      `,
      [orderId],
    );
    return res.rows;
  }

  async findOrderLineById(
    db: DbClient,
    orderId: string,
    lineId: string,
    forUpdate = false,
  ): Promise<OutboundOrderLineRow | null> {
    if (forUpdate) {
      const lockRes = await db.query<OutboundOrderLineRow>(
        `SELECT * FROM outbound_order_lines WHERE id = $1 AND order_id = $2 FOR UPDATE`,
        [lineId, orderId],
      );
      if (!lockRes.rows[0]) return null;
    }
    const res = await db.query<OutboundOrderLineRow>(
      `
      SELECT l.*, p.sku_code, p.name AS product_name, p.base_uom
      FROM outbound_order_lines l
      JOIN products p ON p.id = l.product_id
      WHERE l.id = $1 AND l.order_id = $2
      LIMIT 1
      `,
      [lineId, orderId],
    );
    return res.rows[0] ?? null;
  }

  async listOrderAllocations(db: DbClient, orderId: string, forUpdate = false): Promise<OrderAllocationRow[]> {
    if (forUpdate) {
      await db.query(`SELECT id FROM order_allocations WHERE order_id = $1 ORDER BY id ASC FOR UPDATE`, [orderId]);
    }
    const res = await db.query<OrderAllocationRow>(
      `
      SELECT a.*, loc.location_code
      FROM order_allocations a
      JOIN locations loc ON loc.id = a.location_id
      WHERE a.order_id = $1
      ORDER BY a.allocated_at ASC, a.id ASC
      `,
      [orderId],
    );
    return res.rows;
  }

  async listReservationEvents(
    db: DbClient,
    filters: {
      warehouseIds?: string[];
      orderId?: string;
      balanceId?: string;
    },
    limit: number,
    offset: number,
  ): Promise<{ rows: ReservationEventRow[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.warehouseIds) {
      params.push(filters.warehouseIds);
      conditions.push(`re.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.orderId) {
      params.push(filters.orderId);
      conditions.push(`re.order_id = $${params.length}`);
    }
    if (filters.balanceId) {
      params.push(filters.balanceId);
      conditions.push(`re.balance_id = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM reservation_events re ${where}`,
      params,
    );
    const listParams = [...params, limit, offset];
    const rowsRes = await db.query<ReservationEventRow>(
      `
      SELECT re.*
      FROM reservation_events re
      ${where}
      ORDER BY re.created_at DESC, re.event_number DESC
      LIMIT $${listParams.length - 1} OFFSET $${listParams.length}
      `,
      listParams,
    );
    return { rows: rowsRes.rows, total: countRes.rows[0]?.total ?? 0 };
  }

  async insertOrder(
    db: DbClient,
    data: {
      id: string;
      orderNumber: string;
      orderReference: string;
      warehouseId: string;
      clientId: string;
      status: OutboundOrderStatus;
      priority: OutboundOrderPriority;
      allowPartialAllocation: boolean;
      shippingNotes: string | null;
      idempotencyKey: string | null;
      requestFingerprint: string | null;
      createdBy: string;
    },
  ): Promise<OutboundOrderRow> {
    const res = await db.query<OutboundOrderRow>(
      `
      INSERT INTO outbound_orders (
        id, order_number, order_reference, warehouse_id, client_id,
        status, priority, allow_partial_allocation, shipping_notes,
        idempotency_key, request_fingerprint, created_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
      `,
      [
        data.id,
        data.orderNumber,
        data.orderReference,
        data.warehouseId,
        data.clientId,
        data.status,
        data.priority,
        data.allowPartialAllocation,
        data.shippingNotes,
        data.idempotencyKey,
        data.requestFingerprint,
        data.createdBy,
      ],
    );
    return res.rows[0]!;
  }

  async insertOrderLine(
    db: DbClient,
    data: {
      id: string;
      orderId: string;
      lineNumber: number;
      warehouseId: string;
      clientId: string;
      productId: string;
      orderedUomCode: string;
      uomMultiplierSnapshot: number;
      orderedQty: number;
      orderedBaseQty: number;
      requestedBatchNumber: string | null;
      requestedSerialNumber: string | null;
    },
  ): Promise<OutboundOrderLineRow> {
    const res = await db.query<OutboundOrderLineRow>(
      `
      INSERT INTO outbound_order_lines (
        id, order_id, line_number, warehouse_id, client_id, product_id,
        ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty,
        requested_batch_number, requested_serial_number
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
      `,
      [
        data.id,
        data.orderId,
        data.lineNumber,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.orderedUomCode,
        data.uomMultiplierSnapshot,
        data.orderedQty,
        data.orderedBaseQty,
        data.requestedBatchNumber,
        data.requestedSerialNumber,
      ],
    );
    return res.rows[0]!;
  }

  async deleteOrderLines(db: DbClient, orderId: string): Promise<void> {
    await db.query(`DELETE FROM outbound_order_lines WHERE order_id = $1`, [orderId]);
  }

  async updateOrder(
    db: DbClient,
    orderId: string,
    patch: {
      status?: OutboundOrderStatus;
      priority?: OutboundOrderPriority;
      allowPartialAllocation?: boolean;
      shippingNotes?: string | null;
      cancelReason?: string | null;
      cancelledBy?: string | null;
      cancelledAt?: Date | null;
      releasedBy?: string | null;
      releasedAt?: Date | null;
    },
  ): Promise<OutboundOrderRow> {
    const sets: string[] = ['version = version + 1', 'updated_at = CURRENT_TIMESTAMP'];
    const params: unknown[] = [orderId];

    const push = (col: string, val: unknown) => {
      params.push(val);
      sets.push(`${col} = $${params.length}`);
    };

    if (patch.status !== undefined) push('status', patch.status);
    if (patch.priority !== undefined) push('priority', patch.priority);
    if (patch.allowPartialAllocation !== undefined) push('allow_partial_allocation', patch.allowPartialAllocation);
    if (patch.shippingNotes !== undefined) push('shipping_notes', patch.shippingNotes);
    if (patch.cancelReason !== undefined) push('cancel_reason', patch.cancelReason);
    if (patch.cancelledBy !== undefined) push('cancelled_by', patch.cancelledBy);
    if (patch.cancelledAt !== undefined) push('cancelled_at', patch.cancelledAt);
    if (patch.releasedBy !== undefined) push('released_by', patch.releasedBy);
    if (patch.releasedAt !== undefined) push('released_at', patch.releasedAt);

    const res = await db.query<OutboundOrderRow>(
      `UPDATE outbound_orders SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
      params,
    );
    return res.rows[0]!;
  }

  async updateOrderLine(
    db: DbClient,
    lineId: string,
    patch: {
      allocatedBaseQty?: number;
      lineStatus?: OutboundOrderLineRow['line_status'];
      shelfLifeOverrideRequestedBy?: string | null;
      shelfLifeOverrideRequestedAt?: Date | null;
      shelfLifeOverrideApprovedBy?: string | null;
      shelfLifeOverrideApprovedAt?: Date | null;
      shelfLifeOverrideReason?: string | null;
    },
  ): Promise<OutboundOrderLineRow> {
    const sets: string[] = ['version = version + 1', 'updated_at = CURRENT_TIMESTAMP'];
    const params: unknown[] = [lineId];

    const push = (col: string, val: unknown) => {
      params.push(val);
      sets.push(`${col} = $${params.length}`);
    };

    if (patch.allocatedBaseQty !== undefined) push('allocated_base_qty', patch.allocatedBaseQty);
    if (patch.lineStatus !== undefined) push('line_status', patch.lineStatus);
    if (patch.shelfLifeOverrideRequestedBy !== undefined)
      push('shelf_life_override_requested_by', patch.shelfLifeOverrideRequestedBy);
    if (patch.shelfLifeOverrideRequestedAt !== undefined)
      push('shelf_life_override_requested_at', patch.shelfLifeOverrideRequestedAt);
    if (patch.shelfLifeOverrideApprovedBy !== undefined)
      push('shelf_life_override_approved_by', patch.shelfLifeOverrideApprovedBy);
    if (patch.shelfLifeOverrideApprovedAt !== undefined)
      push('shelf_life_override_approved_at', patch.shelfLifeOverrideApprovedAt);
    if (patch.shelfLifeOverrideReason !== undefined)
      push('shelf_life_override_reason', patch.shelfLifeOverrideReason);

    const res = await db.query<OutboundOrderLineRow>(
      `UPDATE outbound_order_lines SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
      params,
    );
    return res.rows[0]!;
  }

  async lockCandidateBalancesForAllocation(
    db: DbClient,
    params: {
      warehouseId: string;
      clientId: string;
      productId: string;
      requestedBatchNumber: string | null;
      requestedSerialNumber: string | null;
    },
  ): Promise<CandidateBalanceRow[]> {
    const conditions: string[] = [
      'ib.warehouse_id = $1',
      'ib.client_id = $2',
      'ib.product_id = $3',
      `ib.stock_state = 'available'`,
      '(ib.on_hand_qty_base - ib.reserved_qty_base) > 0',
      'loc.is_picking_eligible = true',
      `loc.status = 'active'`,
    ];
    const queryParams: unknown[] = [params.warehouseId, params.clientId, params.productId];

    if (params.requestedBatchNumber) {
      queryParams.push(params.requestedBatchNumber);
      conditions.push(`ib.batch_number = $${queryParams.length}`);
    }
    if (params.requestedSerialNumber) {
      queryParams.push(params.requestedSerialNumber);
      conditions.push(`ib.serial_number = $${queryParams.length}`);
    }

    const res = await db.query<CandidateBalanceRow>(
      `
      SELECT
        ib.id,
        ib.warehouse_id,
        ib.client_id,
        ib.product_id,
        ib.location_id,
        loc.location_code,
        ib.stock_state,
        ib.batch_number,
        ib.serial_number,
        ib.expiry_date,
        ib.on_hand_qty_base,
        ib.reserved_qty_base,
        ib.first_received_at,
        ib.created_at
      FROM inventory_balances ib
      JOIN locations loc ON loc.id = ib.location_id AND loc.warehouse_id = ib.warehouse_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY ib.location_id ASC, ib.stock_state ASC, ib.id ASC
      FOR UPDATE OF ib
      `,
      queryParams,
    );
    return res.rows;
  }

  async lockBalancesByIds(db: DbClient, balanceIds: string[]): Promise<void> {
    if (balanceIds.length === 0) return;
    await db.query(
      `
      SELECT id
      FROM inventory_balances
      WHERE id = ANY($1::uuid[])
      ORDER BY location_id ASC, stock_state ASC, id ASC
      FOR UPDATE
      `,
      [balanceIds],
    );
  }

  async adjustBalanceReservedQty(db: DbClient, balanceId: string, delta: number): Promise<number | null> {
    const res = await db.query<{ reserved_qty_base: string }>(
      `
      UPDATE inventory_balances
      SET
        reserved_qty_base = reserved_qty_base + $2,
        version = version + 1,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
        AND (reserved_qty_base + $2) >= 0
        AND (reserved_qty_base + $2) <= on_hand_qty_base
      RETURNING reserved_qty_base
      `,
      [balanceId, delta],
    );
    if (!res.rows[0]) return null;
    return Number(res.rows[0].reserved_qty_base);
  }

  async insertOrderAllocation(
    db: DbClient,
    data: {
      id: string;
      orderId: string;
      orderLineId: string;
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      balanceId: string;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: Date | string | null;
      allocatedBaseQty: number;
      allocatedBy: string;
    },
  ): Promise<OrderAllocationRow> {
    const res = await db.query<OrderAllocationRow>(
      `
      INSERT INTO order_allocations (
        id, order_id, order_line_id, warehouse_id, client_id, product_id,
        location_id, balance_id, stock_state, batch_number, serial_number,
        expiry_date, allocated_base_qty, picked_base_qty, status, allocated_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'available', $9, $10, $11, $12, 0, 'reserved', $13)
      RETURNING *
      `,
      [
        data.id,
        data.orderId,
        data.orderLineId,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.locationId,
        data.balanceId,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
        data.allocatedBaseQty,
        data.allocatedBy,
      ],
    );
    return res.rows[0]!;
  }

  async updateOrderAllocationStatus(
    db: DbClient,
    allocationId: string,
    patch: {
      status: OrderAllocationRow['status'];
      releasedBy?: string | null;
      releasedAt?: Date | null;
    },
  ): Promise<OrderAllocationRow> {
    const sets: string[] = ['status = $2'];
    const params: unknown[] = [allocationId, patch.status];
    if (patch.releasedBy !== undefined) {
      params.push(patch.releasedBy);
      sets.push(`released_by = $${params.length}`);
    }
    if (patch.releasedAt !== undefined) {
      params.push(patch.releasedAt);
      sets.push(`released_at = $${params.length}`);
    }
    const res = await db.query<OrderAllocationRow>(
      `UPDATE order_allocations SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
      params,
    );
    return res.rows[0]!;
  }

  async insertReservationEvent(
    db: DbClient,
    data: {
      id: string;
      eventNumber: string;
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      balanceId: string;
      orderId: string;
      orderLineId: string;
      allocationId: string;
      eventType: ReservationEventType;
      qtyDeltaBase: number;
      reservedAfterBase: number;
      reasonNotes: string | null;
      idempotencyKey: string | null;
      actorId: string;
      actorRole: string;
    },
  ): Promise<ReservationEventRow> {
    const res = await db.query<ReservationEventRow>(
      `
      INSERT INTO reservation_events (
        id, event_number, warehouse_id, client_id, product_id, location_id,
        balance_id, order_id, order_line_id, allocation_id, event_type,
        qty_delta_base, reserved_after_base, reason_notes, idempotency_key,
        actor_id, actor_role
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      RETURNING *
      `,
      [
        data.id,
        data.eventNumber,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.locationId,
        data.balanceId,
        data.orderId,
        data.orderLineId,
        data.allocationId,
        data.eventType,
        data.qtyDeltaBase,
        data.reservedAfterBase,
        data.reasonNotes,
        data.idempotencyKey,
        data.actorId,
        data.actorRole,
      ],
    );
    return res.rows[0]!;
  }
}
