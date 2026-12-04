import { randomBytes, randomUUID } from 'node:crypto';
import type {
  InboundLine,
  InboundOrder,
  InboundOrderDetail,
  InboundStatus,
  InboundLineStatus,
  Receipt,
  ReceiptDetail,
  ReceiptDiscrepancy,
  ReceiptLine,
  ReceiptLineTracking,
  ReceiptStatus,
  DiscrepancyResolutionStatus,
  PutawayHandoffStatus,
  InboundListQuery,
  ReceiptListQuery,
  DiscrepancyType,
  ReceiptDisposition,
} from '@ops/contracts';
import type { AuditLog } from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';

// ─────────────────────────── Row interfaces ───────────────────────────────

interface InboundOrderRow {
  id: string;
  warehouse_id: string;
  client_id: string;
  inbound_number: string;
  reference_type: string;
  reference_number: string;
  supplier_name: string | null;
  carrier_name: string | null;
  vehicle_number: string | null;
  expected_arrival_at: Date | string | null;
  arrived_at: Date | string | null;
  status: InboundStatus;
  closed_short: boolean;
  close_short_reason: string | null;
  closed_short_by: string | null;
  cancel_reason: string | null;
  notes: string | null;
  version: number;
  created_by: string;
  released_by: string | null;
  released_at: Date | string | null;
  checked_in_by: string | null;
  completed_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface InboundLineRow {
  id: string;
  inbound_order_id: string;
  client_id: string;
  line_number: number;
  product_id: string;
  sku_code?: string;
  product_name?: string;
  base_uom?: string;
  expected_uom_code: string;
  expected_qty: string | number;
  uom_multiplier_snapshot: string | number;
  expected_base_qty: string | number;
  received_accepted_base_qty: string | number;
  received_damaged_base_qty: string | number;
  line_status: InboundLineStatus;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ReceiptRow {
  id: string;
  warehouse_id: string;
  client_id: string;
  inbound_order_id: string | null;
  grn_number: string;
  receiving_location_id: string;
  quarantine_location_id: string | null;
  is_blind_receiving: boolean;
  carrier_name: string | null;
  vehicle_number: string | null;
  arrived_at: Date | string | null;
  status: ReceiptStatus;
  has_discrepancies: boolean;
  received_by: string;
  approved_by: string | null;
  approved_at: Date | string | null;
  approval_reason: string | null;
  cancel_reason: string | null;
  completion_idempotency_key: string | null;
  version: number;
  completed_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ReceiptLineRow {
  id: string;
  receipt_id: string;
  inbound_line_id: string | null;
  client_id: string;
  product_id: string;
  sku_code?: string;
  product_name?: string;
  base_uom?: string;
  counted_uom_code: string;
  uom_multiplier_snapshot: string | number;
  counted_qty: string | number;
  accepted_qty: string | number;
  damaged_qty: string | number;
  rejected_qty: string | number;
  accepted_base_qty: string | number;
  damaged_base_qty: string | number;
  rejected_base_qty: string | number;
  putaway_handoff_status: PutawayHandoffStatus;
  idempotency_key: string | null;
  version: number;
  recorded_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ReceiptLineTrackingRow {
  id: string;
  receipt_line_id: string;
  product_id: string;
  disposition: ReceiptDisposition;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  qty_base: string | number;
  shelf_life_override_reason: string | null;
  created_at: Date | string;
}

interface ReceiptDiscrepancyRow {
  id: string;
  receipt_id: string;
  receipt_line_id: string | null;
  inbound_line_id: string | null;
  discrepancy_type: DiscrepancyType;
  expected_base_qty: string | number;
  actual_base_qty: string | number;
  variance_base_qty: string | number;
  reason: string;
  resolution_status: DiscrepancyResolutionStatus;
  resolved_by: string | null;
  resolved_at: Date | string | null;
  resolution_notes: string | null;
  created_by: string;
  created_at: Date | string;
}

interface ProductForReceivingRow {
  id: string;
  client_id: string;
  status: string;
  base_uom: string;
  track_batch: boolean;
  track_serial: boolean;
  track_expiry: boolean;
  shelf_life_days: number | null;
  min_remaining_shelf_life_days: number | null;
}

interface LocationForReceivingRow {
  id: string;
  warehouse_id: string;
  status: string;
  location_type: string;
  is_receiving_eligible: boolean;
}

interface ProductUomRow {
  product_id: string;
  uom_code: string;
  base_quantity_multiplier: string | number;
  is_base: boolean;
}

// ─────────────────────────── Mappers ──────────────────────────────────────

function toIso(v: Date | string | null): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toIsoRequired(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toNum(v: string | number): number {
  return typeof v === 'string' ? parseFloat(v) : v;
}

function mapInboundOrder(row: InboundOrderRow): InboundOrder {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    inboundNumber: row.inbound_number,
    referenceType: row.reference_type as InboundOrder['referenceType'],
    referenceNumber: row.reference_number,
    supplierName: row.supplier_name,
    carrierName: row.carrier_name,
    vehicleNumber: row.vehicle_number,
    expectedArrivalAt: toIso(row.expected_arrival_at),
    arrivedAt: toIso(row.arrived_at),
    status: row.status,
    closedShort: row.closed_short,
    closeShortReason: row.close_short_reason,
    closedShortBy: row.closed_short_by,
    cancelReason: row.cancel_reason,
    notes: row.notes,
    version: row.version,
    createdBy: row.created_by,
    releasedBy: row.released_by,
    releasedAt: toIso(row.released_at),
    checkedInBy: row.checked_in_by,
    completedAt: toIso(row.completed_at),
    createdAt: toIsoRequired(row.created_at),
    updatedAt: toIsoRequired(row.updated_at),
  };
}

function mapInboundLine(row: InboundLineRow): InboundLine {
  return {
    id: row.id,
    inboundOrderId: row.inbound_order_id,
    clientId: row.client_id,
    lineNumber: row.line_number,
    productId: row.product_id,
    skuCode: row.sku_code,
    productName: row.product_name,
    baseUom: row.base_uom as InboundLine['baseUom'],
    expectedUomCode: row.expected_uom_code as InboundLine['expectedUomCode'],
    expectedQty: toNum(row.expected_qty),
    uomMultiplierSnapshot: toNum(row.uom_multiplier_snapshot),
    expectedBaseQty: toNum(row.expected_base_qty),
    receivedAcceptedBaseQty: toNum(row.received_accepted_base_qty),
    receivedDamagedBaseQty: toNum(row.received_damaged_base_qty),
    lineStatus: row.line_status,
    createdAt: toIsoRequired(row.created_at),
    updatedAt: toIsoRequired(row.updated_at),
  };
}

function mapReceipt(row: ReceiptRow): Receipt {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    inboundOrderId: row.inbound_order_id,
    grnNumber: row.grn_number,
    receivingLocationId: row.receiving_location_id,
    quarantineLocationId: row.quarantine_location_id,
    isBlindReceiving: row.is_blind_receiving,
    carrierName: row.carrier_name,
    vehicleNumber: row.vehicle_number,
    arrivedAt: toIso(row.arrived_at),
    status: row.status,
    hasDiscrepancies: row.has_discrepancies,
    receivedBy: row.received_by,
    approvedBy: row.approved_by,
    approvedAt: toIso(row.approved_at),
    approvalReason: row.approval_reason,
    cancelReason: row.cancel_reason,
    version: row.version,
    completedAt: toIso(row.completed_at),
    createdAt: toIsoRequired(row.created_at),
    updatedAt: toIsoRequired(row.updated_at),
  };
}

function mapReceiptLine(row: ReceiptLineRow): ReceiptLine {
  return {
    id: row.id,
    receiptId: row.receipt_id,
    inboundLineId: row.inbound_line_id,
    clientId: row.client_id,
    productId: row.product_id,
    skuCode: row.sku_code,
    productName: row.product_name,
    baseUom: row.base_uom as ReceiptLine['baseUom'],
    countedUomCode: row.counted_uom_code as ReceiptLine['countedUomCode'],
    uomMultiplierSnapshot: toNum(row.uom_multiplier_snapshot),
    countedQty: toNum(row.counted_qty),
    acceptedQty: toNum(row.accepted_qty),
    damagedQty: toNum(row.damaged_qty),
    rejectedQty: toNum(row.rejected_qty),
    acceptedBaseQty: toNum(row.accepted_base_qty),
    damagedBaseQty: toNum(row.damaged_base_qty),
    rejectedBaseQty: toNum(row.rejected_base_qty),
    putawayHandoffStatus: row.putaway_handoff_status,
    version: row.version,
    recordedBy: row.recorded_by,
    createdAt: toIsoRequired(row.created_at),
    updatedAt: toIsoRequired(row.updated_at),
  };
}

function mapReceiptLineTracking(row: ReceiptLineTrackingRow): ReceiptLineTracking {
  return {
    id: row.id,
    receiptLineId: row.receipt_line_id,
    productId: row.product_id,
    disposition: row.disposition,
    batchNumber: row.batch_number,
    serialNumber: row.serial_number,
    expiryDate: row.expiry_date
      ? row.expiry_date instanceof Date
        ? row.expiry_date.toISOString().substring(0, 10)
        : String(row.expiry_date).substring(0, 10)
      : null,
    qtyBase: toNum(row.qty_base),
    shelfLifeOverrideReason: row.shelf_life_override_reason,
    createdAt: toIsoRequired(row.created_at),
  };
}

function mapReceiptDiscrepancy(row: ReceiptDiscrepancyRow): ReceiptDiscrepancy {
  return {
    id: row.id,
    receiptId: row.receipt_id,
    receiptLineId: row.receipt_line_id,
    inboundLineId: row.inbound_line_id,
    discrepancyType: row.discrepancy_type,
    expectedBaseQty: toNum(row.expected_base_qty),
    actualBaseQty: toNum(row.actual_base_qty),
    varianceBaseQty: toNum(row.variance_base_qty),
    reason: row.reason,
    resolutionStatus: row.resolution_status,
    resolvedBy: row.resolved_by,
    resolvedAt: toIso(row.resolved_at),
    resolutionNotes: row.resolution_notes,
    createdBy: row.created_by,
    createdAt: toIsoRequired(row.created_at),
  };
}

// ─────────────────────────── Sequence generator ───────────────────────────

async function generateSequenceNumber(_db: SqlQueryable, prefix: string): Promise<string> {
  const today = new Date().toISOString().substring(0, 10).replace(/-/g, '');
  const seq = randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${today}-${seq}`;
}

// ─────────────────────────── Repository class ─────────────────────────────

export class Wh04Repository {
  // ── Inbound Orders ──────────────────────────────────────────────────────

  async insertInboundOrder(
    db: SqlQueryable,
    data: {
      warehouseId: string;
      clientId: string;
      referenceType: string;
      referenceNumber: string;
      supplierName: string | null;
      expectedArrivalAt: string | null;
      notes: string | null;
      createdBy: string;
    },
  ): Promise<InboundOrder> {
    const id = randomUUID();
    const inboundNumber = await generateSequenceNumber(db, 'IN');
    const result = await db.query<InboundOrderRow>(
      `INSERT INTO inbound_orders (
         id, warehouse_id, client_id, inbound_number,
         reference_type, reference_number, supplier_name,
         expected_arrival_at, notes, created_by,
         status, version, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft',1,NOW(),NOW())
       RETURNING *`,
      [
        id,
        data.warehouseId,
        data.clientId,
        inboundNumber,
        data.referenceType,
        data.referenceNumber,
        data.supplierName,
        data.expectedArrivalAt,
        data.notes,
        data.createdBy,
      ],
    );
    return mapInboundOrder(result.rows[0]!);
  }

  async lockInboundOrderForUpdate(db: SqlQueryable, id: string): Promise<InboundOrder | null> {
    const res = await db.query<InboundOrderRow>(
      `SELECT * FROM inbound_orders WHERE id = $1 FOR UPDATE`,
      [id],
    );
    return res.rows[0] ? mapInboundOrder(res.rows[0]) : null;
  }

  async getInboundOrderById(
    db: SqlQueryable,
    id: string,
    warehouseIds?: string[],
  ): Promise<InboundOrderDetail | null> {
    let whereClause = 'WHERE io.id = $1';
    const params: unknown[] = [id];

    if (warehouseIds && warehouseIds.length > 0) {
      const placeholders = warehouseIds.map((_, i) => `$${i + 2}`).join(',');
      whereClause += ` AND io.warehouse_id IN (${placeholders})`;
      params.push(...warehouseIds);
    }

    const orderRes = await db.query<InboundOrderRow>(
      `SELECT io.* FROM inbound_orders io ${whereClause}`,
      params,
    );
    if (orderRes.rows.length === 0) return null;

    const order = mapInboundOrder(orderRes.rows[0]!);

    const linesRes = await db.query<InboundLineRow>(
      `SELECT il.*,
              p.sku_code, p.name as product_name, p.base_uom
       FROM inbound_lines il
       JOIN products p ON p.id = il.product_id
       WHERE il.inbound_order_id = $1
       ORDER BY il.line_number`,
      [id],
    );

    const receiptsRes = await db.query<ReceiptRow>(
      `SELECT * FROM receipts WHERE inbound_order_id = $1 ORDER BY created_at`,
      [id],
    );

    return {
      ...order,
      lines: linesRes.rows.map(mapInboundLine),
      receipts: receiptsRes.rows.map(mapReceipt),
    };
  }

  async listInboundOrders(
    db: SqlQueryable,
    query: InboundListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: InboundOrder[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (query.warehouseId) {
      conditions.push(`io.warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.clientId) {
      conditions.push(`io.client_id = $${idx++}`);
      params.push(query.clientId);
    }
    if (query.status) {
      conditions.push(`io.status = $${idx++}`);
      params.push(query.status);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`io.warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) as count FROM inbound_orders io ${where}`,
      params,
    );
    const totalItems = parseInt(countRes.rows[0]!.count, 10);

    const dataRes = await db.query<InboundOrderRow>(
      `SELECT io.* FROM inbound_orders io ${where}
       ORDER BY io.created_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );

    return { items: dataRes.rows.map(mapInboundOrder), totalItems };
  }

  async updateInboundOrder(
    db: SqlQueryable,
    id: string,
    data: {
      referenceType?: string | undefined;
      referenceNumber?: string | undefined;
      supplierName?: string | null | undefined;
      expectedArrivalAt?: string | null | undefined;
      notes?: string | null | undefined;
    },
    expectedVersion: number,
  ): Promise<InboundOrder> {
    const sets: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (data.referenceType !== undefined) {
      sets.push(`reference_type = $${idx++}`);
      params.push(data.referenceType);
    }
    if (data.referenceNumber !== undefined) {
      sets.push(`reference_number = $${idx++}`);
      params.push(data.referenceNumber);
    }
    if (data.supplierName !== undefined) {
      sets.push(`supplier_name = $${idx++}`);
      params.push(data.supplierName);
    }
    if (data.expectedArrivalAt !== undefined) {
      sets.push(`expected_arrival_at = $${idx++}`);
      params.push(data.expectedArrivalAt);
    }
    if (data.notes !== undefined) {
      sets.push(`notes = $${idx++}`);
      params.push(data.notes);
    }

    sets.push(`version = version + 1`, `updated_at = NOW()`);

    const result = await db.query<InboundOrderRow>(
      `UPDATE inbound_orders SET ${sets.join(', ')}
       WHERE id = $${idx++} AND version = $${idx++}
       RETURNING *`,
      [...params, id, expectedVersion],
    );

    if (result.rows.length === 0) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Inbound order was modified concurrently. Refresh and retry.',
      });
    }
    return mapInboundOrder(result.rows[0]!);
  }

  async transitionInboundStatus(
    db: SqlQueryable,
    id: string,
    newStatus: InboundStatus,
    expectedVersion: number,
    extra?: {
      releasedBy?: string | undefined;
      releasedAt?: string | undefined;
      checkedInBy?: string | undefined;
      arrivedAt?: string | null | undefined;
      carrierName?: string | null | undefined;
      vehicleNumber?: string | null | undefined;
      completedAt?: string | undefined;
      cancelReason?: string | undefined;
      closedShort?: boolean | undefined;
      closeShortReason?: string | undefined;
      closedShortBy?: string | undefined;
    },
  ): Promise<InboundOrder> {
    const sets: string[] = [`status = $1`, `version = version + 1`, `updated_at = NOW()`];
    const params: unknown[] = [newStatus];
    let idx = 2;

    if (extra?.releasedBy) { sets.push(`released_by = $${idx++}`); params.push(extra.releasedBy); }
    if (extra?.releasedAt) { sets.push(`released_at = $${idx++}`); params.push(extra.releasedAt); }
    if (extra?.checkedInBy) { sets.push(`checked_in_by = $${idx++}`); params.push(extra.checkedInBy); }
    if (extra?.arrivedAt !== undefined) { sets.push(`arrived_at = $${idx++}`); params.push(extra.arrivedAt); }
    if (extra?.carrierName !== undefined) { sets.push(`carrier_name = $${idx++}`); params.push(extra.carrierName); }
    if (extra?.vehicleNumber !== undefined) { sets.push(`vehicle_number = $${idx++}`); params.push(extra.vehicleNumber); }
    if (extra?.completedAt) { sets.push(`completed_at = $${idx++}`); params.push(extra.completedAt); }
    if (extra?.cancelReason) { sets.push(`cancel_reason = $${idx++}`); params.push(extra.cancelReason); }
    if (extra?.closedShort !== undefined) { sets.push(`closed_short = $${idx++}`); params.push(extra.closedShort); }
    if (extra?.closeShortReason) { sets.push(`close_short_reason = $${idx++}`); params.push(extra.closeShortReason); }
    if (extra?.closedShortBy) { sets.push(`closed_short_by = $${idx++}`); params.push(extra.closedShortBy); }

    const result = await db.query<InboundOrderRow>(
      `UPDATE inbound_orders SET ${sets.join(', ')}
       WHERE id = $${idx++} AND version = $${idx++}
       RETURNING *`,
      [...params, id, expectedVersion],
    );

    if (result.rows.length === 0) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Inbound order was modified concurrently. Refresh and retry.',
      });
    }
    return mapInboundOrder(result.rows[0]!);
  }

  async getNextInboundLineNumber(db: SqlQueryable, inboundOrderId: string): Promise<number> {
    const result = await db.query<{ max: number | null }>(
      `SELECT MAX(line_number) as max FROM inbound_lines WHERE inbound_order_id = $1`,
      [inboundOrderId],
    );
    return (result.rows[0]?.max ?? 0) + 1;
  }

  async insertInboundLine(
    db: SqlQueryable,
    data: {
      inboundOrderId: string;
      clientId: string;
      productId: string;
      expectedUomCode: string;
      expectedQty: number;
      uomMultiplierSnapshot: number;
      expectedBaseQty: number;
    },
  ): Promise<InboundLine> {
    const id = randomUUID();
    const lineNumber = await this.getNextInboundLineNumber(db, data.inboundOrderId);

    const result = await db.query<InboundLineRow>(
      `INSERT INTO inbound_lines (
         id, inbound_order_id, client_id, line_number,
         product_id, expected_uom_code, expected_qty,
         uom_multiplier_snapshot, expected_base_qty,
         received_accepted_base_qty, received_damaged_base_qty,
         line_status, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,0,'open',NOW(),NOW())
       RETURNING *`,
      [
        id,
        data.inboundOrderId,
        data.clientId,
        lineNumber,
        data.productId,
        data.expectedUomCode,
        data.expectedQty,
        data.uomMultiplierSnapshot,
        data.expectedBaseQty,
      ],
    );
    return mapInboundLine(result.rows[0]!);
  }

  async getInboundLines(db: SqlQueryable, inboundOrderId: string): Promise<InboundLine[]> {
    const result = await db.query<InboundLineRow>(
      `SELECT il.*, p.sku_code, p.name as product_name, p.base_uom
       FROM inbound_lines il
       JOIN products p ON p.id = il.product_id
       WHERE il.inbound_order_id = $1
       ORDER BY il.line_number`,
      [inboundOrderId],
    );
    return result.rows.map(mapInboundLine);
  }

  async getInboundLineById(
    db: SqlQueryable,
    lineId: string,
    inboundOrderId: string,
  ): Promise<InboundLine | null> {
    const result = await db.query<InboundLineRow>(
      `SELECT il.*, p.sku_code, p.name as product_name, p.base_uom
       FROM inbound_lines il
       JOIN products p ON p.id = il.product_id
       WHERE il.id = $1 AND il.inbound_order_id = $2`,
      [lineId, inboundOrderId],
    );
    return result.rows.length > 0 ? mapInboundLine(result.rows[0]!) : null;
  }

  async updateInboundLineAccumulatedQty(
    db: SqlQueryable,
    lineId: string,
    acceptedBaseDelta: number,
    damagedBaseDelta: number,
  ): Promise<void> {
    await db.query(
      `UPDATE inbound_lines
       SET received_accepted_base_qty = received_accepted_base_qty + $1,
           received_damaged_base_qty  = received_damaged_base_qty + $2,
           updated_at = NOW()
       WHERE id = $3`,
      [acceptedBaseDelta, damagedBaseDelta, lineId],
    );
  }

  async updateInboundLineStatus(
    db: SqlQueryable,
    lineId: string,
    status: InboundLineStatus,
  ): Promise<void> {
    await db.query(
      `UPDATE inbound_lines SET line_status = $1, updated_at = NOW() WHERE id = $2`,
      [status, lineId],
    );
  }

  async lockInboundLineForUpdate(
    db: SqlQueryable,
    lineId: string,
  ): Promise<InboundLine | null> {
    const result = await db.query<InboundLineRow>(
      `SELECT * FROM inbound_lines WHERE id = $1 FOR UPDATE`,
      [lineId],
    );
    return result.rows.length > 0 ? mapInboundLine(result.rows[0]!) : null;
  }

  async hasCompletedReceipts(db: SqlQueryable, inboundOrderId: string): Promise<boolean> {
    const result = await db.query<{ count: string }>(
      `SELECT COUNT(*) as count FROM receipts
       WHERE inbound_order_id = $1 AND status = 'completed'`,
      [inboundOrderId],
    );
    return parseInt(result.rows[0]!.count, 10) > 0;
  }

  async areAllInboundLinesFullyReceived(
    db: SqlQueryable,
    inboundOrderId: string,
  ): Promise<boolean> {
    const result = await db.query<{ count: string }>(
      `SELECT COUNT(*) as count FROM inbound_lines
       WHERE inbound_order_id = $1
         AND line_status NOT IN ('received', 'closed_short')`,
      [inboundOrderId],
    );
    return parseInt(result.rows[0]!.count, 10) === 0;
  }

  // ── Receipts ─────────────────────────────────────────────────────────────

  async insertReceipt(
    db: SqlQueryable,
    data: {
      warehouseId: string;
      clientId: string;
      inboundOrderId: string | null;
      receivingLocationId: string;
      quarantineLocationId: string | null;
      isBlindReceiving: boolean;
      carrierName: string | null;
      vehicleNumber: string | null;
      arrivedAt: string | null;
      receivedBy: string;
    },
  ): Promise<Receipt> {
    const id = randomUUID();
    const grnNumber = await generateSequenceNumber(db, 'GRN');

    const result = await db.query<ReceiptRow>(
      `INSERT INTO receipts (
         id, warehouse_id, client_id, inbound_order_id, grn_number,
         receiving_location_id, quarantine_location_id,
         is_blind_receiving, carrier_name, vehicle_number, arrived_at,
         status, has_discrepancies, received_by,
         version, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'in_progress',false,$12,1,NOW(),NOW())
       RETURNING *`,
      [
        id,
        data.warehouseId,
        data.clientId,
        data.inboundOrderId,
        grnNumber,
        data.receivingLocationId,
        data.quarantineLocationId,
        data.isBlindReceiving,
        data.carrierName,
        data.vehicleNumber,
        data.arrivedAt,
        data.receivedBy,
      ],
    );
    return mapReceipt(result.rows[0]!);
  }

  async findReceiptByCompletionIdempotencyKey(
    db: SqlQueryable,
    warehouseId: string,
    completionIdempotencyKey: string,
  ): Promise<Receipt | null> {
    const result = await db.query<ReceiptRow>(
      `SELECT * FROM receipts WHERE warehouse_id = $1 AND completion_idempotency_key = $2`,
      [warehouseId, completionIdempotencyKey],
    );
    return result.rows.length > 0 ? mapReceipt(result.rows[0]!) : null;
  }

  async getReceiptById(
    db: SqlQueryable,
    id: string,
    warehouseIds?: string[],
  ): Promise<ReceiptDetail | null> {
    let whereClause = 'WHERE r.id = $1';
    const params: unknown[] = [id];

    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map((_, i) => `$${i + 2}`).join(',');
      whereClause += ` AND r.warehouse_id IN (${pls})`;
      params.push(...warehouseIds);
    }

    const receiptRes = await db.query<ReceiptRow>(
      `SELECT r.* FROM receipts r ${whereClause}`,
      params,
    );
    if (receiptRes.rows.length === 0) return null;

    const receipt = mapReceipt(receiptRes.rows[0]!);

    const linesRes = await db.query<ReceiptLineRow>(
      `SELECT rl.*, p.sku_code, p.name as product_name, p.base_uom
       FROM receipt_lines rl
       JOIN products p ON p.id = rl.product_id
       WHERE rl.receipt_id = $1
       ORDER BY rl.created_at`,
      [id],
    );

    const lineIds = linesRes.rows.map((r) => r.id);
    const trackingByLine: Map<string, ReceiptLineTracking[]> = new Map();

    if (lineIds.length > 0) {
      const pls = lineIds.map((_, i) => `$${i + 1}`).join(',');
      const trackingRes = await db.query<ReceiptLineTrackingRow>(
        `SELECT * FROM receipt_line_tracking WHERE receipt_line_id IN (${pls}) ORDER BY created_at`,
        lineIds,
      );
      for (const tr of trackingRes.rows) {
        const arr = trackingByLine.get(tr.receipt_line_id) ?? [];
        arr.push(mapReceiptLineTracking(tr));
        trackingByLine.set(tr.receipt_line_id, arr);
      }
    }

    const lines = linesRes.rows.map((row) => ({
      ...mapReceiptLine(row),
      tracking: trackingByLine.get(row.id) ?? [],
    }));

    const discrepanciesRes = await db.query<ReceiptDiscrepancyRow>(
      `SELECT * FROM receipt_discrepancies WHERE receipt_id = $1 ORDER BY created_at`,
      [id],
    );

    return {
      ...receipt,
      lines,
      discrepancies: discrepanciesRes.rows.map(mapReceiptDiscrepancy),
    };
  }

  async listReceipts(
    db: SqlQueryable,
    query: ReceiptListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: Receipt[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (query.warehouseId) {
      conditions.push(`r.warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.clientId) {
      conditions.push(`r.client_id = $${idx++}`);
      params.push(query.clientId);
    }
    if (query.inboundOrderId) {
      conditions.push(`r.inbound_order_id = $${idx++}`);
      params.push(query.inboundOrderId);
    }
    if (query.status) {
      conditions.push(`r.status = $${idx++}`);
      params.push(query.status);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`r.warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) as count FROM receipts r ${where}`,
      params,
    );
    const totalItems = parseInt(countRes.rows[0]!.count, 10);

    const dataRes = await db.query<ReceiptRow>(
      `SELECT r.* FROM receipts r ${where}
       ORDER BY r.created_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );

    return { items: dataRes.rows.map(mapReceipt), totalItems };
  }

  async lockReceiptForUpdate(
    db: SqlQueryable,
    receiptId: string,
  ): Promise<Receipt | null> {
    const result = await db.query<ReceiptRow>(
      `SELECT * FROM receipts WHERE id = $1 FOR UPDATE`,
      [receiptId],
    );
    return result.rows.length > 0 ? mapReceipt(result.rows[0]!) : null;
  }

  async transitionReceiptStatus(
    db: SqlQueryable,
    id: string,
    newStatus: ReceiptStatus,
    expectedVersion: number,
    extra?: {
      approvedBy?: string | undefined;
      approvedAt?: string | undefined;
      approvalReason?: string | null | undefined;
      cancelReason?: string | undefined;
      completedAt?: string | undefined;
      completionIdempotencyKey?: string | undefined;
      hasDiscrepancies?: boolean | undefined;
    },
  ): Promise<Receipt> {
    const sets: string[] = [`status = $1`, `version = version + 1`, `updated_at = NOW()`];
    const params: unknown[] = [newStatus];
    let idx = 2;

    if (extra?.approvedBy) { sets.push(`approved_by = $${idx++}`); params.push(extra.approvedBy); }
    if (extra?.approvedAt) { sets.push(`approved_at = $${idx++}`); params.push(extra.approvedAt); }
    if (extra?.approvalReason) { sets.push(`approval_reason = $${idx++}`); params.push(extra.approvalReason); }
    if (extra?.cancelReason) { sets.push(`cancel_reason = $${idx++}`); params.push(extra.cancelReason); }
    if (extra?.completedAt) { sets.push(`completed_at = $${idx++}`); params.push(extra.completedAt); }
    if (extra?.completionIdempotencyKey) { sets.push(`completion_idempotency_key = $${idx++}`); params.push(extra.completionIdempotencyKey); }
    if (extra?.hasDiscrepancies !== undefined) { sets.push(`has_discrepancies = $${idx++}`); params.push(extra.hasDiscrepancies); }

    const result = await db.query<ReceiptRow>(
      `UPDATE receipts SET ${sets.join(', ')}
       WHERE id = $${idx++} AND version = $${idx++}
       RETURNING *`,
      [...params, id, expectedVersion],
    );

    if (result.rows.length === 0) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Receipt was modified concurrently. Refresh and retry.',
      });
    }
    return mapReceipt(result.rows[0]!);
  }

  async markReceiptHasDiscrepancies(db: SqlQueryable, receiptId: string): Promise<void> {
    await db.query(
      `UPDATE receipts SET has_discrepancies = true, updated_at = NOW() WHERE id = $1`,
      [receiptId],
    );
  }

  // ── Receipt Lines ─────────────────────────────────────────────────────

  async insertReceiptLine(
    db: SqlQueryable,
    data: {
      receiptId: string;
      inboundLineId: string | null;
      clientId: string;
      productId: string;
      countedUomCode: string;
      uomMultiplierSnapshot: number;
      countedQty: number;
      acceptedQty: number;
      damagedQty: number;
      rejectedQty: number;
      acceptedBaseQty: number;
      damagedBaseQty: number;
      rejectedBaseQty: number;
      idempotencyKey: string | null;
      recordedBy: string;
    },
  ): Promise<ReceiptLine> {
    const id = randomUUID();
    const result = await db.query<ReceiptLineRow>(
      `INSERT INTO receipt_lines (
         id, receipt_id, inbound_line_id, client_id, product_id,
         counted_uom_code, uom_multiplier_snapshot,
         counted_qty, accepted_qty, damaged_qty, rejected_qty,
         accepted_base_qty, damaged_base_qty, rejected_base_qty,
         putaway_handoff_status, idempotency_key, version,
         recorded_by, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'none',$15,1,$16,NOW(),NOW())
       RETURNING *`,
      [
        id,
        data.receiptId,
        data.inboundLineId,
        data.clientId,
        data.productId,
        data.countedUomCode,
        data.uomMultiplierSnapshot,
        data.countedQty,
        data.acceptedQty,
        data.damagedQty,
        data.rejectedQty,
        data.acceptedBaseQty,
        data.damagedBaseQty,
        data.rejectedBaseQty,
        data.idempotencyKey,
        data.recordedBy,
      ],
    );
    return mapReceiptLine(result.rows[0]!);
  }

  async findReceiptLineByIdempotencyKey(
    db: SqlQueryable,
    receiptId: string,
    idempotencyKey: string,
  ): Promise<ReceiptLine | null> {
    const result = await db.query<ReceiptLineRow>(
      `SELECT * FROM receipt_lines WHERE receipt_id = $1 AND idempotency_key = $2`,
      [receiptId, idempotencyKey],
    );
    return result.rows.length > 0 ? mapReceiptLine(result.rows[0]!) : null;
  }

  async updateReceiptLinesPutawayStatus(
    db: SqlQueryable,
    receiptId: string,
    status: PutawayHandoffStatus,
  ): Promise<void> {
    await db.query(
      `UPDATE receipt_lines
       SET putaway_handoff_status = $1, updated_at = NOW()
       WHERE receipt_id = $2 AND accepted_base_qty > 0`,
      [status, receiptId],
    );
  }

  // ── Receipt Line Tracking ─────────────────────────────────────────────

  async insertReceiptLineTracking(
    db: SqlQueryable,
    data: {
      receiptLineId: string;
      productId: string;
      disposition: ReceiptDisposition;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      qtyBase: number;
      shelfLifeOverrideReason: string | null;
    },
  ): Promise<ReceiptLineTracking> {
    const id = randomUUID();
    const result = await db.query<ReceiptLineTrackingRow>(
      `INSERT INTO receipt_line_tracking (
         id, receipt_line_id, product_id, disposition,
         batch_number, serial_number, expiry_date,
         qty_base, shelf_life_override_reason, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
       RETURNING *`,
      [
        id,
        data.receiptLineId,
        data.productId,
        data.disposition,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
        data.qtyBase,
        data.shelfLifeOverrideReason,
      ],
    );
    return mapReceiptLineTracking(result.rows[0]!);
  }

  // ── Receipt Discrepancies ─────────────────────────────────────────────

  async insertReceiptDiscrepancy(
    db: SqlQueryable,
    data: {
      receiptId: string;
      receiptLineId: string | null;
      inboundLineId: string | null;
      discrepancyType: DiscrepancyType;
      expectedBaseQty: number;
      actualBaseQty: number;
      varianceBaseQty: number;
      reason: string;
      createdBy: string;
    },
  ): Promise<ReceiptDiscrepancy> {
    const id = randomUUID();
    const result = await db.query<ReceiptDiscrepancyRow>(
      `INSERT INTO receipt_discrepancies (
         id, receipt_id, receipt_line_id, inbound_line_id,
         discrepancy_type, expected_base_qty, actual_base_qty,
         variance_base_qty, reason, resolution_status,
         created_by, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',$10,NOW())
       RETURNING *`,
      [
        id,
        data.receiptId,
        data.receiptLineId,
        data.inboundLineId,
        data.discrepancyType,
        data.expectedBaseQty,
        data.actualBaseQty,
        data.varianceBaseQty,
        data.reason,
        data.createdBy,
      ],
    );
    return mapReceiptDiscrepancy(result.rows[0]!);
  }

  async getDiscrepancyById(
    db: SqlQueryable,
    discrepancyId: string,
    receiptId: string,
  ): Promise<ReceiptDiscrepancy | null> {
    const result = await db.query<ReceiptDiscrepancyRow>(
      `SELECT * FROM receipt_discrepancies WHERE id = $1 AND receipt_id = $2`,
      [discrepancyId, receiptId],
    );
    return result.rows.length > 0 ? mapReceiptDiscrepancy(result.rows[0]!) : null;
  }

  async getUnapprovedDiscrepancies(
    db: SqlQueryable,
    receiptId: string,
  ): Promise<ReceiptDiscrepancy[]> {
    const result = await db.query<ReceiptDiscrepancyRow>(
      `SELECT * FROM receipt_discrepancies
       WHERE receipt_id = $1 AND resolution_status <> 'approved'`,
      [receiptId],
    );
    return result.rows.map(mapReceiptDiscrepancy);
  }

  async resolveDiscrepancy(
    db: SqlQueryable,
    discrepancyId: string,
    resolution: DiscrepancyResolutionStatus,
    resolvedBy: string,
    resolutionNotes: string | null,
  ): Promise<ReceiptDiscrepancy> {
    const result = await db.query<ReceiptDiscrepancyRow>(
      `UPDATE receipt_discrepancies
       SET resolution_status = $1, resolved_by = $2,
           resolved_at = NOW(), resolution_notes = $3
       WHERE id = $4
       RETURNING *`,
      [resolution, resolvedBy, resolutionNotes, discrepancyId],
    );
    if (result.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Discrepancy not found.' });
    }
    return mapReceiptDiscrepancy(result.rows[0]!);
  }

  // ── Product & Location lookups ─────────────────────────────────────────

  async getProductForReceiving(
    db: SqlQueryable,
    productId: string,
    clientId: string,
  ): Promise<ProductForReceivingRow | null> {
    const result = await db.query<ProductForReceivingRow>(
      `SELECT id, client_id, status, base_uom,
              track_batch, track_serial, track_expiry,
              shelf_life_days, min_remaining_shelf_life_days
       FROM products WHERE id = $1 AND client_id = $2`,
      [productId, clientId],
    );
    return result.rows[0] ?? null;
  }

  async getLocationForReceiving(
    db: SqlQueryable,
    locationId: string,
    warehouseId: string,
  ): Promise<LocationForReceivingRow | null> {
    const result = await db.query<LocationForReceivingRow>(
      `SELECT id, warehouse_id, status, location_type, is_receiving_eligible
       FROM locations WHERE id = $1 AND warehouse_id = $2`,
      [locationId, warehouseId],
    );
    return result.rows[0] ?? null;
  }

  async getProductUom(
    db: SqlQueryable,
    productId: string,
    uomCode: string,
  ): Promise<ProductUomRow | null> {
    const result = await db.query<ProductUomRow>(
      `SELECT product_id, uom_code, base_quantity_multiplier, is_base
       FROM product_uoms WHERE product_id = $1 AND uom_code = $2`,
      [productId, uomCode],
    );
    return result.rows[0] ?? null;
  }

  async isClientAllocationActive(
    db: SqlQueryable,
    clientId: string,
    warehouseId: string,
  ): Promise<boolean> {
    const result = await db.query<{ count: string }>(
      `SELECT COUNT(*) as count
       FROM client_warehouse_allocations cwa
       JOIN warehouses w ON w.id = cwa.warehouse_id
       JOIN clients c ON c.id = cwa.client_id
       WHERE cwa.client_id = $1
         AND cwa.warehouse_id = $2
         AND cwa.is_active = true
         AND w.status = 'active'
         AND c.status IN ('onboarding', 'active')`,
      [clientId, warehouseId],
    );
    return parseInt(result.rows[0]!.count, 10) > 0;
  }

  // ── Audit logs ────────────────────────────────────────────────────────

  async insertAuditLog(
    db: SqlQueryable,
    entry: Omit<AuditLog, 'id' | 'createdAt'>,
  ): Promise<void> {
    await db.query(
      `INSERT INTO audit_logs (
         id, entity_type, entity_id, warehouse_id, action,
         actor_id, actor_role, source_system, request_id,
         previous_value, new_value, reason
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12)`,
      [
        randomUUID(),
        entry.entityType,
        entry.entityId,
        entry.warehouseId,
        entry.action,
        entry.actorId,
        entry.actorRole,
        entry.sourceSystem,
        entry.requestId,
        entry.previousValue ? JSON.stringify(entry.previousValue) : null,
        entry.newValue ? JSON.stringify(entry.newValue) : null,
        entry.reason,
      ],
    );
  }
}
