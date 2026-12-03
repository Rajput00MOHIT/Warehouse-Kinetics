import { randomUUID } from 'node:crypto';
import type { DbPool } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh10Service } from '../wh10/wh10.service.js';
import type {
  AssignPutWallRequest,
  CartonizationPlan,
  CartonType,
  CreateCartonTypeRequest,
  CreatePutWallRequest,
  DecideCartonizationPlanRequest,
  PutWall,
  PutWallCompartment,
  PutWallItem,
  RecommendCartonizationRequest,
  ScanPutWallRequest,
} from '@ops/contracts';
import { compute3DCartonizationPlan } from './cartonization.engine.js';

export class ConsolidationService {
  private readonly wh10Service: Wh10Service | null;

  constructor(private readonly pool: DbPool | null) {
    this.wh10Service = pool ? new Wh10Service(pool) : null;
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection is not configured.',
      });
    }
    return this.pool;
  }

  public async listPutWalls(principal: RequestPrincipal, warehouseId: string): Promise<PutWall[]> {
    assertWarehouseScope(principal, warehouseId);
    const pool = this.requirePool();
    const wallRes = await pool.query<{
      id: string;
      warehouse_id: string;
      wall_code: string;
      name: string;
      zone_id: string | null;
      status: 'active' | 'inactive' | 'maintenance';
      total_compartments: number;
      created_at: Date;
    }>(`SELECT * FROM put_walls WHERE warehouse_id = $1 ORDER BY wall_code ASC`, [warehouseId]);

    const walls: PutWall[] = [];
    for (const w of wallRes.rows) {
      walls.push(await this.getPutWallDetail(principal, w.id));
    }
    return walls;
  }

  public async getPutWallDetail(principal: RequestPrincipal, wallId: string): Promise<PutWall> {
    const pool = this.requirePool();
    const wallRes = await pool.query<{
      id: string;
      warehouse_id: string;
      wall_code: string;
      name: string;
      zone_id: string | null;
      status: 'active' | 'inactive' | 'maintenance';
      total_compartments: number;
      created_at: Date;
    }>(`SELECT * FROM put_walls WHERE id = $1`, [wallId]);
    const w = wallRes.rows[0];
    if (!w) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Put-wall not found.' });
    }
    assertWarehouseScope(principal, w.warehouse_id);

    const compRes = await pool.query<{
      id: string;
      put_wall_id: string;
      warehouse_id: string;
      compartment_code: string;
      barcode_value: string;
      status: PutWallCompartment['status'];
      current_wave_id: string | null;
      current_order_id: string | null;
      current_order_number: string | null;
      current_client_id: string | null;
      assigned_at: Date | null;
      completed_at: Date | null;
      version: number;
    }>(
      `SELECT c.*, oo.order_number AS current_order_number
       FROM put_wall_compartments c
       LEFT JOIN outbound_orders oo ON oo.id = c.current_order_id
       WHERE c.put_wall_id = $1
       ORDER BY c.compartment_code ASC`,
      [wallId],
    );

    const itemRes = await pool.query<{
      id: string;
      compartment_id: string;
      order_id: string;
      order_line_id: string;
      pick_task_line_id: string;
      product_id: string;
      sku_code: string;
      product_name: string;
      expected_qty_base: string;
      placed_qty_base: string;
      status: PutWallItem['status'];
    }>(
      `SELECT pwi.*, p.sku_code, p.name AS product_name
       FROM put_wall_items pwi
       JOIN products p ON p.id = pwi.product_id
       WHERE pwi.put_wall_id = $1 AND pwi.status <> 'released'
       ORDER BY p.sku_code ASC`,
      [wallId],
    );

    const itemsByComp = new Map<string, PutWallItem[]>();
    for (const r of itemRes.rows) {
      const list = itemsByComp.get(r.compartment_id) ?? [];
      list.push({
        id: r.id,
        compartmentId: r.compartment_id,
        orderId: r.order_id,
        orderLineId: r.order_line_id,
        pickTaskLineId: r.pick_task_line_id,
        productId: r.product_id,
        skuCode: r.sku_code,
        productName: r.product_name,
        expectedQtyBase: Number(r.expected_qty_base),
        placedQtyBase: Number(r.placed_qty_base),
        status: r.status,
      });
      itemsByComp.set(r.compartment_id, list);
    }

    return {
      id: w.id,
      warehouseId: w.warehouse_id,
      wallCode: w.wall_code,
      name: w.name,
      zoneId: w.zone_id,
      status: w.status,
      totalCompartments: w.total_compartments,
      compartments: compRes.rows.map((c) => ({
        id: c.id,
        putWallId: c.put_wall_id,
        warehouseId: c.warehouse_id,
        compartmentCode: c.compartment_code,
        barcodeValue: c.barcode_value,
        status: c.status,
        currentWaveId: c.current_wave_id,
        currentOrderId: c.current_order_id,
        currentOrderNumber: c.current_order_number,
        currentClientId: c.current_client_id,
        assignedAt: c.assigned_at ? c.assigned_at.toISOString() : null,
        completedAt: c.completed_at ? c.completed_at.toISOString() : null,
        items: itemsByComp.get(c.id) ?? [],
        version: c.version,
      })),
      createdAt: w.created_at.toISOString(),
    };
  }

  public async createPutWall(
    principal: RequestPrincipal,
    input: CreatePutWallRequest,
    actor: AuditActorContext,
  ): Promise<PutWall> {
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();
    const wallId = randomUUID();
    try {
      await pool.query(
        `INSERT INTO put_walls (id, warehouse_id, wall_code, name, zone_id, total_compartments, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          wallId,
          input.warehouseId,
          input.wallCode.trim().toUpperCase(),
          input.name.trim(),
          input.zoneId ?? null,
          input.totalCompartments,
          principal.userId,
        ],
      );
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Put-wall '${input.wallCode}' already exists in this warehouse.`,
        });
      }
      throw err;
    }

    for (let i = 1; i <= input.totalCompartments; i += 1) {
      const code = `C-${String(i).padStart(2, '0')}`;
      const barcode = `PW-${input.wallCode.trim().toUpperCase()}-${code}`;
      await pool.query(
        `INSERT INTO put_wall_compartments (id, put_wall_id, warehouse_id, compartment_code, barcode_value, status)
         VALUES ($1, $2, $3, $4, $5, 'available')`,
        [randomUUID(), wallId, input.warehouseId, code, barcode],
      );
    }

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'put_wall', $2, $3, 'put_wall_created', $4, $5, 'consolidation', $6, $7::jsonb)`,
      [
        randomUUID(),
        wallId,
        input.warehouseId,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify(input),
      ],
    );

    return this.getPutWallDetail(principal, wallId);
  }

  /**
   * Deterministically assigns wave orders or a specific order to lowest-numbered available compartments.
   */
  public async assignToPutWall(
    principal: RequestPrincipal,
    wallId: string,
    input: AssignPutWallRequest,
    actor: AuditActorContext,
  ): Promise<PutWall> {
    const pool = this.requirePool();
    const wall = await this.getPutWallDetail(principal, wallId);
    if (wall.status !== 'active') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Put-wall is '${wall.status}' and cannot accept assignments.`,
      });
    }

    const orderIds: string[] = [];
    if (input.orderId) {
      orderIds.push(input.orderId);
    } else if (input.waveId) {
      const woRes = await pool.query<{ order_id: string }>(
        `SELECT order_id FROM pick_wave_orders WHERE wave_id = $1 AND is_active = true ORDER BY added_at ASC`,
        [input.waveId],
      );
      for (const r of woRes.rows) orderIds.push(r.order_id);
    } else {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Either waveId or orderId must be provided.',
      });
    }

    const availableComps = (wall.compartments ?? []).filter((c) => c.status === 'available');
    let compIdx = 0;

    for (const orderId of orderIds) {
      const existingComp = await pool.query<{ id: string }>(
        `SELECT id FROM put_wall_compartments WHERE current_order_id = $1`,
        [orderId],
      );
      if (existingComp.rows.length > 0) {
        continue; // Already assigned to a compartment
      }

      const pickLinesRes = await pool.query<{
        pick_task_line_id: string;
        order_line_id: string;
        product_id: string;
        client_id: string;
        picked_base_qty: string;
      }>(
        `SELECT ptl.id AS pick_task_line_id,
                ptl.order_line_id,
                ptl.product_id,
                ptl.client_id,
                ptl.picked_base_qty::text
         FROM pick_task_lines ptl
         JOIN pick_tasks pt ON pt.id = ptl.task_id
         WHERE pt.order_id = $1
           AND pt.warehouse_id = $2
           AND pt.status <> 'cancelled'
           AND ptl.picked_base_qty > 0`,
        [orderId, wall.warehouseId],
      );

      if (pickLinesRes.rows.length === 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Order ${orderId} has no picked quantities ready for put-wall consolidation.`,
        });
      }

      const comp = availableComps[compIdx];
      if (!comp) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'No available compartments remaining on this put-wall.',
        });
      }
      compIdx += 1;

      const clientId = pickLinesRes.rows[0]!.client_id;
      await pool.query(
        `UPDATE put_wall_compartments
         SET status = 'assigned',
             current_wave_id = $2,
             current_order_id = $3,
             current_client_id = $4,
             assigned_at = CURRENT_TIMESTAMP,
             completed_at = NULL,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [comp.id, input.waveId ?? null, orderId, clientId],
      );

      for (const pl of pickLinesRes.rows) {
        await pool.query(
          `INSERT INTO put_wall_items (
             id, compartment_id, put_wall_id, warehouse_id, wave_id,
             order_id, order_line_id, pick_task_line_id, product_id,
             expected_qty_base, placed_qty_base, status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, 'pending')
           ON CONFLICT (compartment_id, pick_task_line_id) DO NOTHING`,
          [
            randomUUID(),
            comp.id,
            wallId,
            wall.warehouseId,
            input.waveId ?? null,
            orderId,
            pl.order_line_id,
            pl.pick_task_line_id,
            pl.product_id,
            Number(pl.picked_base_qty),
          ],
        );
      }

      await pool.query(
        `INSERT INTO put_wall_scan_events (id, warehouse_id, put_wall_id, compartment_id, order_id, event_type, actor_id, notes)
         VALUES ($1, $2, $3, $4, $5, 'assigned', $6, $7)`,
        [
          randomUUID(),
          wall.warehouseId,
          wallId,
          comp.id,
          orderId,
          actor.actorId,
          `Assigned to compartment ${comp.compartmentCode}`,
        ],
      );
    }

    return this.getPutWallDetail(principal, wallId);
  }

  public async scanIntoCompartment(
    principal: RequestPrincipal,
    compartmentId: string,
    input: ScanPutWallRequest,
    actor: AuditActorContext,
  ): Promise<PutWallCompartment> {
    const pool = this.requirePool();
    if (input.idempotencyKey) {
      const dupRes = await pool.query<{ id: string }>(
        `SELECT id FROM put_wall_scan_events WHERE idempotency_key = $1`,
        [input.idempotencyKey],
      );
      if (dupRes.rows[0]) {
        return this.getCompartmentDetail(pool, compartmentId);
      }
    }

    const compRes = await pool.query<{
      id: string;
      put_wall_id: string;
      warehouse_id: string;
      status: string;
      current_order_id: string | null;
    }>(`SELECT id, put_wall_id, warehouse_id, status, current_order_id FROM put_wall_compartments WHERE id = $1`, [
      compartmentId,
    ]);
    const comp = compRes.rows[0];
    if (!comp) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Compartment not found.' });
    }
    assertWarehouseScope(principal, comp.warehouse_id);

    if (!comp.current_order_id || !['assigned', 'consolidating'].includes(comp.status)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Compartment is in status '${comp.status}' and cannot receive scans.`,
      });
    }

    // Resolve SKU or barcode
    const prodRes = await pool.query<{ id: string; sku_code: string }>(
      `SELECT p.id, p.sku_code
       FROM products p
       LEFT JOIN product_barcodes pb ON pb.product_id = p.id
       WHERE p.sku_code = $1 OR pb.barcode_value = $1
       LIMIT 1`,
      [input.skuOrBarcode.trim()],
    );
    const product = prodRes.rows[0];
    if (!product) {
      await pool.query(
        `INSERT INTO put_wall_scan_events (id, warehouse_id, put_wall_id, compartment_id, order_id, event_type, scanned_barcode, qty_base, actor_id, notes)
         VALUES ($1, $2, $3, $4, $5, 'unexpected_item', $6, $7, $8, 'Unknown SKU or barcode')`,
        [
          randomUUID(),
          comp.warehouse_id,
          comp.put_wall_id,
          compartmentId,
          comp.current_order_id,
          input.skuOrBarcode,
          input.qtyBase,
          actor.actorId,
        ],
      );
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Unknown SKU or barcode '${input.skuOrBarcode}'.`,
      });
    }

    const itemRes = await pool.query<{
      id: string;
      pick_task_line_id: string;
      expected_qty_base: string;
      placed_qty_base: string;
    }>(
      `SELECT id, pick_task_line_id, expected_qty_base::text, placed_qty_base::text
       FROM put_wall_items
       WHERE compartment_id = $1 AND product_id = $2 AND status IN ('pending', 'partial')
       ORDER BY created_at ASC
       LIMIT 1`,
      [compartmentId, product.id],
    );
    const pwItem = itemRes.rows[0];
    if (!pwItem) {
      await pool.query(
        `INSERT INTO put_wall_scan_events (id, warehouse_id, put_wall_id, compartment_id, order_id, product_id, event_type, scanned_barcode, qty_base, actor_id, notes)
         VALUES ($1, $2, $3, $4, $5, $6, 'wrong_compartment', $7, $8, $9, 'Item does not belong to this compartment order')`,
        [
          randomUUID(),
          comp.warehouse_id,
          comp.put_wall_id,
          compartmentId,
          comp.current_order_id,
          product.id,
          input.skuOrBarcode,
          input.qtyBase,
          actor.actorId,
        ],
      );
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Wrong compartment: SKU ${product.sku_code} is not pending in this compartment.`,
      });
    }

    if (input.exceptionType) {
      const eventType = input.exceptionType === 'shortage' ? 'shortage_reported' : 'damaged_reported';
      await pool.query(`UPDATE put_wall_items SET status = 'exception', updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [
        pwItem.id,
      ]);
      await pool.query(
        `UPDATE put_wall_compartments SET status = 'exception_hold', version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [compartmentId],
      );
      await pool.query(
        `INSERT INTO put_wall_scan_events (id, warehouse_id, put_wall_id, compartment_id, order_id, product_id, pick_task_line_id, event_type, scanned_barcode, qty_base, actor_id, idempotency_key, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          randomUUID(),
          comp.warehouse_id,
          comp.put_wall_id,
          compartmentId,
          comp.current_order_id,
          product.id,
          pwItem.pick_task_line_id,
          eventType,
          input.skuOrBarcode,
          input.qtyBase,
          actor.actorId,
          input.idempotencyKey ?? null,
          input.notes ?? null,
        ],
      );
      return this.getCompartmentDetail(pool, compartmentId);
    }

    const expected = Number(pwItem.expected_qty_base);
    const placed = Number(pwItem.placed_qty_base);
    if (placed + input.qtyBase > expected + 1e-6) {
      await pool.query(
        `INSERT INTO put_wall_scan_events (id, warehouse_id, put_wall_id, compartment_id, order_id, product_id, pick_task_line_id, event_type, scanned_barcode, qty_base, actor_id, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'over_quantity', $8, $9, $10, 'Scan exceeds expected picked quantity')`,
        [
          randomUUID(),
          comp.warehouse_id,
          comp.put_wall_id,
          compartmentId,
          comp.current_order_id,
          product.id,
          pwItem.pick_task_line_id,
          input.skuOrBarcode,
          input.qtyBase,
          actor.actorId,
        ],
      );
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Over-quantity: cannot place ${input.qtyBase}; remaining expected is ${expected - placed}.`,
      });
    }

    const newPlaced = placed + input.qtyBase;
    const itemStatus = Math.abs(newPlaced - expected) < 1e-6 ? 'placed' : 'partial';

    await pool.query(
      `UPDATE put_wall_items
       SET placed_qty_base = $2, status = $3, version = version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [pwItem.id, newPlaced, itemStatus],
    );

    const remainingRes = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*) AS cnt FROM put_wall_items WHERE compartment_id = $1 AND status IN ('pending', 'partial')`,
      [compartmentId],
    );
    const allPlaced = Number(remainingRes.rows[0]?.cnt ?? 0) === 0;
    const compStatus = allPlaced ? 'consolidated' : 'consolidating';

    await pool.query(
      `UPDATE put_wall_compartments
       SET status = $2::varchar,
           completed_at = CASE WHEN $2::text = 'consolidated' THEN CURRENT_TIMESTAMP ELSE NULL END,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [compartmentId, compStatus],
    );

    await pool.query(
      `INSERT INTO put_wall_scan_events (id, warehouse_id, put_wall_id, compartment_id, order_id, product_id, pick_task_line_id, event_type, scanned_barcode, qty_base, actor_id, idempotency_key, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'scan_placed', $8, $9, $10, $11, $12)`,
      [
        randomUUID(),
        comp.warehouse_id,
        comp.put_wall_id,
        compartmentId,
        comp.current_order_id,
        product.id,
        pwItem.pick_task_line_id,
        input.skuOrBarcode,
        input.qtyBase,
        actor.actorId,
        input.idempotencyKey ?? null,
        input.notes ?? null,
      ],
    );

    return this.getCompartmentDetail(pool, compartmentId);
  }

  public async releaseToPack(
    principal: RequestPrincipal,
    compartmentId: string,
    actor: AuditActorContext,
  ): Promise<{ compartment: PutWallCompartment; packTaskId: string }> {
    const pool = this.requirePool();
    const compRes = await pool.query<{
      id: string;
      put_wall_id: string;
      warehouse_id: string;
      status: string;
      current_order_id: string | null;
    }>(`SELECT id, put_wall_id, warehouse_id, status, current_order_id FROM put_wall_compartments WHERE id = $1`, [
      compartmentId,
    ]);
    const comp = compRes.rows[0];
    if (!comp || !comp.current_order_id) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Assigned compartment not found.',
      });
    }
    assertWarehouseScope(principal, comp.warehouse_id);
    if (comp.status !== 'consolidated' && comp.status !== 'consolidating') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot release compartment in status '${comp.status}'.`,
      });
    }

    const orderId = comp.current_order_id;
    const existingPackRes = await pool.query<{ id: string }>(
      `SELECT id FROM pack_tasks WHERE order_id = $1 AND status <> 'cancelled' LIMIT 1`,
      [orderId],
    );
    let packTaskId = existingPackRes.rows[0]?.id;
    if (!packTaskId) {
      if (!this.wh10Service) {
        throw new AppError({
          statusCode: 503,
          code: 'SERVICE_UNAVAILABLE',
          message: 'Packing service is unavailable.',
        });
      }
      const packTask = await this.wh10Service.materializePackTask(principal, { orderId }, actor);
      packTaskId = packTask.id;
    }

    await pool.query(
      `UPDATE put_wall_items SET status = 'released', updated_at = CURRENT_TIMESTAMP WHERE compartment_id = $1 AND status <> 'released'`,
      [compartmentId],
    );

    await pool.query(
      `UPDATE put_wall_compartments
       SET status = 'available',
           current_wave_id = NULL,
           current_order_id = NULL,
           current_client_id = NULL,
           assigned_at = NULL,
           completed_at = NULL,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [compartmentId],
    );

    await pool.query(
      `INSERT INTO put_wall_scan_events (id, warehouse_id, put_wall_id, compartment_id, order_id, event_type, actor_id, notes)
       VALUES ($1, $2, $3, $4, $5, 'released_to_pack', $6, $7)`,
      [
        randomUUID(),
        comp.warehouse_id,
        comp.put_wall_id,
        compartmentId,
        orderId,
        actor.actorId,
        `Released to WH-10 pack_task ${packTaskId}`,
      ],
    );

    return {
      compartment: await this.getCompartmentDetail(pool, compartmentId),
      packTaskId,
    };
  }

  public async listCartonTypes(principal: RequestPrincipal, warehouseId: string): Promise<CartonType[]> {
    assertWarehouseScope(principal, warehouseId);
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      warehouse_id: string;
      client_id: string | null;
      carton_code: string;
      name: string;
      internal_length_cm: string;
      internal_width_cm: string;
      internal_height_cm: string;
      max_weight_kg: string;
      tare_weight_kg: string;
      buffer_percent: string;
      is_active: boolean;
      created_at: Date;
    }>(`SELECT * FROM carton_types WHERE warehouse_id = $1 ORDER BY carton_code ASC`, [warehouseId]);

    return res.rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouse_id,
      clientId: r.client_id,
      cartonCode: r.carton_code,
      name: r.name,
      internalLengthCm: Number(r.internal_length_cm),
      internalWidthCm: Number(r.internal_width_cm),
      internalHeightCm: Number(r.internal_height_cm),
      maxWeightKg: Number(r.max_weight_kg),
      tareWeightKg: Number(r.tare_weight_kg),
      bufferPercent: Number(r.buffer_percent),
      isActive: r.is_active,
      createdAt: r.created_at.toISOString(),
    }));
  }

  public async createCartonType(
    principal: RequestPrincipal,
    input: CreateCartonTypeRequest,
    actor: AuditActorContext,
  ): Promise<CartonType> {
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();
    const id = randomUUID();
    try {
      await pool.query(
        `INSERT INTO carton_types (
           id, warehouse_id, client_id, carton_code, name,
           internal_length_cm, internal_width_cm, internal_height_cm,
           max_weight_kg, tare_weight_kg, buffer_percent
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          id,
          input.warehouseId,
          input.clientId ?? null,
          input.cartonCode.trim().toUpperCase(),
          input.name.trim(),
          input.internalLengthCm,
          input.internalWidthCm,
          input.internalHeightCm,
          input.maxWeightKg,
          input.tareWeightKg,
          input.bufferPercent,
        ],
      );
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Carton type '${input.cartonCode}' already exists in this warehouse.`,
        });
      }
      throw err;
    }

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'carton_type', $2, $3, 'carton_type_created', $4, $5, 'cartonization', $6, $7::jsonb)`,
      [randomUUID(), id, input.warehouseId, actor.actorId, actor.actorRole, actor.requestId, JSON.stringify(input)],
    );

    return (await this.listCartonTypes(principal, input.warehouseId)).find((c) => c.id === id)!;
  }

  public async recommendCartonization(
    principal: RequestPrincipal,
    input: RecommendCartonizationRequest,
    actor: AuditActorContext,
  ): Promise<CartonizationPlan> {
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    const orderRes = await pool.query<{ id: string; warehouse_id: string; client_id: string }>(
      `SELECT id, warehouse_id, client_id FROM outbound_orders WHERE id = $1`,
      [input.orderId],
    );
    const order = orderRes.rows[0];
    if (!order || order.warehouse_id !== input.warehouseId) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Outbound order not found in this warehouse.',
      });
    }

    const linesRes = await pool.query<{
      product_id: string;
      sku_code: string;
      qty: string;
      length_cm: string | null;
      width_cm: string | null;
      height_cm: string | null;
      weight_kg: string | null;
      is_fragile: boolean;
      is_stackable: boolean;
      allow_rotation: boolean;
    }>(
      `SELECT ool.product_id,
              p.sku_code,
              ool.ordered_base_qty::text AS qty,
              p.length_cm::text,
              p.width_cm::text,
              p.height_cm::text,
              p.weight_kg::text,
              p.is_fragile,
              p.is_stackable,
              p.allow_rotation
       FROM outbound_order_lines ool
       JOIN products p ON p.id = ool.product_id
       WHERE ool.order_id = $1`,
      [input.orderId],
    );

    const cartonTypes = await this.listCartonTypes(principal, input.warehouseId);
    const result = compute3DCartonizationPlan({
      items: linesRes.rows.map((r) => ({
        productId: r.product_id,
        skuCode: r.sku_code,
        qty: Number(r.qty),
        lengthCm: r.length_cm !== null ? Number(r.length_cm) : null,
        widthCm: r.width_cm !== null ? Number(r.width_cm) : null,
        heightCm: r.height_cm !== null ? Number(r.height_cm) : null,
        weightKg: r.weight_kg !== null ? Number(r.weight_kg) : null,
        isFragile: r.is_fragile,
        isStackable: r.is_stackable,
        allowRotation: r.allow_rotation,
      })),
      cartonTypes,
    });

    const planId = randomUUID();
    const planNumber = `CTN-${Date.now().toString(36).toUpperCase()}-${planId.slice(0, 4).toUpperCase()}`;
    const status = result.fits ? 'recommended' : 'failed';
    const selectedCodes = result.cartons.map((c) => c.cartonCode);

    await pool.query(
      `INSERT INTO cartonization_plans (
         id, plan_number, warehouse_id, client_id, order_id, pack_task_id,
         total_items_count, total_weight_kg, total_item_volume_cm3,
         recommended_cartons_count, status, selected_carton_codes,
         plan_payload, rejection_reasons, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::jsonb, $15)`,
      [
        planId,
        planNumber,
        input.warehouseId,
        order.client_id,
        input.orderId,
        input.packTaskId ?? null,
        result.totalItemsCount,
        result.totalWeightKg,
        result.totalItemVolumeCm3,
        result.cartons.length,
        status,
        JSON.stringify(selectedCodes),
        JSON.stringify({ cartons: result.cartons, missingDimensionSkus: result.missingDimensionSkus }),
        JSON.stringify(result.rejectionReasons),
        principal.userId,
      ],
    );

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'cartonization_plan', $2, $3, 'cartonization_recommended', $4, $5, 'cartonization', $6, $7::jsonb)`,
      [
        randomUUID(),
        planId,
        input.warehouseId,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify({ planNumber, status, selectedCodes }),
      ],
    );

    return {
      id: planId,
      planNumber,
      warehouseId: input.warehouseId,
      clientId: order.client_id,
      orderId: input.orderId,
      packTaskId: input.packTaskId ?? null,
      totalItemsCount: result.totalItemsCount,
      totalWeightKg: result.totalWeightKg,
      totalItemVolumeCm3: result.totalItemVolumeCm3,
      recommendedCartonsCount: result.cartons.length,
      status,
      selectedCartonCodes: selectedCodes,
      cartons: result.cartons,
      rejectionReasons: result.rejectionReasons,
      missingDimensionSkus: result.missingDimensionSkus,
      overrideReason: null,
      createdAt: new Date().toISOString(),
    };
  }

  public async decideCartonizationPlan(
    principal: RequestPrincipal,
    planId: string,
    input: DecideCartonizationPlanRequest,
    actor: AuditActorContext,
  ): Promise<CartonizationPlan> {
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      plan_number: string;
      warehouse_id: string;
      client_id: string | null;
      order_id: string | null;
      pack_task_id: string | null;
      total_items_count: number;
      total_weight_kg: string;
      total_item_volume_cm3: string;
      recommended_cartons_count: number;
      selected_carton_codes: string[];
      plan_payload: { cartons?: CartonizationPlan['cartons']; missingDimensionSkus?: string[] };
      rejection_reasons: CartonizationPlan['rejectionReasons'];
      created_at: Date;
    }>(`SELECT * FROM cartonization_plans WHERE id = $1`, [planId]);
    const row = res.rows[0];
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cartonization plan not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);

    const codes = input.selectedCartonCodes ?? row.selected_carton_codes;
    await pool.query(
      `UPDATE cartonization_plans
       SET status = $2,
           selected_carton_codes = $3::jsonb,
           override_reason = $4,
           decided_by = $5,
           decided_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [planId, input.decision, JSON.stringify(codes), input.overrideReason ?? null, principal.userId],
    );

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'cartonization_plan', $2, $3, 'cartonization_decided', $4, $5, 'cartonization', $6, $7::jsonb)`,
      [
        randomUUID(),
        planId,
        row.warehouse_id,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify(input),
      ],
    );

    return {
      id: row.id,
      planNumber: row.plan_number,
      warehouseId: row.warehouse_id,
      clientId: row.client_id,
      orderId: row.order_id,
      packTaskId: row.pack_task_id,
      totalItemsCount: row.total_items_count,
      totalWeightKg: Number(row.total_weight_kg),
      totalItemVolumeCm3: Number(row.total_item_volume_cm3),
      recommendedCartonsCount: row.recommended_cartons_count,
      status: input.decision,
      selectedCartonCodes: codes,
      cartons: row.plan_payload.cartons ?? [],
      rejectionReasons: row.rejection_reasons ?? [],
      missingDimensionSkus: row.plan_payload.missingDimensionSkus ?? [],
      overrideReason: input.overrideReason ?? null,
      createdAt: row.created_at.toISOString(),
    };
  }

  private async getCompartmentDetail(pool: DbPool, compartmentId: string): Promise<PutWallCompartment> {
    const res = await pool.query<{
      id: string;
      put_wall_id: string;
      warehouse_id: string;
      compartment_code: string;
      barcode_value: string;
      status: PutWallCompartment['status'];
      current_wave_id: string | null;
      current_order_id: string | null;
      current_order_number: string | null;
      current_client_id: string | null;
      assigned_at: Date | null;
      completed_at: Date | null;
      version: number;
    }>(
      `SELECT c.*, oo.order_number AS current_order_number
       FROM put_wall_compartments c
       LEFT JOIN outbound_orders oo ON oo.id = c.current_order_id
       WHERE c.id = $1`,
      [compartmentId],
    );
    const c = res.rows[0]!;
    const itemsRes = await pool.query<{
      id: string;
      compartment_id: string;
      order_id: string;
      order_line_id: string;
      pick_task_line_id: string;
      product_id: string;
      sku_code: string;
      product_name: string;
      expected_qty_base: string;
      placed_qty_base: string;
      status: PutWallItem['status'];
    }>(
      `SELECT pwi.*, p.sku_code, p.name AS product_name
       FROM put_wall_items pwi
       JOIN products p ON p.id = pwi.product_id
       WHERE pwi.compartment_id = $1 AND pwi.status <> 'released'
       ORDER BY p.sku_code ASC`,
      [compartmentId],
    );
    return {
      id: c.id,
      putWallId: c.put_wall_id,
      warehouseId: c.warehouse_id,
      compartmentCode: c.compartment_code,
      barcodeValue: c.barcode_value,
      status: c.status,
      currentWaveId: c.current_wave_id,
      currentOrderId: c.current_order_id,
      currentOrderNumber: c.current_order_number,
      currentClientId: c.current_client_id,
      assignedAt: c.assigned_at ? c.assigned_at.toISOString() : null,
      completedAt: c.completed_at ? c.completed_at.toISOString() : null,
      items: itemsRes.rows.map((r) => ({
        id: r.id,
        compartmentId: r.compartment_id,
        orderId: r.order_id,
        orderLineId: r.order_line_id,
        pickTaskLineId: r.pick_task_line_id,
        productId: r.product_id,
        skuCode: r.sku_code,
        productName: r.product_name,
        expectedQtyBase: Number(r.expected_qty_base),
        placedQtyBase: Number(r.placed_qty_base),
        status: r.status,
      })),
      version: c.version,
    };
  }
}
