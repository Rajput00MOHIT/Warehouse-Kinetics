import { randomUUID } from 'node:crypto';
import type {
  DispatchExceptionListQuery,
  DispatchExceptionResolutionAction,
  DispatchExceptionResolutionStatus,
  DispatchExceptionType,
  DispatchLoadListQuery,
  DispatchLoadStatus,
  ShipmentListQuery,
  ShipmentStatus,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export type DbClient = SqlQueryable;

export interface DispatchLoadRow {
  id: string;
  load_number: string;
  warehouse_id: string;
  warehouse_code?: string;
  dispatch_location_id: string | null;
  dispatch_location_code?: string | null;
  status: DispatchLoadStatus;
  carrier_name: string | null;
  service_level: string | null;
  vehicle_number: string | null;
  driver_name: string | null;
  tracking_reference: string | null;
  handover_notes: string | null;
  dispatched_by: string | null;
  dispatched_at: Date | string | null;
  cancelled_by: string | null;
  cancelled_at: Date | string | null;
  cancel_reason: string | null;
  idempotency_key: string | null;
  request_fingerprint: string | null;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface ShipmentRow {
  id: string;
  shipment_number: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_code?: string;
  order_id: string;
  order_number?: string;
  pack_task_id: string;
  load_id: string | null;
  load_number?: string | null;
  dispatch_location_id: string | null;
  dispatch_location_code?: string | null;
  status: ShipmentStatus;
  consignee_name: string | null;
  consignee_phone: string | null;
  consignee_email: string | null;
  delivery_address_line1: string | null;
  delivery_address_line2: string | null;
  delivery_city: string | null;
  delivery_state: string | null;
  delivery_postal_code: string | null;
  delivery_country: string | null;
  carrier_name: string | null;
  service_level: string | null;
  tracking_number: string | null;
  vehicle_number: string | null;
  driver_name: string | null;
  handover_notes: string | null;
  assigned_to: string | null;
  assigned_to_name?: string | null;
  assigned_at: Date | string | null;
  started_at: Date | string | null;
  dispatched_by: string | null;
  dispatched_at: Date | string | null;
  cancelled_by: string | null;
  cancelled_at: Date | string | null;
  cancel_reason: string | null;
  idempotency_key: string | null;
  request_fingerprint: string | null;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface ShipmentPackageRow {
  id: string;
  shipment_id: string;
  package_id: string;
  package_number?: string;
  warehouse_id: string;
  client_id: string;
  lpn_code: string;
  carton_type_code?: string | null;
  weight_kg?: string | number | null;
  is_active: boolean;
  verified_lpn_code: string | null;
  verified_by: string | null;
  verified_at: Date | string | null;
  created_at: Date | string;
}

export interface DispatchExceptionRow {
  id: string;
  shipment_id: string;
  package_id: string | null;
  warehouse_id: string;
  exception_type: DispatchExceptionType;
  reason: string;
  resolution_status: DispatchExceptionResolutionStatus;
  resolution_action: DispatchExceptionResolutionAction | null;
  reported_by: string;
  reported_at: Date | string;
  resolved_by: string | null;
  resolved_at: Date | string | null;
  resolution_notes: string | null;
  created_at: Date | string;
}

export class Wh11Repository {
  async findOrder(
    db: DbClient,
    orderId: string,
  ): Promise<{ id: string; warehouse_id: string; client_id: string; status: string } | null> {
    const res = await db.query<{
      id: string;
      warehouse_id: string;
      client_id: string;
      status: string;
    }>(`SELECT id, warehouse_id, client_id, status FROM outbound_orders WHERE id = $1`, [orderId]);
    return res.rows[0] ?? null;
  }

  async findActiveShipmentByOrderId(db: DbClient, orderId: string): Promise<ShipmentRow | null> {
    const res = await db.query<ShipmentRow>(
      `
      SELECT s.*,
             w.code AS warehouse_code,
             c.code AS client_code,
             o.order_number,
             dl.load_number,
             loc.location_code AS dispatch_location_code,
             u.full_name AS assigned_to_name
      FROM shipments s
      JOIN warehouses w ON w.id = s.warehouse_id
      JOIN clients c ON c.id = s.client_id
      JOIN outbound_orders o ON o.id = s.order_id
      LEFT JOIN dispatch_loads dl ON dl.id = s.load_id
      LEFT JOIN locations loc ON loc.id = s.dispatch_location_id
      LEFT JOIN users u ON u.id = s.assigned_to
      WHERE s.order_id = $1 AND s.status <> 'cancelled'
      `,
      [orderId],
    );
    return res.rows[0] ?? null;
  }

  async findLatestPackTaskForOrder(
    db: DbClient,
    orderId: string,
  ): Promise<{ id: string; status: string } | null> {
    const res = await db.query<{ id: string; status: string }>(
      `
      SELECT id, status
      FROM pack_tasks
      WHERE order_id = $1 AND status <> 'cancelled'
      ORDER BY created_at DESC
      LIMIT 1
      `,
      [orderId],
    );
    return res.rows[0] ?? null;
  }

  async findNonVoidedPackPackagesByTaskId(
    db: DbClient,
    packTaskId: string,
  ): Promise<
    Array<{
      id: string;
      package_number: string;
      lpn_code: string;
      status: string;
      warehouse_id: string;
      client_id: string;
      order_id: string;
    }>
  > {
    const res = await db.query<{
      id: string;
      package_number: string;
      lpn_code: string;
      status: string;
      warehouse_id: string;
      client_id: string;
      order_id: string;
    }>(
      `
      SELECT id, package_number, lpn_code, status, warehouse_id, client_id, order_id
      FROM pack_packages
      WHERE task_id = $1 AND status <> 'voided'
      ORDER BY created_at ASC, id ASC
      `,
      [packTaskId],
    );
    return res.rows;
  }

  async lockPackPackageById(
    db: DbClient,
    packageId: string,
  ): Promise<{
    id: string;
    package_number: string;
    lpn_code: string;
    status: string;
    warehouse_id: string;
    client_id: string;
    order_id: string;
    task_id: string;
  } | null> {
    const res = await db.query<{
      id: string;
      package_number: string;
      lpn_code: string;
      status: string;
      warehouse_id: string;
      client_id: string;
      order_id: string;
      task_id: string;
    }>(
      `
      SELECT id, package_number, lpn_code, status, warehouse_id, client_id, order_id, task_id
      FROM pack_packages
      WHERE id = $1
      FOR UPDATE
      `,
      [packageId],
    );
    return res.rows[0] ?? null;
  }

  async findDispatchEligibleLocation(
    db: DbClient,
    locationId: string,
    warehouseId: string,
  ): Promise<{ id: string; status: string; is_dispatch_eligible: boolean } | null> {
    const res = await db.query<{
      id: string;
      status: string;
      is_dispatch_eligible: boolean;
    }>(
      `
      SELECT id, status, is_dispatch_eligible
      FROM locations
      WHERE id = $1 AND warehouse_id = $2
      `,
      [locationId, warehouseId],
    );
    return res.rows[0] ?? null;
  }

  async findShipmentById(db: DbClient, shipmentId: string): Promise<ShipmentRow | null> {
    const res = await db.query<ShipmentRow>(
      `
      SELECT s.*,
             w.code AS warehouse_code,
             c.code AS client_code,
             o.order_number,
             dl.load_number,
             loc.location_code AS dispatch_location_code,
             u.full_name AS assigned_to_name
      FROM shipments s
      JOIN warehouses w ON w.id = s.warehouse_id
      JOIN clients c ON c.id = s.client_id
      JOIN outbound_orders o ON o.id = s.order_id
      LEFT JOIN dispatch_loads dl ON dl.id = s.load_id
      LEFT JOIN locations loc ON loc.id = s.dispatch_location_id
      LEFT JOIN users u ON u.id = s.assigned_to
      WHERE s.id = $1
      `,
      [shipmentId],
    );
    return res.rows[0] ?? null;
  }

  async lockShipmentById(db: DbClient, shipmentId: string): Promise<ShipmentRow | null> {
    const res = await db.query<ShipmentRow>(`SELECT * FROM shipments WHERE id = $1 FOR UPDATE`, [
      shipmentId,
    ]);
    return res.rows[0] ?? null;
  }

  async findShipmentByIdempotencyKey(
    db: DbClient,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<ShipmentRow | null> {
    const res = await db.query<ShipmentRow>(
      `SELECT * FROM shipments WHERE warehouse_id = $1 AND idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }

  async insertShipment(
    db: DbClient,
    input: {
      shipmentNumber: string;
      warehouseId: string;
      clientId: string;
      orderId: string;
      packTaskId: string;
      loadId: string | null;
      dispatchLocationId: string | null;
      consigneeName: string | null;
      consigneePhone: string | null;
      consigneeEmail: string | null;
      deliveryAddressLine1: string | null;
      deliveryAddressLine2: string | null;
      deliveryCity: string | null;
      deliveryState: string | null;
      deliveryPostalCode: string | null;
      deliveryCountry: string | null;
      carrierName: string | null;
      serviceLevel: string | null;
      trackingNumber: string | null;
      vehicleNumber: string | null;
      driverName: string | null;
      createdBy: string;
    },
  ): Promise<ShipmentRow> {
    const id = randomUUID();
    const res = await db.query<ShipmentRow>(
      `
      INSERT INTO shipments (
        id, shipment_number, warehouse_id, client_id, order_id, pack_task_id,
        load_id, dispatch_location_id, status,
        consignee_name, consignee_phone, consignee_email,
        delivery_address_line1, delivery_address_line2, delivery_city,
        delivery_state, delivery_postal_code, delivery_country,
        carrier_name, service_level, tracking_number, vehicle_number, driver_name,
        created_by
      )
      VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, 'staged',
        $9, $10, $11,
        $12, $13, $14,
        $15, $16, $17,
        $18, $19, $20, $21, $22,
        $23
      )
      RETURNING *
      `,
      [
        id,
        input.shipmentNumber,
        input.warehouseId,
        input.clientId,
        input.orderId,
        input.packTaskId,
        input.loadId,
        input.dispatchLocationId,
        input.consigneeName,
        input.consigneePhone,
        input.consigneeEmail,
        input.deliveryAddressLine1,
        input.deliveryAddressLine2,
        input.deliveryCity,
        input.deliveryState,
        input.deliveryPostalCode,
        input.deliveryCountry,
        input.carrierName,
        input.serviceLevel,
        input.trackingNumber,
        input.vehicleNumber,
        input.driverName,
        input.createdBy,
      ],
    );
    return res.rows[0]!;
  }

  async listShipmentPackages(db: DbClient, shipmentId: string): Promise<ShipmentPackageRow[]> {
    const res = await db.query<ShipmentPackageRow>(
      `
      SELECT sp.*,
             pp.package_number,
             pp.carton_type_code,
             pp.weight_kg
      FROM shipment_packages sp
      JOIN pack_packages pp ON pp.id = sp.package_id
      WHERE sp.shipment_id = $1
      ORDER BY sp.created_at ASC, sp.id ASC
      `,
      [shipmentId],
    );
    return res.rows;
  }

  async findActiveShipmentPackageByPackageId(
    db: DbClient,
    packageId: string,
  ): Promise<ShipmentPackageRow | null> {
    const res = await db.query<ShipmentPackageRow>(
      `SELECT * FROM shipment_packages WHERE package_id = $1 AND is_active = true`,
      [packageId],
    );
    return res.rows[0] ?? null;
  }

  async lockActiveShipmentPackage(
    db: DbClient,
    shipmentId: string,
    packageId: string,
  ): Promise<ShipmentPackageRow | null> {
    const res = await db.query<ShipmentPackageRow>(
      `
      SELECT *
      FROM shipment_packages
      WHERE shipment_id = $1 AND package_id = $2 AND is_active = true
      FOR UPDATE
      `,
      [shipmentId, packageId],
    );
    return res.rows[0] ?? null;
  }

  async insertShipmentPackage(
    db: DbClient,
    input: {
      shipmentId: string;
      packageId: string;
      warehouseId: string;
      clientId: string;
      lpnCode: string;
    },
  ): Promise<ShipmentPackageRow> {
    const id = randomUUID();
    const res = await db.query<ShipmentPackageRow>(
      `
      INSERT INTO shipment_packages (id, shipment_id, package_id, warehouse_id, client_id, lpn_code, is_active)
      VALUES ($1, $2, $3, $4, $5, $6, true)
      RETURNING *
      `,
      [id, input.shipmentId, input.packageId, input.warehouseId, input.clientId, input.lpnCode],
    );
    return res.rows[0]!;
  }

  async listShipments(
    db: DbClient,
    warehouseIds: string[] | undefined,
    query: ShipmentListQuery,
  ): Promise<{ rows: ShipmentRow[]; total: number }> {
    const conds: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (warehouseIds) {
      conds.push(`s.warehouse_id = ANY($${idx++}::uuid[])`);
      params.push(warehouseIds);
    }
    if (query.status) {
      conds.push(`s.status = $${idx++}`);
      params.push(query.status);
    }
    if (query.orderId) {
      conds.push(`s.order_id = $${idx++}`);
      params.push(query.orderId);
    }
    if (query.loadId) {
      conds.push(`s.load_id = $${idx++}`);
      params.push(query.loadId);
    }
    if (query.assignedTo) {
      conds.push(`s.assigned_to = $${idx++}`);
      params.push(query.assignedTo);
    }

    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM shipments s ${where}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const rowsRes = await db.query<ShipmentRow>(
      `
      SELECT s.*,
             w.code AS warehouse_code,
             c.code AS client_code,
             o.order_number,
             dl.load_number,
             loc.location_code AS dispatch_location_code,
             u.full_name AS assigned_to_name
      FROM shipments s
      JOIN warehouses w ON w.id = s.warehouse_id
      JOIN clients c ON c.id = s.client_id
      JOIN outbound_orders o ON o.id = s.order_id
      LEFT JOIN dispatch_loads dl ON dl.id = s.load_id
      LEFT JOIN locations loc ON loc.id = s.dispatch_location_id
      LEFT JOIN users u ON u.id = s.assigned_to
      ${where}
      ORDER BY s.created_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
      `,
      [...params, pageSize, offset],
    );
    return { rows: rowsRes.rows, total };
  }

  async findLoadById(db: DbClient, loadId: string): Promise<DispatchLoadRow | null> {
    const res = await db.query<DispatchLoadRow>(
      `
      SELECT dl.*,
             w.code AS warehouse_code,
             loc.location_code AS dispatch_location_code
      FROM dispatch_loads dl
      JOIN warehouses w ON w.id = dl.warehouse_id
      LEFT JOIN locations loc ON loc.id = dl.dispatch_location_id
      WHERE dl.id = $1
      `,
      [loadId],
    );
    return res.rows[0] ?? null;
  }

  async lockLoadById(db: DbClient, loadId: string): Promise<DispatchLoadRow | null> {
    const res = await db.query<DispatchLoadRow>(
      `SELECT * FROM dispatch_loads WHERE id = $1 FOR UPDATE`,
      [loadId],
    );
    return res.rows[0] ?? null;
  }

  async findLoadByIdempotencyKey(
    db: DbClient,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<DispatchLoadRow | null> {
    const res = await db.query<DispatchLoadRow>(
      `SELECT * FROM dispatch_loads WHERE warehouse_id = $1 AND idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }

  async insertLoad(
    db: DbClient,
    input: {
      loadNumber: string;
      warehouseId: string;
      dispatchLocationId: string | null;
      carrierName: string | null;
      serviceLevel: string | null;
      vehicleNumber: string | null;
      driverName: string | null;
      trackingReference: string | null;
      handoverNotes: string | null;
      createdBy: string;
    },
  ): Promise<DispatchLoadRow> {
    const id = randomUUID();
    const res = await db.query<DispatchLoadRow>(
      `
      INSERT INTO dispatch_loads (
        id, load_number, warehouse_id, dispatch_location_id, status,
        carrier_name, service_level, vehicle_number, driver_name, tracking_reference,
        handover_notes, created_by
      )
      VALUES ($1, $2, $3, $4, 'draft', $5, $6, $7, $8, $9, $10, $11)
      RETURNING *
      `,
      [
        id,
        input.loadNumber,
        input.warehouseId,
        input.dispatchLocationId,
        input.carrierName,
        input.serviceLevel,
        input.vehicleNumber,
        input.driverName,
        input.trackingReference,
        input.handoverNotes,
        input.createdBy,
      ],
    );
    return res.rows[0]!;
  }

  async listLoads(
    db: DbClient,
    warehouseIds: string[] | undefined,
    query: DispatchLoadListQuery,
  ): Promise<{ rows: DispatchLoadRow[]; total: number }> {
    const conds: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (warehouseIds) {
      conds.push(`dl.warehouse_id = ANY($${idx++}::uuid[])`);
      params.push(warehouseIds);
    }
    if (query.status) {
      conds.push(`dl.status = $${idx++}`);
      params.push(query.status);
    }

    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM dispatch_loads dl ${where}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const rowsRes = await db.query<DispatchLoadRow>(
      `
      SELECT dl.*,
             w.code AS warehouse_code,
             loc.location_code AS dispatch_location_code
      FROM dispatch_loads dl
      JOIN warehouses w ON w.id = dl.warehouse_id
      LEFT JOIN locations loc ON loc.id = dl.dispatch_location_id
      ${where}
      ORDER BY dl.created_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
      `,
      [...params, pageSize, offset],
    );
    return { rows: rowsRes.rows, total };
  }

  async listShipmentsByLoadId(db: DbClient, loadId: string): Promise<ShipmentRow[]> {
    const res = await db.query<ShipmentRow>(
      `
      SELECT s.*,
             w.code AS warehouse_code,
             c.code AS client_code,
             o.order_number,
             dl.load_number,
             loc.location_code AS dispatch_location_code,
             u.full_name AS assigned_to_name
      FROM shipments s
      JOIN warehouses w ON w.id = s.warehouse_id
      JOIN clients c ON c.id = s.client_id
      JOIN outbound_orders o ON o.id = s.order_id
      LEFT JOIN dispatch_loads dl ON dl.id = s.load_id
      LEFT JOIN locations loc ON loc.id = s.dispatch_location_id
      LEFT JOIN users u ON u.id = s.assigned_to
      WHERE s.load_id = $1
      ORDER BY s.created_at ASC
      `,
      [loadId],
    );
    return res.rows;
  }

  async lockShipmentsByLoadId(db: DbClient, loadId: string): Promise<ShipmentRow[]> {
    const res = await db.query<ShipmentRow>(
      `SELECT * FROM shipments WHERE load_id = $1 AND status <> 'cancelled' FOR UPDATE`,
      [loadId],
    );
    return res.rows;
  }

  async listExceptions(
    db: DbClient,
    warehouseIds: string[] | undefined,
    query: DispatchExceptionListQuery,
  ): Promise<{ rows: DispatchExceptionRow[]; total: number }> {
    const conds: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (warehouseIds) {
      conds.push(`dx.warehouse_id = ANY($${idx++}::uuid[])`);
      params.push(warehouseIds);
    }
    if (query.shipmentId) {
      conds.push(`dx.shipment_id = $${idx++}`);
      params.push(query.shipmentId);
    }
    if (query.resolutionStatus) {
      conds.push(`dx.resolution_status = $${idx++}`);
      params.push(query.resolutionStatus);
    }

    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM dispatch_exceptions dx ${where}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const rowsRes = await db.query<DispatchExceptionRow>(
      `
      SELECT dx.*
      FROM dispatch_exceptions dx
      ${where}
      ORDER BY dx.created_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
      `,
      [...params, pageSize, offset],
    );
    return { rows: rowsRes.rows, total };
  }

  async lockExceptionById(db: DbClient, exceptionId: string): Promise<DispatchExceptionRow | null> {
    const res = await db.query<DispatchExceptionRow>(
      `SELECT * FROM dispatch_exceptions WHERE id = $1 FOR UPDATE`,
      [exceptionId],
    );
    return res.rows[0] ?? null;
  }

  async insertException(
    db: DbClient,
    input: {
      shipmentId: string;
      packageId: string | null;
      warehouseId: string;
      exceptionType: DispatchExceptionType;
      reason: string;
      reportedBy: string;
    },
  ): Promise<DispatchExceptionRow> {
    const id = randomUUID();
    const res = await db.query<DispatchExceptionRow>(
      `
      INSERT INTO dispatch_exceptions (
        id, shipment_id, package_id, warehouse_id, exception_type, reason, resolution_status, reported_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, 'open', $7)
      RETURNING *
      `,
      [
        id,
        input.shipmentId,
        input.packageId,
        input.warehouseId,
        input.exceptionType,
        input.reason,
        input.reportedBy,
      ],
    );
    return res.rows[0]!;
  }

  async isEligibleDispatchOperator(
    db: DbClient,
    userId: string,
    warehouseId: string,
  ): Promise<boolean> {
    const res = await db.query<{ ok: number }>(
      `
      SELECT 1 AS ok
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN user_warehouse_scopes uws
        ON uws.user_id = u.id AND uws.warehouse_id = $2
      WHERE u.id = $1
        AND u.is_active = true
        AND ur.role IN ('warehouse_admin', 'warehouse_manager', 'operations_supervisor', 'inventory_controller', 'picking_operator')
        AND (u.has_global_warehouse_access = true OR uws.warehouse_id IS NOT NULL)
      LIMIT 1
      `,
      [userId, warehouseId],
    );
    return res.rows.length > 0;
  }

  async listDispatchOperators(
    db: DbClient,
    warehouseId: string,
  ): Promise<Array<{ id: string; fullName: string; email: string }>> {
    const res = await db.query<{ id: string; full_name: string; email: string }>(
      `
      SELECT DISTINCT u.id, u.full_name, u.email
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN user_warehouse_scopes uws
        ON uws.user_id = u.id AND uws.warehouse_id = $1
      WHERE u.is_active = true
        AND ur.role IN ('warehouse_admin', 'warehouse_manager', 'operations_supervisor', 'inventory_controller', 'picking_operator')
        AND (u.has_global_warehouse_access = true OR uws.warehouse_id IS NOT NULL)
      ORDER BY u.full_name ASC
      `,
      [warehouseId],
    );
    return res.rows.map((r) => ({ id: r.id, fullName: r.full_name, email: r.email }));
  }
}
