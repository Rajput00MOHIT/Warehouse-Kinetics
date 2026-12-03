import { randomUUID } from 'node:crypto';
import type {
  ClientPortalRole,
  PortalBillingStatement,
  PortalClientOrg,
  PortalContractSummary,
  PortalDamageItem,
  PortalDashboardSummary,
  PortalDocumentItem,
  PortalInventoryItem,
  PortalMembership,
  PortalMovementItem,
  PortalNotification,
  PortalOrderSummary,
  PortalProductItem,
  PortalReceivingItem,
  PortalReportSummary,
  PortalReturnItem,
  PortalRmaEvidence,
  PortalShipmentItem,
  PortalWarehouseAllocation,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function toIsoNullable(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  return toIso(val);
}

export class PortalRepository {
  public async listClientOrgsByIds(
    db: SqlQueryable,
    clientIds: string[],
    userId?: string,
  ): Promise<PortalClientOrg[]> {
    if (clientIds.length === 0) return [];
    const res = await db.query<{
      id: string;
      code: string;
      legal_name: string;
      display_name: string;
      status: string;
      billing_email: string;
      billing_address: string;
      currency: string;
      client_role: ClientPortalRole | null;
    }>(
      `SELECT c.id, c.code, c.legal_name, c.display_name, c.status,
              c.billing_email, c.billing_address, c.currency,
              ucs.client_role
       FROM clients c
       LEFT JOIN user_client_scopes ucs
         ON ucs.client_id = c.id AND ucs.user_id = $2 AND ucs.is_active = true
       WHERE c.id = ANY($1::uuid[])
       ORDER BY c.display_name ASC`,
      [clientIds, userId ?? null],
    );
    return res.rows.map((r) => ({
      id: r.id,
      code: r.code,
      legalName: r.legal_name,
      displayName: r.display_name,
      status: r.status,
      billingEmail: r.billing_email,
      billingAddress: r.billing_address,
      currency: r.currency,
      ...(r.client_role ? { clientRole: r.client_role } : {}),
    }));
  }

  public async listAllActiveClientIds(db: SqlQueryable): Promise<string[]> {
    const res = await db.query<{ id: string }>(
      `SELECT id FROM clients WHERE status IN ('onboarding', 'active') ORDER BY display_name ASC`,
    );
    return res.rows.map((r) => r.id);
  }

  public async listAllocatedWarehouses(
    db: SqlQueryable,
    clientIds: string[],
  ): Promise<PortalWarehouseAllocation[]> {
    if (clientIds.length === 0) return [];
    const res = await db.query<{
      warehouse_id: string;
      warehouse_code: string;
      warehouse_name: string;
      city: string | null;
      country: string | null;
      ownership_rule: string;
      is_active: boolean;
    }>(
      `SELECT DISTINCT cwa.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
              w.city, w.country, cwa.ownership_rule, cwa.is_active
       FROM client_warehouse_allocations cwa
       JOIN warehouses w ON w.id = cwa.warehouse_id
       WHERE cwa.client_id = ANY($1::uuid[]) AND cwa.is_active = true
       ORDER BY w.code ASC`,
      [clientIds],
    );
    return res.rows.map((r) => ({
      warehouseId: r.warehouse_id,
      warehouseCode: r.warehouse_code,
      warehouseName: r.warehouse_name,
      city: r.city,
      country: r.country,
      ownershipRule: r.ownership_rule,
      isActive: r.is_active,
    }));
  }

  public async hasClientWarehouseAllocation(
    db: SqlQueryable,
    clientId: string,
    warehouseId: string,
  ): Promise<boolean> {
    const res = await db.query<{ ok: number }>(
      `SELECT 1 AS ok
       FROM client_warehouse_allocations
       WHERE client_id = $1 AND warehouse_id = $2 AND is_active = true
       LIMIT 1`,
      [clientId, warehouseId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  public async getUserClientRole(
    db: SqlQueryable,
    userId: string,
    clientId: string,
  ): Promise<ClientPortalRole | null> {
    const res = await db.query<{ client_role: ClientPortalRole }>(
      `SELECT client_role
       FROM user_client_scopes
       WHERE user_id = $1 AND client_id = $2 AND is_active = true
       LIMIT 1`,
      [userId, clientId],
    );
    return res.rows[0]?.client_role ?? null;
  }

  public async getDashboardSummary(
    db: SqlQueryable,
    clientIds: string[],
    singleClientId: string | null,
    userId: string,
  ): Promise<PortalDashboardSummary> {
    if (clientIds.length === 0) {
      return {
        clientId: singleClientId,
        allocatedWarehousesCount: 0,
        activeSkusCount: 0,
        availableUnitsTotal: 0,
        quarantinedUnitsTotal: 0,
        openOrdersCount: 0,
        inProgressReceivingCount: 0,
        dispatchedShipmentsCount: 0,
        openReturnsCount: 0,
        openDamageIncidentsCount: 0,
        finalizedStatementsCount: 0,
        unreadNotificationsCount: 0,
      };
    }

    const [wh, skus, inv, ord, rcv, shp, rma, dmg, bil, notif] = await Promise.all([
      db.query<{ cnt: string }>(
        `SELECT COUNT(DISTINCT warehouse_id)::text AS cnt
         FROM client_warehouse_allocations
         WHERE client_id = ANY($1::uuid[]) AND is_active = true`,
        [clientIds],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM products
         WHERE client_id = ANY($1::uuid[]) AND status = 'active'`,
        [clientIds],
      ),
      db.query<{ avail: string; quar: string }>(
        `SELECT
           COALESCE(SUM(CASE WHEN stock_state = 'available' THEN on_hand_qty_base - reserved_qty_base ELSE 0 END), 0)::text AS avail,
           COALESCE(SUM(CASE WHEN stock_state = 'quarantined' THEN on_hand_qty_base ELSE 0 END), 0)::text AS quar
         FROM inventory_balances
         WHERE client_id = ANY($1::uuid[])`,
        [clientIds],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM outbound_orders
         WHERE client_id = ANY($1::uuid[]) AND status NOT IN ('dispatched', 'cancelled')`,
        [clientIds],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM inbound_orders
         WHERE client_id = ANY($1::uuid[]) AND status NOT IN ('completed', 'cancelled')`,
        [clientIds],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM shipments
         WHERE client_id = ANY($1::uuid[]) AND status = 'dispatched'`,
        [clientIds],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM rma_requests
         WHERE client_id = ANY($1::uuid[]) AND status NOT IN ('completed', 'cancelled')`,
        [clientIds],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM damage_incidents
         WHERE client_id = ANY($1::uuid[]) AND status NOT IN ('completed', 'cancelled')`,
        [clientIds],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM billing_statements
         WHERE client_id = ANY($1::uuid[]) AND status = 'finalized'`,
        [clientIds],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM client_notifications
         WHERE client_id = ANY($1::uuid[])
           AND (user_id IS NULL OR user_id = $2)
           AND is_read = false`,
        [clientIds, userId],
      ),
    ]);

    return {
      clientId: singleClientId,
      allocatedWarehousesCount: Number(wh.rows[0]?.cnt ?? 0),
      activeSkusCount: Number(skus.rows[0]?.cnt ?? 0),
      availableUnitsTotal: Number(inv.rows[0]?.avail ?? 0),
      quarantinedUnitsTotal: Number(inv.rows[0]?.quar ?? 0),
      openOrdersCount: Number(ord.rows[0]?.cnt ?? 0),
      inProgressReceivingCount: Number(rcv.rows[0]?.cnt ?? 0),
      dispatchedShipmentsCount: Number(shp.rows[0]?.cnt ?? 0),
      openReturnsCount: Number(rma.rows[0]?.cnt ?? 0),
      openDamageIncidentsCount: Number(dmg.rows[0]?.cnt ?? 0),
      finalizedStatementsCount: Number(bil.rows[0]?.cnt ?? 0),
      unreadNotificationsCount: Number(notif.rows[0]?.cnt ?? 0),
    };
  }

  public async listInventory(
    db: SqlQueryable,
    clientIds: string[],
    opts: {
      warehouseId?: string;
      stockState?: string;
      search?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<{ items: PortalInventoryItem[]; totalItems: number }> {
    if (clientIds.length === 0) return { items: [], totalItems: 0 };
    const params: unknown[] = [clientIds];
    const conds: string[] = ['ib.client_id = ANY($1::uuid[])', 'ib.on_hand_qty_base > 0'];

    if (opts.warehouseId) {
      params.push(opts.warehouseId);
      conds.push(`ib.warehouse_id = $${params.length}`);
    }
    if (opts.stockState) {
      params.push(opts.stockState);
      conds.push(`ib.stock_state = $${params.length}`);
    }
    if (opts.search) {
      params.push(`%${opts.search}%`);
      const idx = params.length;
      conds.push(`(p.sku_code ILIKE $${idx} OR p.name ILIKE $${idx} OR l.location_code ILIKE $${idx})`);
    }

    const whereClause = conds.join(' AND ');
    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM inventory_balances ib
       JOIN products p ON p.id = ib.product_id
       JOIN locations l ON l.id = ib.location_id
       WHERE ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const dataRes = await db.query<{
      id: string;
      warehouse_id: string;
      warehouse_code: string;
      warehouse_name: string;
      client_id: string;
      client_code: string;
      product_id: string;
      sku_code: string;
      product_name: string;
      base_uom: string;
      location_code: string;
      stock_state: string;
      batch_number: string | null;
      serial_number: string | null;
      expiry_date: Date | string | null;
      on_hand_qty_base: string;
      reserved_qty_base: string;
    }>(
      `SELECT ib.id, ib.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
              ib.client_id, c.code AS client_code, ib.product_id, p.sku_code, p.name AS product_name,
              p.base_uom, l.location_code, ib.stock_state, ib.batch_number, ib.serial_number,
              ib.expiry_date, ib.on_hand_qty_base::text, ib.reserved_qty_base::text
       FROM inventory_balances ib
       JOIN warehouses w ON w.id = ib.warehouse_id
       JOIN clients c ON c.id = ib.client_id
       JOIN products p ON p.id = ib.product_id
       JOIN locations l ON l.id = ib.location_id
       WHERE ${whereClause}
       ORDER BY p.sku_code ASC, w.code ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: dataRes.rows.map((r) => {
        const onHand = Number(r.on_hand_qty_base);
        const reserved = Number(r.reserved_qty_base);
        return {
          balanceId: r.id,
          warehouseId: r.warehouse_id,
          warehouseCode: r.warehouse_code,
          warehouseName: r.warehouse_name,
          clientId: r.client_id,
          clientCode: r.client_code,
          productId: r.product_id,
          skuCode: r.sku_code,
          productName: r.product_name,
          baseUom: r.base_uom,
          locationCode: r.location_code,
          stockState: r.stock_state,
          batchNumber: r.batch_number,
          serialNumber: r.serial_number,
          expiryDate: r.expiry_date ? toIso(r.expiry_date).slice(0, 10) : null,
          onHandBaseQty: onHand,
          reservedBaseQty: reserved,
          availableBaseQty: Math.max(0, onHand - reserved),
        };
      }),
    };
  }

  public async listProducts(
    db: SqlQueryable,
    clientIds: string[],
    opts: { search?: string; page: number; pageSize: number },
  ): Promise<{ items: PortalProductItem[]; totalItems: number }> {
    if (clientIds.length === 0) return { items: [], totalItems: 0 };
    const params: unknown[] = [clientIds];
    const conds: string[] = ['p.client_id = ANY($1::uuid[])'];

    if (opts.search) {
      params.push(`%${opts.search}%`);
      const idx = params.length;
      conds.push(`(p.sku_code ILIKE $${idx} OR p.name ILIKE $${idx})`);
    }
    const whereClause = conds.join(' AND ');

    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM products p WHERE ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const res = await db.query<{
      id: string;
      client_id: string;
      sku_code: string;
      name: string;
      status: string;
      base_uom: string;
      category: string | null;
      primary_image_url: string | null;
      track_batch: boolean;
      track_serial: boolean;
      track_expiry: boolean;
    }>(
      `SELECT p.id, p.client_id, p.sku_code, p.name, p.status, p.base_uom, p.category,
              pm.url AS primary_image_url,
              p.track_batch, p.track_serial, p.track_expiry
       FROM products p
       LEFT JOIN product_media pm
         ON pm.product_id = p.id AND pm.is_primary = true AND pm.media_type = 'image'
       WHERE ${whereClause}
       ORDER BY p.sku_code ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: res.rows.map((r) => ({
        id: r.id,
        clientId: r.client_id,
        skuCode: r.sku_code,
        name: r.name,
        status: r.status,
        baseUom: r.base_uom,
        category: r.category,
        primaryImageUrl: r.primary_image_url,
        trackBatch: r.track_batch,
        trackSerial: r.track_serial,
        trackExpiry: r.track_expiry,
      })),
    };
  }

  public async listOrders(
    db: SqlQueryable,
    clientIds: string[],
    opts: { warehouseId?: string; status?: string; search?: string; page: number; pageSize: number },
  ): Promise<{ items: PortalOrderSummary[]; totalItems: number }> {
    if (clientIds.length === 0) return { items: [], totalItems: 0 };
    const params: unknown[] = [clientIds];
    const conds: string[] = ['o.client_id = ANY($1::uuid[])'];

    if (opts.warehouseId) {
      params.push(opts.warehouseId);
      conds.push(`o.warehouse_id = $${params.length}`);
    }
    if (opts.status) {
      params.push(opts.status);
      conds.push(`o.status = $${params.length}`);
    }
    if (opts.search) {
      params.push(`%${opts.search}%`);
      const idx = params.length;
      conds.push(`(o.order_number ILIKE $${idx} OR o.order_reference ILIKE $${idx})`);
    }
    const whereClause = conds.join(' AND ');

    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM outbound_orders o WHERE ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const res = await db.query<{
      id: string;
      order_number: string;
      order_reference: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      client_code: string;
      status: string;
      priority: string;
      line_count: string;
      total_ordered_base_qty: string;
      total_allocated_base_qty: string;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT o.id, o.order_number, o.order_reference, o.warehouse_id, w.code AS warehouse_code,
              o.client_id, c.code AS client_code, o.status, o.priority,
              COUNT(l.id)::text AS line_count,
              COALESCE(SUM(l.ordered_base_qty), 0)::text AS total_ordered_base_qty,
              COALESCE(SUM(l.allocated_base_qty), 0)::text AS total_allocated_base_qty,
              o.created_at, o.updated_at
       FROM outbound_orders o
       JOIN warehouses w ON w.id = o.warehouse_id
       JOIN clients c ON c.id = o.client_id
       LEFT JOIN outbound_order_lines l ON l.order_id = o.id
       WHERE ${whereClause}
       GROUP BY o.id, w.code, c.code
       ORDER BY o.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: res.rows.map((r) => ({
        id: r.id,
        orderNumber: r.order_number,
        orderReference: r.order_reference,
        warehouseId: r.warehouse_id,
        warehouseCode: r.warehouse_code,
        clientId: r.client_id,
        clientCode: r.client_code,
        status: r.status,
        priority: r.priority,
        lineCount: Number(r.line_count),
        totalOrderedBaseQty: Number(r.total_ordered_base_qty),
        totalAllocatedBaseQty: Number(r.total_allocated_base_qty),
        createdAt: toIso(r.created_at),
        updatedAt: toIso(r.updated_at),
      })),
    };
  }

  public async listReceiving(
    db: SqlQueryable,
    clientIds: string[],
    opts: { warehouseId?: string; status?: string; search?: string; page: number; pageSize: number },
  ): Promise<{ items: PortalReceivingItem[]; totalItems: number }> {
    if (clientIds.length === 0) return { items: [], totalItems: 0 };
    const params: unknown[] = [clientIds];
    const conds: string[] = ['io.client_id = ANY($1::uuid[])'];

    if (opts.warehouseId) {
      params.push(opts.warehouseId);
      conds.push(`io.warehouse_id = $${params.length}`);
    }
    if (opts.status) {
      params.push(opts.status);
      conds.push(`io.status = $${params.length}`);
    }
    if (opts.search) {
      params.push(`%${opts.search}%`);
      const idx = params.length;
      conds.push(`(io.inbound_number ILIKE $${idx} OR io.reference_number ILIKE $${idx})`);
    }
    const whereClause = conds.join(' AND ');

    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM inbound_orders io WHERE ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const res = await db.query<{
      id: string;
      inbound_number: string;
      reference_number: string | null;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      status: string;
      expected_arrival_at: Date | string | null;
      line_count: string;
      total_expected_qty: string;
      total_received_qty: string;
      created_at: Date | string;
    }>(
      `SELECT io.id, io.inbound_number, io.reference_number, io.warehouse_id, w.code AS warehouse_code,
              io.client_id, io.status, io.expected_arrival_at,
              COUNT(il.id)::text AS line_count,
              COALESCE(SUM(il.expected_base_qty), 0)::text AS total_expected_qty,
              COALESCE(SUM(il.received_accepted_base_qty + il.received_damaged_base_qty), 0)::text AS total_received_qty,
              io.created_at
       FROM inbound_orders io
       JOIN warehouses w ON w.id = io.warehouse_id
       LEFT JOIN inbound_lines il ON il.inbound_order_id = io.id
       WHERE ${whereClause}
       GROUP BY io.id, w.code
       ORDER BY io.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: res.rows.map((r) => ({
        id: r.id,
        asnNumber: r.inbound_number,
        referenceNumber: r.reference_number,
        warehouseId: r.warehouse_id,
        warehouseCode: r.warehouse_code,
        clientId: r.client_id,
        status: r.status,
        expectedArrivalDate: toIsoNullable(r.expected_arrival_at),
        lineCount: Number(r.line_count),
        totalExpectedQty: Number(r.total_expected_qty),
        totalReceivedQty: Number(r.total_received_qty),
        createdAt: toIso(r.created_at),
      })),
    };
  }

  public async listShipments(
    db: SqlQueryable,
    clientIds: string[],
    opts: { warehouseId?: string; status?: string; search?: string; page: number; pageSize: number },
  ): Promise<{ items: PortalShipmentItem[]; totalItems: number }> {
    if (clientIds.length === 0) return { items: [], totalItems: 0 };
    const params: unknown[] = [clientIds];
    const conds: string[] = ['s.client_id = ANY($1::uuid[])'];

    if (opts.warehouseId) {
      params.push(opts.warehouseId);
      conds.push(`s.warehouse_id = $${params.length}`);
    }
    if (opts.status) {
      params.push(opts.status);
      conds.push(`s.status = $${params.length}`);
    }
    if (opts.search) {
      params.push(`%${opts.search}%`);
      const idx = params.length;
      conds.push(`(s.shipment_number ILIKE $${idx} OR s.tracking_number ILIKE $${idx} OR o.order_number ILIKE $${idx})`);
    }
    const whereClause = conds.join(' AND ');

    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM shipments s
       LEFT JOIN outbound_orders o ON o.id = s.order_id
       WHERE ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const res = await db.query<{
      id: string;
      shipment_number: string;
      order_id: string | null;
      order_number: string | null;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      carrier_name: string | null;
      tracking_number: string | null;
      status: string;
      package_count: string;
      dispatched_at: Date | string | null;
      created_at: Date | string;
    }>(
      `SELECT s.id, s.shipment_number, s.order_id, o.order_number,
              s.warehouse_id, w.code AS warehouse_code, s.client_id,
              s.carrier_name, s.tracking_number, s.status,
              COUNT(pp.id)::text AS package_count,
              s.dispatched_at, s.created_at
       FROM shipments s
       JOIN warehouses w ON w.id = s.warehouse_id
       LEFT JOIN outbound_orders o ON o.id = s.order_id
       LEFT JOIN pack_packages pp ON pp.pack_task_id = s.pack_task_id
       WHERE ${whereClause}
       GROUP BY s.id, o.order_number, w.code
       ORDER BY s.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: res.rows.map((r) => ({
        id: r.id,
        shipmentNumber: r.shipment_number,
        orderId: r.order_id,
        orderNumber: r.order_number,
        warehouseId: r.warehouse_id,
        warehouseCode: r.warehouse_code,
        clientId: r.client_id,
        carrierName: r.carrier_name,
        trackingNumber: r.tracking_number,
        status: r.status,
        packageCount: Number(r.package_count),
        dispatchedAt: toIsoNullable(r.dispatched_at),
        createdAt: toIso(r.created_at),
      })),
    };
  }

  public async listMovements(
    db: SqlQueryable,
    clientIds: string[],
    opts: { warehouseId?: string; search?: string; page: number; pageSize: number },
  ): Promise<{ items: PortalMovementItem[]; totalItems: number }> {
    if (clientIds.length === 0) return { items: [], totalItems: 0 };
    const params: unknown[] = [clientIds];
    const conds: string[] = ['ile.client_id = ANY($1::uuid[])'];

    if (opts.warehouseId) {
      params.push(opts.warehouseId);
      conds.push(`ile.warehouse_id = $${params.length}`);
    }
    if (opts.search) {
      params.push(`%${opts.search}%`);
      const idx = params.length;
      conds.push(`(p.sku_code ILIKE $${idx} OR p.name ILIKE $${idx} OR ile.movement_type ILIKE $${idx})`);
    }
    const whereClause = conds.join(' AND ');

    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM inventory_ledger_entries ile
       JOIN products p ON p.id = ile.product_id
       WHERE ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const res = await db.query<{
      id: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      product_id: string;
      sku_code: string;
      product_name: string;
      location_code: string;
      movement_type: string;
      stock_state: string;
      qty_delta_base: string;
      reason_code: string | null;
      source_module: string;
      created_at: Date | string;
    }>(
      `SELECT ile.id, ile.warehouse_id, w.code AS warehouse_code, ile.client_id,
              ile.product_id, p.sku_code, p.name AS product_name, l.location_code,
              ile.movement_type, ile.stock_state, ile.qty_delta_base::text,
              ile.reason_code, ile.source_module, ile.created_at
       FROM inventory_ledger_entries ile
       JOIN warehouses w ON w.id = ile.warehouse_id
       JOIN products p ON p.id = ile.product_id
       JOIN locations l ON l.id = ile.location_id
       WHERE ${whereClause}
       ORDER BY ile.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: res.rows.map((r) => ({
        id: r.id,
        warehouseId: r.warehouse_id,
        warehouseCode: r.warehouse_code,
        clientId: r.client_id,
        productId: r.product_id,
        skuCode: r.sku_code,
        productName: r.product_name,
        locationCode: r.location_code,
        entryType: r.movement_type,
        stockState: r.stock_state,
        qtyDeltaBase: Number(r.qty_delta_base),
        reasonCode: r.reason_code,
        sourceModule: r.source_module,
        createdAt: toIso(r.created_at),
      })),
    };
  }

  public async listReturns(
    db: SqlQueryable,
    clientIds: string[],
    opts: { warehouseId?: string; status?: string; search?: string; page: number; pageSize: number },
  ): Promise<{ items: PortalReturnItem[]; totalItems: number }> {
    if (clientIds.length === 0) return { items: [], totalItems: 0 };
    const params: unknown[] = [clientIds];
    const conds: string[] = ['rr.client_id = ANY($1::uuid[])'];

    if (opts.warehouseId) {
      params.push(opts.warehouseId);
      conds.push(`rr.warehouse_id = $${params.length}`);
    }
    if (opts.status) {
      params.push(opts.status);
      conds.push(`rr.status = $${params.length}`);
    }
    if (opts.search) {
      params.push(`%${opts.search}%`);
      const idx = params.length;
      conds.push(`(rr.rma_number ILIKE $${idx} OR rr.tracking_number ILIKE $${idx})`);
    }
    const whereClause = conds.join(' AND ');

    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM rma_requests rr WHERE ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const res = await db.query<{
      id: string;
      rma_number: string;
      return_type: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      order_id: string | null;
      order_number: string | null;
      reason_code: string | null;
      total_expected_qty: string;
      total_received_qty: string;
      total_dispositioned_qty: string;
      status: string;
      carrier_name: string | null;
      tracking_number: string | null;
      created_at: Date | string;
    }>(
      `SELECT rr.id, rr.rma_number, rr.return_type, rr.warehouse_id, w.code AS warehouse_code,
              rr.client_id, rr.order_id, o.order_number, rr.reason_code,
              COALESCE(SUM(rl.expected_base_qty), 0)::text AS total_expected_qty,
              COALESCE(SUM(rl.received_base_qty), 0)::text AS total_received_qty,
              COALESCE(SUM(rl.dispositioned_base_qty), 0)::text AS total_dispositioned_qty,
              rr.status, rr.carrier_name, rr.tracking_number, rr.created_at
       FROM rma_requests rr
       JOIN warehouses w ON w.id = rr.warehouse_id
       LEFT JOIN outbound_orders o ON o.id = rr.order_id
       LEFT JOIN rma_lines rl ON rl.rma_id = rr.id
       WHERE ${whereClause}
       GROUP BY rr.id, w.code, o.order_number
       ORDER BY rr.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: res.rows.map((r) => ({
        id: r.id,
        rmaNumber: r.rma_number,
        returnType: r.return_type,
        warehouseId: r.warehouse_id,
        warehouseCode: r.warehouse_code,
        clientId: r.client_id,
        orderId: r.order_id,
        orderNumber: r.order_number,
        reasonCode: r.reason_code,
        totalExpectedQty: Number(r.total_expected_qty),
        totalReceivedQty: Number(r.total_received_qty),
        totalDispositionedQty: Number(r.total_dispositioned_qty),
        status: r.status,
        carrierName: r.carrier_name,
        trackingNumber: r.tracking_number,
        createdAt: toIso(r.created_at),
      })),
    };
  }

  public async listDamageIncidents(
    db: SqlQueryable,
    clientIds: string[],
    opts: { warehouseId?: string; status?: string; search?: string; page: number; pageSize: number },
  ): Promise<{ items: PortalDamageItem[]; totalItems: number }> {
    if (clientIds.length === 0) return { items: [], totalItems: 0 };
    const params: unknown[] = [clientIds];
    const conds: string[] = ['di.client_id = ANY($1::uuid[])'];

    if (opts.warehouseId) {
      params.push(opts.warehouseId);
      conds.push(`di.warehouse_id = $${params.length}`);
    }
    if (opts.status) {
      params.push(opts.status);
      conds.push(`di.status = $${params.length}`);
    }
    if (opts.search) {
      params.push(`%${opts.search}%`);
      const idx = params.length;
      conds.push(`(di.incident_number ILIKE $${idx} OR p.sku_code ILIKE $${idx} OR p.name ILIKE $${idx})`);
    }
    const whereClause = conds.join(' AND ');

    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM damage_incidents di
       JOIN products p ON p.id = di.product_id
       WHERE ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const res = await db.query<{
      id: string;
      incident_number: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      sku_code: string;
      product_name: string;
      reported_quantity: string;
      confirmed_quantity: string | null;
      uom: string;
      category: string;
      severity: string;
      status: string;
      condition_grade: string | null;
      disposition_type: string | null;
      reported_at: Date | string;
    }>(
      `SELECT di.id, di.incident_number, di.warehouse_id, w.code AS warehouse_code,
              di.client_id, p.sku_code, p.name AS product_name,
              di.qty_damaged_base::text AS reported_quantity,
              di.qty_dispositioned_base::text AS confirmed_quantity,
              p.base_uom AS uom, di.damage_category AS category, di.damage_severity AS severity, di.status,
              di.condition_grade, COALESCE(di.approved_disposition, di.recommended_disposition) AS disposition_type,
              di.reported_at
       FROM damage_incidents di
       JOIN warehouses w ON w.id = di.warehouse_id
       JOIN products p ON p.id = di.product_id
       WHERE ${whereClause}
       ORDER BY di.reported_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: res.rows.map((r) => ({
        id: r.id,
        incidentNumber: r.incident_number,
        warehouseId: r.warehouse_id,
        warehouseCode: r.warehouse_code,
        clientId: r.client_id,
        skuCode: r.sku_code,
        productName: r.product_name,
        reportedQuantity: Number(r.reported_quantity),
        confirmedQuantity: r.confirmed_quantity !== null ? Number(r.confirmed_quantity) : null,
        uom: r.uom,
        category: r.category,
        severity: r.severity,
        status: r.status,
        conditionGrade: r.condition_grade,
        dispositionType: r.disposition_type,
        reportedAt: toIso(r.reported_at),
      })),
    };
  }

  public async listBillingStatements(
    db: SqlQueryable,
    clientIds: string[],
    opts: { warehouseId?: string; status?: string; search?: string; page: number; pageSize: number },
  ): Promise<{ items: PortalBillingStatement[]; totalItems: number }> {
    if (clientIds.length === 0) return { items: [], totalItems: 0 };
    const params: unknown[] = [clientIds];
    const conds: string[] = ['bs.client_id = ANY($1::uuid[])', `bs.status = 'finalized'`];

    if (opts.warehouseId) {
      params.push(opts.warehouseId);
      conds.push(`bs.warehouse_id = $${params.length}`);
    }
    if (opts.search) {
      params.push(`%${opts.search}%`);
      conds.push(`bs.statement_number ILIKE $${params.length}`);
    }
    const whereClause = conds.join(' AND ');

    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM billing_statements bs WHERE ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const res = await db.query<{
      id: string;
      statement_number: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      period_start_utc: Date | string;
      period_end_utc: Date | string;
      currency: string;
      charges_subtotal: string;
      minimum_billing_topup: string;
      tax_amount: string;
      statement_total: string;
      status: string;
      finalized_at: Date | string | null;
      created_at: Date | string;
    }>(
      `SELECT bs.id, bs.statement_number, bs.warehouse_id, w.code AS warehouse_code,
              bs.client_id, bs.period_start_utc, bs.period_end_utc,
              bs.currency, bs.charges_subtotal::text, bs.minimum_billing_topup::text,
              bs.tax_amount::text, bs.statement_total::text, bs.status,
              bs.finalized_at, bs.created_at
       FROM billing_statements bs
       JOIN warehouses w ON w.id = bs.warehouse_id
       WHERE ${whereClause}
       ORDER BY bs.period_end_utc DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: res.rows.map((r) => ({
        id: r.id,
        statementNumber: r.statement_number,
        warehouseId: r.warehouse_id,
        warehouseCode: r.warehouse_code,
        clientId: r.client_id,
        periodStart: toIso(r.period_start_utc),
        periodEnd: toIso(r.period_end_utc),
        currency: r.currency,
        chargesSubtotal: Number(r.charges_subtotal),
        minimumBillingTopup: Number(r.minimum_billing_topup),
        taxAmount: Number(r.tax_amount),
        totalAmount: Number(r.statement_total),
        status: r.status,
        finalizedAt: toIsoNullable(r.finalized_at),
        createdAt: toIso(r.created_at),
      })),
    };
  }

  public async getStatementPartyMetadata(
    db: SqlQueryable,
    clientId: string,
    warehouseId: string,
    contractId: string,
  ) {
    const [clientRes, whRes, conRes] = await Promise.all([
      db.query<{
        code: string;
        legal_name: string;
        billing_email: string;
        billing_address: string;
        tax_identifier: string | null;
      }>(
        `SELECT code, legal_name, billing_email, billing_address, tax_identifier
         FROM clients WHERE id = $1`,
        [clientId],
      ),
      db.query<{
        code: string;
        name: string;
        address_line1: string | null;
        city: string | null;
        country: string | null;
      }>(
        `SELECT code, name, address_line1, city, country FROM warehouses WHERE id = $1`,
        [warehouseId],
      ),
      db.query<{ contract_number: string }>(
        `SELECT contract_number FROM client_contracts WHERE id = $1`,
        [contractId],
      ),
    ]);

    const c = clientRes.rows[0];
    const w = whRes.rows[0];
    return {
      client: {
        code: c?.code ?? '',
        legalName: c?.legal_name ?? '',
        billingEmail: c?.billing_email ?? '',
        billingAddress: c?.billing_address ?? '',
        taxIdentifier: c?.tax_identifier ?? null,
      },
      warehouse: {
        code: w?.code ?? '',
        name: w?.name ?? '',
        addressLine1: w?.address_line1 ?? null,
        city: w?.city ?? null,
        country: w?.country ?? null,
      },
      contractNumber: conRes.rows[0]?.contract_number ?? null,
    };
  }

  public async listContracts(
    db: SqlQueryable,
    clientIds: string[],
  ): Promise<PortalContractSummary[]> {
    if (clientIds.length === 0) return [];
    const res = await db.query<{
      id: string;
      contract_number: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      status: string;
      effective_date: Date | string;
      expiry_date: Date | string | null;
      billing_frequency: string;
      free_storage_days: number;
      minimum_billing_amount: string;
    }>(
      `SELECT cc.id, cc.contract_number, cc.warehouse_id, w.code AS warehouse_code,
              cc.client_id, cc.status, cc.effective_date, cc.expiry_date,
              cc.billing_frequency, cc.free_storage_days, cc.minimum_billing_amount::text
       FROM client_contracts cc
       JOIN warehouses w ON w.id = cc.warehouse_id
       WHERE cc.client_id = ANY($1::uuid[]) AND cc.status IN ('active', 'expired')
       ORDER BY cc.effective_date DESC`,
      [clientIds],
    );
    return res.rows.map((r) => ({
      id: r.id,
      contractNumber: r.contract_number,
      warehouseId: r.warehouse_id,
      warehouseCode: r.warehouse_code,
      clientId: r.client_id,
      status: r.status,
      effectiveDate: toIso(r.effective_date).slice(0, 10),
      expiryDate: r.expiry_date ? toIso(r.expiry_date).slice(0, 10) : null,
      billingFrequency: r.billing_frequency,
      freeStorageDays: r.free_storage_days,
      minimumBillingAmount: Number(r.minimum_billing_amount),
    }));
  }

  public async getReportSummary(
    db: SqlQueryable,
    clientIds: string[],
    singleClientId: string | null,
    fromDate: string,
    toDate: string,
  ): Promise<PortalReportSummary> {
    if (clientIds.length === 0) {
      return {
        clientId: singleClientId,
        fromDate,
        toDate,
        inboundOrdersCount: 0,
        receivedUnitsTotal: 0,
        outboundOrdersCount: 0,
        shippedOrdersCount: 0,
        returnsCount: 0,
        damageIncidentsCount: 0,
        billedTotalAmount: 0,
      };
    }

    const fromTs = `${fromDate}T00:00:00.000Z`;
    const toTs = `${toDate}T23:59:59.999Z`;

    const [inb, outb, shp, rma, dmg, bil] = await Promise.all([
      db.query<{ cnt: string; units: string }>(
        `SELECT COUNT(DISTINCT io.id)::text AS cnt,
                COALESCE(SUM(il.received_accepted_base_qty + il.received_damaged_base_qty), 0)::text AS units
         FROM inbound_orders io
         LEFT JOIN inbound_lines il ON il.inbound_order_id = io.id
         WHERE io.client_id = ANY($1::uuid[])
           AND io.created_at BETWEEN $2::timestamptz AND $3::timestamptz`,
        [clientIds, fromTs, toTs],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM outbound_orders
         WHERE client_id = ANY($1::uuid[])
           AND created_at BETWEEN $2::timestamptz AND $3::timestamptz`,
        [clientIds, fromTs, toTs],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM shipments
         WHERE client_id = ANY($1::uuid[]) AND status = 'dispatched'
           AND dispatched_at BETWEEN $2::timestamptz AND $3::timestamptz`,
        [clientIds, fromTs, toTs],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM rma_requests
         WHERE client_id = ANY($1::uuid[])
           AND created_at BETWEEN $2::timestamptz AND $3::timestamptz`,
        [clientIds, fromTs, toTs],
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM damage_incidents
         WHERE client_id = ANY($1::uuid[])
           AND reported_at BETWEEN $2::timestamptz AND $3::timestamptz`,
        [clientIds, fromTs, toTs],
      ),
      db.query<{ total: string }>(
        `SELECT COALESCE(SUM(statement_total), 0)::text AS total FROM billing_statements
         WHERE client_id = ANY($1::uuid[]) AND status = 'finalized'
           AND period_end_utc BETWEEN $2::timestamptz AND $3::timestamptz`,
        [clientIds, fromTs, toTs],
      ),
    ]);

    return {
      clientId: singleClientId,
      fromDate,
      toDate,
      inboundOrdersCount: Number(inb.rows[0]?.cnt ?? 0),
      receivedUnitsTotal: Number(inb.rows[0]?.units ?? 0),
      outboundOrdersCount: Number(outb.rows[0]?.cnt ?? 0),
      shippedOrdersCount: Number(shp.rows[0]?.cnt ?? 0),
      returnsCount: Number(rma.rows[0]?.cnt ?? 0),
      damageIncidentsCount: Number(dmg.rows[0]?.cnt ?? 0),
      billedTotalAmount: Number(bil.rows[0]?.total ?? 0),
    };
  }

  public async listDocuments(
    db: SqlQueryable,
    clientIds: string[],
    opts: { search?: string; page: number; pageSize: number },
  ): Promise<{ items: PortalDocumentItem[]; totalItems: number }> {
    if (clientIds.length === 0) return { items: [], totalItems: 0 };
    const params: unknown[] = [clientIds];
    let searchFilter = '';
    if (opts.search) {
      params.push(`%${opts.search}%`);
      searchFilter = `WHERE doc.title ILIKE $2 OR doc.file_name ILIKE $2 OR doc.reference_code ILIKE $2`;
    }

    const baseCte = `
      WITH docs AS (
        SELECT pm.id, 'product_media'::text AS source,
               COALESCE(pm.caption, p.sku_code) AS title,
               pm.file_name, pm.url AS file_url, pm.mime_type, pm.file_size_bytes AS file_size,
               p.sku_code AS reference_code, pm.created_at
        FROM product_media pm
        JOIN products p ON p.id = pm.product_id
        WHERE pm.client_id = ANY($1::uuid[])
        UNION ALL
        SELECT de.id, 'damage_evidence'::text AS source,
               COALESCE(de.caption, di.incident_number) AS title,
               de.file_name, de.file_url, de.mime_type, de.file_size_bytes AS file_size,
               di.incident_number AS reference_code, de.created_at
        FROM damage_evidence de
        JOIN damage_incidents di ON di.id = de.incident_id
        WHERE di.client_id = ANY($1::uuid[])
        UNION ALL
        SELECT re.id, 'rma_evidence'::text AS source,
               COALESCE(re.caption, rr.rma_number) AS title,
               re.file_name, re.file_url, re.mime_type, re.file_size_bytes AS file_size,
               rr.rma_number AS reference_code, re.created_at
        FROM rma_evidence re
        JOIN rma_requests rr ON rr.id = re.rma_id
        WHERE re.client_id = ANY($1::uuid[])
      )
    `;

    const countRes = await db.query<{ cnt: string }>(
      `${baseCte} SELECT COUNT(*)::text AS cnt FROM docs doc ${searchFilter}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const res = await db.query<{
      id: string;
      source: 'product_media' | 'damage_evidence' | 'rma_evidence';
      title: string;
      file_name: string;
      file_url: string;
      mime_type: string | null;
      file_size: number | null;
      reference_code: string;
      created_at: Date | string;
    }>(
      `${baseCte}
       SELECT doc.id, doc.source, doc.title, doc.file_name, doc.file_url,
              doc.mime_type, doc.file_size, doc.reference_code, doc.created_at
       FROM docs doc
       ${searchFilter}
       ORDER BY doc.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: res.rows.map((r) => ({
        id: r.id,
        source: r.source,
        title: r.title,
        fileName: r.file_name,
        fileUrl: r.file_url,
        mimeType: r.mime_type,
        fileSize: r.file_size !== null ? Number(r.file_size) : null,
        referenceCode: r.reference_code,
        createdAt: toIso(r.created_at),
      })),
    };
  }

  public async listRmaEvidence(
    db: SqlQueryable,
    rmaId: string,
    clientIds: string[],
  ): Promise<PortalRmaEvidence[]> {
    if (clientIds.length === 0) return [];
    const res = await db.query<{
      id: string;
      rma_id: string;
      client_id: string;
      evidence_type: PortalRmaEvidence['evidenceType'];
      file_name: string;
      file_url: string;
      mime_type: string;
      file_size_bytes: number;
      caption: string | null;
      uploaded_by: string;
      created_at: Date | string;
    }>(
      `SELECT id, rma_id, client_id, evidence_type, file_name, file_url,
              mime_type, file_size_bytes, caption, uploaded_by, created_at
       FROM rma_evidence
       WHERE rma_id = $1 AND client_id = ANY($2::uuid[])
       ORDER BY created_at DESC`,
      [rmaId, clientIds],
    );
    return res.rows.map((r) => ({
      id: r.id,
      rmaId: r.rma_id,
      clientId: r.client_id,
      evidenceType: r.evidence_type,
      fileName: r.file_name,
      fileUrl: r.file_url,
      mimeType: r.mime_type,
      fileSizeBytes: Number(r.file_size_bytes),
      caption: r.caption,
      uploadedBy: r.uploaded_by,
      createdAt: toIso(r.created_at),
    }));
  }

  public async insertRmaEvidence(
    db: SqlQueryable,
    params: {
      rmaId: string;
      clientId: string;
      evidenceType: PortalRmaEvidence['evidenceType'];
      fileName: string;
      fileUrl: string;
      mimeType: string;
      fileSizeBytes: number;
      caption: string | null;
      uploadedBy: string;
    },
  ): Promise<PortalRmaEvidence> {
    const id = randomUUID();
    const res = await db.query<{ created_at: Date | string }>(
      `INSERT INTO rma_evidence (
         id, rma_id, client_id, evidence_type, file_name, file_url,
         mime_type, file_size_bytes, caption, uploaded_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING created_at`,
      [
        id,
        params.rmaId,
        params.clientId,
        params.evidenceType,
        params.fileName,
        params.fileUrl,
        params.mimeType,
        params.fileSizeBytes,
        params.caption,
        params.uploadedBy,
      ],
    );
    return {
      id,
      rmaId: params.rmaId,
      clientId: params.clientId,
      evidenceType: params.evidenceType,
      fileName: params.fileName,
      fileUrl: params.fileUrl,
      mimeType: params.mimeType,
      fileSizeBytes: params.fileSizeBytes,
      caption: params.caption,
      uploadedBy: params.uploadedBy,
      createdAt: toIso(res.rows[0]?.created_at),
    };
  }

  public async listNotifications(
    db: SqlQueryable,
    clientIds: string[],
    userId: string,
    opts: { category?: string; unreadOnly?: boolean; page: number; pageSize: number },
  ): Promise<{ items: PortalNotification[]; totalItems: number }> {
    if (clientIds.length === 0) return { items: [], totalItems: 0 };
    const params: unknown[] = [clientIds, userId];
    const conds = ['client_id = ANY($1::uuid[])', '(user_id IS NULL OR user_id = $2)'];
    if (opts.category) {
      params.push(opts.category);
      conds.push(`category = $${params.length}`);
    }
    if (opts.unreadOnly) {
      conds.push('is_read = false');
    }
    const whereClause = conds.join(' AND ');

    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM client_notifications WHERE ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const res = await db.query<{
      id: string;
      client_id: string;
      user_id: string | null;
      category: PortalNotification['category'];
      severity: PortalNotification['severity'];
      title: string;
      message: string;
      entity_type: string | null;
      entity_id: string | null;
      is_read: boolean;
      read_at: Date | string | null;
      created_at: Date | string;
    }>(
      `SELECT id, client_id, user_id, category, severity, title, message,
              entity_type, entity_id, is_read, read_at, created_at
       FROM client_notifications
       WHERE ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: res.rows.map((r) => ({
        id: r.id,
        clientId: r.client_id,
        userId: r.user_id,
        category: r.category,
        severity: r.severity,
        title: r.title,
        message: r.message,
        entityType: r.entity_type,
        entityId: r.entity_id,
        isRead: r.is_read,
        readAt: toIsoNullable(r.read_at),
        createdAt: toIso(r.created_at),
      })),
    };
  }

  public async markNotificationRead(
    db: SqlQueryable,
    notificationId: string,
    clientIds: string[],
    userId: string,
  ): Promise<boolean> {
    if (clientIds.length === 0) return false;
    const res = await db.query(
      `UPDATE client_notifications
       SET is_read = true, read_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND client_id = ANY($2::uuid[]) AND (user_id IS NULL OR user_id = $3)`,
      [notificationId, clientIds, userId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  public async markAllNotificationsRead(
    db: SqlQueryable,
    clientIds: string[],
    userId: string,
  ): Promise<number> {
    if (clientIds.length === 0) return 0;
    const res = await db.query(
      `UPDATE client_notifications
       SET is_read = true, read_at = CURRENT_TIMESTAMP
       WHERE client_id = ANY($1::uuid[]) AND (user_id IS NULL OR user_id = $2) AND is_read = false`,
      [clientIds, userId],
    );
    return res.rowCount ?? 0;
  }

  public async insertNotification(
    db: SqlQueryable,
    params: {
      clientId: string;
      userId?: string | null;
      category: PortalNotification['category'];
      severity: PortalNotification['severity'];
      title: string;
      message: string;
      entityType?: string | null;
      entityId?: string | null;
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO client_notifications (
         id, client_id, user_id, category, severity, title, message, entity_type, entity_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        randomUUID(),
        params.clientId,
        params.userId ?? null,
        params.category,
        params.severity,
        params.title,
        params.message,
        params.entityType ?? null,
        params.entityId ?? null,
      ],
    );
  }

  // --- Membership Admin ---
  public async listMemberships(
    db: SqlQueryable,
    clientId?: string,
  ): Promise<PortalMembership[]> {
    const params: unknown[] = [];
    let where = '';
    if (clientId) {
      params.push(clientId);
      where = `WHERE ucs.client_id = $1`;
    }
    const res = await db.query<{
      id: string;
      user_id: string;
      user_email: string;
      user_full_name: string;
      client_id: string;
      client_code: string;
      client_name: string;
      client_role: ClientPortalRole;
      is_active: boolean;
      assigned_by: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT ucs.id, ucs.user_id, u.email AS user_email, u.full_name AS user_full_name,
              ucs.client_id, c.code AS client_code, c.display_name AS client_name,
              ucs.client_role, ucs.is_active, ucs.assigned_by, ucs.created_at, ucs.updated_at
       FROM user_client_scopes ucs
       JOIN users u ON u.id = ucs.user_id
       JOIN clients c ON c.id = ucs.client_id
       ${where}
       ORDER BY c.display_name ASC, u.full_name ASC`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      userEmail: r.user_email,
      userFullName: r.user_full_name,
      clientId: r.client_id,
      clientCode: r.client_code,
      clientName: r.client_name,
      clientRole: r.client_role,
      isActive: r.is_active,
      assignedBy: r.assigned_by,
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    }));
  }

  public async upsertMembership(
    db: SqlQueryable,
    params: {
      userId: string;
      clientId: string;
      clientRole: ClientPortalRole;
      assignedBy: string;
    },
  ): Promise<PortalMembership> {
    const id = randomUUID();
    await db.query(
      `INSERT INTO user_client_scopes (id, user_id, client_id, client_role, is_active, assigned_by)
       VALUES ($1, $2, $3, $4, true, $5)
       ON CONFLICT (user_id, client_id) DO UPDATE
       SET client_role = EXCLUDED.client_role,
           is_active = true,
           assigned_by = EXCLUDED.assigned_by,
           updated_at = CURRENT_TIMESTAMP`,
      [id, params.userId, params.clientId, params.clientRole, params.assignedBy],
    );

    const rows = await this.listMemberships(db, params.clientId);
    const found = rows.find((m) => m.userId === params.userId);
    if (!found) {
      throw new Error('Failed to load created client membership.');
    }
    return found;
  }

  public async updateMembership(
    db: SqlQueryable,
    membershipId: string,
    patch: { clientRole?: ClientPortalRole; isActive?: boolean },
  ): Promise<PortalMembership | null> {
    const sets: string[] = ['updated_at = CURRENT_TIMESTAMP'];
    const params: unknown[] = [membershipId];

    if (patch.clientRole !== undefined) {
      params.push(patch.clientRole);
      sets.push(`client_role = $${params.length}`);
    }
    if (patch.isActive !== undefined) {
      params.push(patch.isActive);
      sets.push(`is_active = $${params.length}`);
    }

    const res = await db.query<{ client_id: string; user_id: string }>(
      `UPDATE user_client_scopes SET ${sets.join(', ')} WHERE id = $1 RETURNING client_id, user_id`,
      params,
    );
    const row = res.rows[0];
    if (!row) return null;

    const rows = await this.listMemberships(db, row.client_id);
    return rows.find((m) => m.id === membershipId) ?? null;
  }

  public async deleteMembership(db: SqlQueryable, membershipId: string): Promise<boolean> {
    const res = await db.query(`DELETE FROM user_client_scopes WHERE id = $1`, [membershipId]);
    return (res.rowCount ?? 0) > 0;
  }
}
