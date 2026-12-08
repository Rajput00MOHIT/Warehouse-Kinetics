import { randomUUID } from 'node:crypto';
import type {
  AddPalletItemInput,
  CreateInboundContainerInput,
  CreateInboundPalletInput,
  CreateQcInspectionInput,
  DecideQcInspectionInput,
  InboundContainer,
  InboundOpsOverview,
  InboundPallet,
  InboundPalletItem,
  InboundQcInspection,
  ReopenPalletInput,
  UpdateContainerStatusInput,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { validateBarcodeFormat } from '../wh03/wh03.barcode.utils.js';

function toIso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

export class InboundOpsService {
  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database unavailable.',
      });
    }
    return this.pool;
  }

  private assertWarehouseAccess(warehouseId: string, principal: RequestPrincipal): void {
    if (!principal.hasGlobalWarehouseAccess && !principal.warehouseIds.includes(warehouseId)) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'You do not have access to this warehouse.',
      });
    }
  }

  async getOverview(warehouseId: string, principal: RequestPrincipal): Promise<InboundOpsOverview> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = this.requirePool();

    const [cRes, pRes, qRes] = await Promise.all([
      pool.query<{ expected: string; active: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE status IN ('expected', 'arrived', 'gate_verified', 'dock_assigned'))::text AS expected,
           COUNT(*) FILTER (WHERE status IN ('ready_for_unloading', 'unloading_in_progress', 'partially_unloaded'))::text AS active
         FROM inbound_containers WHERE warehouse_id = $1`,
        [warehouseId],
      ),
      pool.query<{ open_cnt: string; closed_cnt: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'open')::text AS open_cnt,
           COUNT(*) FILTER (WHERE status IN ('closed', 'staged'))::text AS closed_cnt
         FROM inbound_pallets WHERE warehouse_id = $1`,
        [warehouseId],
      ),
      pool.query<{ pend: string; quar: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'pending' OR outcome = 'awaiting_further_inspection')::text AS pend,
           COALESCE(SUM(rejected_qty_base + quarantined_qty_base), 0)::text AS quar
         FROM inbound_qc_inspections WHERE warehouse_id = $1`,
        [warehouseId],
      ),
    ]);

    return {
      warehouseId,
      expectedContainers: Number(cRes.rows[0]?.expected ?? 0),
      activeUnloadingContainers: Number(cRes.rows[0]?.active ?? 0),
      openPallets: Number(pRes.rows[0]?.open_cnt ?? 0),
      closedPallets: Number(pRes.rows[0]?.closed_cnt ?? 0),
      pendingQcInspections: Number(qRes.rows[0]?.pend ?? 0),
      quarantinedOrRejectedQtyBase: Number(qRes.rows[0]?.quar ?? 0),
    };
  }

  async listContainers(
    warehouseId: string,
    principal: RequestPrincipal,
    status?: InboundContainer['status'],
    dbOverride?: DbPool,
  ): Promise<InboundContainer[]> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = dbOverride ?? this.requirePool();
    const params: unknown[] = [warehouseId];
    const conds = ['c.warehouse_id = $1'];
    if (status) {
      params.push(status);
      conds.push(`c.status = $${params.length}`);
    }

    const res = await pool.query<{
      id: string;
      warehouse_id: string;
      container_number: string;
      container_type: string;
      carrier_ref: string | null;
      seal_number: string | null;
      seal_verified: boolean;
      seal_discrepancy_notes: string | null;
      gate_pass_id: string | null;
      dock_location_id: string | null;
      dock_location_code: string | null;
      unloading_priority: 'normal' | 'high' | 'urgent';
      container_condition: InboundContainer['containerCondition'];
      status: InboundContainer['status'];
      notes: string | null;
      version: number;
      created_at: Date | string;
      updated_at: Date | string;
      order_ids: string[] | null;
    }>(
      `SELECT c.*, l.location_code AS dock_location_code,
              COALESCE(ARRAY_AGG(ico.inbound_order_id) FILTER (WHERE ico.inbound_order_id IS NOT NULL), '{}') AS order_ids
       FROM inbound_containers c
       LEFT JOIN locations l ON l.id = c.dock_location_id
       LEFT JOIN inbound_container_orders ico ON ico.container_id = c.id
       WHERE ${conds.join(' AND ')}
       GROUP BY c.id, l.location_code
       ORDER BY c.created_at DESC
       LIMIT 200`,
      params,
    );

    return res.rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouse_id,
      containerNumber: r.container_number,
      containerType: r.container_type,
      carrierRef: r.carrier_ref,
      sealNumber: r.seal_number,
      sealVerified: r.seal_verified,
      sealDiscrepancyNotes: r.seal_discrepancy_notes,
      gatePassId: r.gate_pass_id,
      dockLocationId: r.dock_location_id,
      dockLocationCode: r.dock_location_code,
      unloadingPriority: r.unloading_priority,
      containerCondition: r.container_condition,
      status: r.status,
      inboundOrderIds: r.order_ids ?? [],
      notes: r.notes,
      version: r.version,
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    }));
  }

  async createContainer(
    input: CreateInboundContainerInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundContainer> {
    this.assertWarehouseAccess(input.warehouseId, principal);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      if (input.dockLocationId) {
        const dockRes = await tx.query<{ status: string }>(
          `SELECT status FROM locations WHERE id = $1 AND warehouse_id = $2`,
          [input.dockLocationId, input.warehouseId],
        );
        if (!dockRes.rows[0] || dockRes.rows[0].status !== 'active') {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Assigned dock location must be active and belong to this warehouse.',
          });
        }
      }

      const id = randomUUID();
      try {
        await tx.query(
          `INSERT INTO inbound_containers (
             id, warehouse_id, container_number, container_type, carrier_ref, seal_number,
             gate_pass_id, dock_location_id, unloading_priority, status, notes, created_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            id,
            input.warehouseId,
            input.containerNumber,
            input.containerType,
            input.carrierRef ?? null,
            input.sealNumber ?? null,
            input.gatePassId ?? null,
            input.dockLocationId ?? null,
            input.unloadingPriority,
            input.dockLocationId ? 'dock_assigned' : 'expected',
            input.notes ?? null,
            actor.actorId,
          ],
        );
      } catch (err: unknown) {
        if ((err as { code?: string }).code === '23505') {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Active container "${input.containerNumber}" is already registered in this warehouse.`,
          });
        }
        throw err;
      }

      if (input.inboundOrderIds.length > 0) {
        const orderCheck = await tx.query<{ id: string; warehouse_id: string }>(
          `SELECT id, warehouse_id FROM inbound_orders WHERE id = ANY($1::uuid[])`,
          [input.inboundOrderIds],
        );
        const validIds = new Set(
          orderCheck.rows.filter((r) => r.warehouse_id === input.warehouseId).map((r) => r.id),
        );
        for (const orderId of input.inboundOrderIds) {
          if (!validIds.has(orderId)) {
            throw new AppError({
              statusCode: 400,
              code: 'VALIDATION_ERROR',
              message: `Inbound order ${orderId} does not exist in this warehouse.`,
            });
          }
        }
      }

      for (const orderId of input.inboundOrderIds) {
        await tx.query(
          `INSERT INTO inbound_container_orders (id, container_id, inbound_order_id)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [randomUUID(), id, orderId],
        );
      }

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, new_value, request_id)
         VALUES ($1, 'inbound_container', $2, $3, 'inbound_container.created', $4, $5, $6::jsonb, $7)`,
        [randomUUID(), id, input.warehouseId, actor.actorId, actor.actorRole, JSON.stringify(input), actor.requestId],
      );

      const list = await this.listContainers(
        input.warehouseId,
        principal,
        undefined,
        tx as unknown as DbPool,
      );
      return list.find((c) => c.id === id)!;
    });
  }

  async updateContainerStatus(
    containerId: string,
    input: UpdateContainerStatusInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundContainer> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const curRes = await tx.query<{
        id: string;
        warehouse_id: string;
        status: InboundContainer['status'];
        version: number;
      }>(`SELECT id, warehouse_id, status, version FROM inbound_containers WHERE id = $1 FOR UPDATE`, [
        containerId,
      ]);
      const cur = curRes.rows[0];
      if (!cur) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Container not found.' });
      }
      this.assertWarehouseAccess(cur.warehouse_id, principal);

      if (input.expectedVersion !== undefined && cur.version !== input.expectedVersion) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Container was modified concurrently. Refresh and retry.',
        });
      }
      if (cur.status === 'closed' || cur.status === 'cancelled') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot transition container from terminal status "${cur.status}".`,
        });
      }

      if (input.dockLocationId) {
        const dockRes = await tx.query<{ status: string }>(
          `SELECT status FROM locations WHERE id = $1 AND warehouse_id = $2`,
          [input.dockLocationId, cur.warehouse_id],
        );
        if (!dockRes.rows[0] || dockRes.rows[0].status !== 'active') {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Assigned dock location must be active.',
          });
        }
      }

      await tx.query(
        `UPDATE inbound_containers
         SET status = $2::varchar,
             dock_location_id = COALESCE($3::uuid, dock_location_id),
             seal_verified = COALESCE($4::boolean, seal_verified),
             seal_discrepancy_notes = COALESCE($5::text, seal_discrepancy_notes),
             container_condition = COALESCE($6::varchar, container_condition),
             notes = COALESCE($7::text, notes),
             arrived_at = CASE WHEN $2::varchar = 'arrived' THEN COALESCE(arrived_at, now()) ELSE arrived_at END,
             unloading_started_at = CASE WHEN $2::varchar = 'unloading_in_progress' THEN COALESCE(unloading_started_at, now()) ELSE unloading_started_at END,
             unloaded_at = CASE WHEN $2::varchar = 'unloaded' THEN COALESCE(unloaded_at, now()) ELSE unloaded_at END,
             version = version + 1,
             updated_at = now()
         WHERE id = $1`,
        [
          containerId,
          input.status,
          input.dockLocationId ?? null,
          input.sealVerified ?? null,
          input.sealDiscrepancyNotes ?? null,
          input.containerCondition ?? null,
          input.notes ?? null,
        ],
      );

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, new_value, request_id)
         VALUES ($1, 'inbound_container', $2, $3, 'inbound_container.status_updated', $4, $5, $6::jsonb, $7)`,
        [
          randomUUID(),
          containerId,
          cur.warehouse_id,
          actor.actorId,
          actor.actorRole,
          JSON.stringify(input),
          actor.requestId,
        ],
      );

      const list = await this.listContainers(
        cur.warehouse_id,
        principal,
        undefined,
        tx as unknown as DbPool,
      );
      return list.find((c) => c.id === containerId)!;
    });
  }

  async listPallets(
    warehouseId: string,
    principal: RequestPrincipal,
    status?: InboundPallet['status'],
    dbOverride?: DbPool,
  ): Promise<InboundPallet[]> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = dbOverride ?? this.requirePool();
    const params: unknown[] = [warehouseId];
    const conds = ['p.warehouse_id = $1'];
    if (status) {
      params.push(status);
      conds.push(`p.status = $${params.length}`);
    }

    const pRes = await pool.query<{
      id: string;
      warehouse_id: string;
      container_id: string | null;
      receipt_id: string | null;
      pallet_number: string;
      sscc_code: string | null;
      is_mixed_sku_allowed: boolean;
      pallet_condition: InboundPallet['palletCondition'];
      gross_weight_kg: string | null;
      tare_weight_kg: string | null;
      staging_location_id: string | null;
      staging_location_code: string | null;
      status: InboundPallet['status'];
      reopen_reason: string | null;
      version: number;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT p.*, l.location_code AS staging_location_code
       FROM inbound_pallets p
       LEFT JOIN locations l ON l.id = p.staging_location_id
       WHERE ${conds.join(' AND ')}
       ORDER BY p.created_at DESC
       LIMIT 200`,
      params,
    );

    if (pRes.rows.length === 0) return [];
    const palletIds = pRes.rows.map((r) => r.id);

    const iRes = await pool.query<{
      id: string;
      pallet_id: string;
      receipt_line_id: string | null;
      product_id: string;
      sku_code: string;
      product_name: string;
      packaging_level: string;
      qty_base: string | number;
      batch_number: string | null;
      expiry_date: Date | string | null;
      serial_number: string | null;
    }>(
      `SELECT pi.*, pr.sku_code, pr.name AS product_name
       FROM inbound_pallet_items pi
       JOIN products pr ON pr.id = pi.product_id
       WHERE pi.pallet_id = ANY($1::uuid[])
       ORDER BY pi.created_at ASC`,
      [palletIds],
    );

    const itemsByPallet = new Map<string, InboundPalletItem[]>();
    for (const r of iRes.rows) {
      const arr = itemsByPallet.get(r.pallet_id) ?? [];
      arr.push({
        id: r.id,
        palletId: r.pallet_id,
        receiptLineId: r.receipt_line_id,
        productId: r.product_id,
        skuCode: r.sku_code,
        productName: r.product_name,
        packagingLevel: r.packaging_level,
        qtyBase: Number(r.qty_base),
        batchNumber: r.batch_number,
        expiryDate: r.expiry_date ? toIso(r.expiry_date).slice(0, 10) : null,
        serialNumber: r.serial_number,
      });
      itemsByPallet.set(r.pallet_id, arr);
    }

    return pRes.rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouse_id,
      containerId: r.container_id,
      receiptId: r.receipt_id,
      palletNumber: r.pallet_number,
      ssccCode: r.sscc_code,
      isMixedSkuAllowed: r.is_mixed_sku_allowed,
      palletCondition: r.pallet_condition,
      grossWeightKg: r.gross_weight_kg ? Number(r.gross_weight_kg) : null,
      tareWeightKg: r.tare_weight_kg ? Number(r.tare_weight_kg) : null,
      stagingLocationId: r.staging_location_id,
      stagingLocationCode: r.staging_location_code,
      status: r.status,
      reopenReason: r.reopen_reason,
      items: itemsByPallet.get(r.id) ?? [],
      version: r.version,
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    }));
  }

  async createPallet(
    input: CreateInboundPalletInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundPallet> {
    this.assertWarehouseAccess(input.warehouseId, principal);
    if (input.ssccCode) {
      const ssccErr = validateBarcodeFormat(input.ssccCode, 'SSCC');
      if (ssccErr) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: ssccErr,
        });
      }
    }
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const id = randomUUID();
      try {
        await tx.query(
          `INSERT INTO inbound_pallets (
             id, warehouse_id, container_id, receipt_id, pallet_number, sscc_code,
             is_mixed_sku_allowed, pallet_condition, gross_weight_kg, tare_weight_kg,
             staging_location_id, created_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            id,
            input.warehouseId,
            input.containerId ?? null,
            input.receiptId ?? null,
            input.palletNumber,
            input.ssccCode ?? null,
            input.isMixedSkuAllowed,
            input.palletCondition,
            input.grossWeightKg ?? null,
            input.tareWeightKg ?? null,
            input.stagingLocationId ?? null,
            actor.actorId,
          ],
        );
      } catch (err: unknown) {
        if ((err as { code?: string }).code === '23505') {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Pallet number or SSCC already exists in this warehouse.',
          });
        }
        throw err;
      }

      const list = await this.listPallets(
        input.warehouseId,
        principal,
        undefined,
        tx as unknown as DbPool,
      );
      return list.find((p) => p.id === id)!;
    });
  }

  async addPalletItem(
    palletId: string,
    input: AddPalletItemInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundPallet> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const pRes = await tx.query<{
        id: string;
        warehouse_id: string;
        status: string;
        is_mixed_sku_allowed: boolean;
      }>(
        `SELECT id, warehouse_id, status, is_mixed_sku_allowed FROM inbound_pallets WHERE id = $1 FOR UPDATE`,
        [palletId],
      );
      const pallet = pRes.rows[0];
      if (!pallet) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pallet not found.' });
      }
      this.assertWarehouseAccess(pallet.warehouse_id, principal);
      if (pallet.status !== 'open') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot assign items to pallet in "${pallet.status}" status.`,
        });
      }

      if (!pallet.is_mixed_sku_allowed) {
        const otherRes = await tx.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM inbound_pallet_items WHERE pallet_id = $1 AND product_id <> $2`,
          [palletId, input.productId],
        );
        if (Number(otherRes.rows[0]?.cnt ?? 0) > 0) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Mixed-SKU items are not permitted on this single-SKU pallet.',
          });
        }
      }

      if (input.receiptLineId) {
        const rlRes = await tx.query<{ accepted_base_qty: string | number }>(
          `SELECT accepted_base_qty FROM receipt_lines WHERE id = $1`,
          [input.receiptLineId],
        );
        const rl = rlRes.rows[0];
        if (!rl) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt line not found.' });
        }
        const assignedRes = await tx.query<{ sum: string }>(
          `SELECT COALESCE(SUM(qty_base), 0)::text AS sum FROM inbound_pallet_items WHERE receipt_line_id = $1`,
          [input.receiptLineId],
        );
        const alreadyAssigned = Number(assignedRes.rows[0]?.sum ?? 0);
        if (alreadyAssigned + input.qtyBase > Number(rl.accepted_base_qty)) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Palletized quantity exceeds verified receipt line accepted quantity.',
          });
        }
      }

      // Prevent duplicate serial/lot+product entry on same pallet
      const dupRes = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM inbound_pallet_items
         WHERE pallet_id = $1 AND product_id = $2
           AND COALESCE(batch_number, '') = COALESCE($3, '')
           AND COALESCE(serial_number, '') = COALESCE($4, '')`,
        [palletId, input.productId, input.batchNumber ?? null, input.serialNumber ?? null],
      );
      if (Number(dupRes.rows[0]?.cnt ?? 0) > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Duplicate item/batch/serial assignment on this pallet.',
        });
      }

      await tx.query(
        `INSERT INTO inbound_pallet_items (
           id, pallet_id, receipt_line_id, product_id, packaging_level, qty_base, batch_number, expiry_date, serial_number
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          randomUUID(),
          palletId,
          input.receiptLineId ?? null,
          input.productId,
          input.packagingLevel,
          input.qtyBase,
          input.batchNumber ?? null,
          input.expiryDate ?? null,
          input.serialNumber ?? null,
        ],
      );

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, new_value, request_id)
         VALUES ($1, 'inbound_pallet', $2, $3, 'inbound_pallet.item_added', $4, $5, $6::jsonb, $7)`,
        [randomUUID(), palletId, pallet.warehouse_id, actor.actorId, actor.actorRole, JSON.stringify(input), actor.requestId],
      );

      const list = await this.listPallets(
        pallet.warehouse_id,
        principal,
        undefined,
        tx as unknown as DbPool,
      );
      return list.find((p) => p.id === palletId)!;
    });
  }

  async closePallet(
    palletId: string,
    expectedVersion: number | undefined,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundPallet> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const pRes = await tx.query<{ id: string; warehouse_id: string; status: string; version: number }>(
        `SELECT id, warehouse_id, status, version FROM inbound_pallets WHERE id = $1 FOR UPDATE`,
        [palletId],
      );
      const pallet = pRes.rows[0];
      if (!pallet) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pallet not found.' });
      }
      this.assertWarehouseAccess(pallet.warehouse_id, principal);
      if (expectedVersion !== undefined && pallet.version !== expectedVersion) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Pallet modified concurrently.' });
      }
      if (pallet.status !== 'open') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Only open pallets can be closed.' });
      }

      await tx.query(
        `UPDATE inbound_pallets
         SET status = 'closed', closed_by = $2, closed_at = now(), version = version + 1, updated_at = now()
         WHERE id = $1`,
        [palletId, actor.actorId],
      );

      const list = await this.listPallets(
        pallet.warehouse_id,
        principal,
        undefined,
        tx as unknown as DbPool,
      );
      return list.find((p) => p.id === palletId)!;
    });
  }

  async reopenPallet(
    palletId: string,
    input: ReopenPalletInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundPallet> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const pRes = await tx.query<{ id: string; warehouse_id: string; status: string; version: number }>(
        `SELECT id, warehouse_id, status, version FROM inbound_pallets WHERE id = $1 FOR UPDATE`,
        [palletId],
      );
      const pallet = pRes.rows[0];
      if (!pallet) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pallet not found.' });
      }
      this.assertWarehouseAccess(pallet.warehouse_id, principal);
      if (input.expectedVersion !== undefined && pallet.version !== input.expectedVersion) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Pallet modified concurrently.' });
      }
      if (pallet.status !== 'closed') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Only closed pallets can be reopened.' });
      }

      await tx.query(
        `UPDATE inbound_pallets
         SET status = 'open', reopen_reason = $2, version = version + 1, updated_at = now()
         WHERE id = $1`,
        [palletId, input.reason],
      );

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, reason, request_id)
         VALUES ($1, 'inbound_pallet', $2, $3, 'inbound_pallet.reopened', $4, $5, $6, $7)`,
        [randomUUID(), palletId, pallet.warehouse_id, actor.actorId, actor.actorRole, input.reason, actor.requestId],
      );

      const list = await this.listPallets(
        pallet.warehouse_id,
        principal,
        undefined,
        tx as unknown as DbPool,
      );
      return list.find((p) => p.id === palletId)!;
    });
  }

  async listQcInspections(
    warehouseId: string,
    principal: RequestPrincipal,
    status?: InboundQcInspection['status'],
    dbOverride?: DbPool,
  ): Promise<InboundQcInspection[]> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = dbOverride ?? this.requirePool();
    const params: unknown[] = [warehouseId];
    const conds = ['q.warehouse_id = $1'];
    if (status) {
      params.push(status);
      conds.push(`q.status = $${params.length}`);
    }

    const res = await pool.query<{
      id: string;
      warehouse_id: string;
      container_id: string | null;
      receipt_id: string | null;
      receipt_line_id: string | null;
      pallet_id: string | null;
      product_id: string;
      sku_code: string;
      inspection_type: InboundQcInspection['inspectionType'];
      expected_value: string | null;
      observed_value: string | null;
      inspected_qty_base: string | number;
      accepted_qty_base: string | number;
      rejected_qty_base: string | number;
      quarantined_qty_base: string | number;
      outcome: InboundQcInspection['outcome'];
      reason_code: string | null;
      notes: string | null;
      evidence_urls: string[] | null;
      status: InboundQcInspection['status'];
      version: number;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT q.*, pr.sku_code
       FROM inbound_qc_inspections q
       JOIN products pr ON pr.id = q.product_id
       WHERE ${conds.join(' AND ')}
       ORDER BY q.created_at DESC
       LIMIT 200`,
      params,
    );

    return res.rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouse_id,
      containerId: r.container_id,
      receiptId: r.receipt_id,
      receiptLineId: r.receipt_line_id,
      palletId: r.pallet_id,
      productId: r.product_id,
      skuCode: r.sku_code,
      inspectionType: r.inspection_type,
      expectedValue: r.expected_value,
      observedValue: r.observed_value,
      inspectedQtyBase: Number(r.inspected_qty_base),
      acceptedQtyBase: Number(r.accepted_qty_base),
      rejectedQtyBase: Number(r.rejected_qty_base),
      quarantinedQtyBase: Number(r.quarantined_qty_base),
      outcome: r.outcome,
      reasonCode: r.reason_code,
      notes: r.notes,
      evidenceUrls: r.evidence_urls ?? [],
      status: r.status,
      version: r.version,
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    }));
  }

  async createQcInspection(
    input: CreateQcInspectionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundQcInspection> {
    this.assertWarehouseAccess(input.warehouseId, principal);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const id = randomUUID();
      const status =
        input.outcome === 'awaiting_further_inspection' ||
        input.outcome === 'rejected' ||
        input.outcome === 'quarantined'
          ? 'pending'
          : 'completed';

      await tx.query(
        `INSERT INTO inbound_qc_inspections (
           id, warehouse_id, container_id, receipt_id, receipt_line_id, pallet_id, product_id,
           inspection_type, expected_value, observed_value,
           inspected_qty_base, accepted_qty_base, rejected_qty_base, quarantined_qty_base,
           outcome, reason_code, notes, evidence_urls, inspector_id, status
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20)`,
        [
          id,
          input.warehouseId,
          input.containerId ?? null,
          input.receiptId ?? null,
          input.receiptLineId ?? null,
          input.palletId ?? null,
          input.productId,
          input.inspectionType,
          input.expectedValue ?? null,
          input.observedValue ?? null,
          input.inspectedQtyBase,
          input.acceptedQtyBase,
          input.rejectedQtyBase,
          input.quarantinedQtyBase,
          input.outcome,
          input.reasonCode ?? null,
          input.notes ?? null,
          JSON.stringify(input.evidenceUrls),
          actor.actorId,
          status,
        ],
      );

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, new_value, request_id)
         VALUES ($1, 'inbound_qc_inspection', $2, $3, 'inbound_qc.recorded', $4, $5, $6::jsonb, $7)`,
        [randomUUID(), id, input.warehouseId, actor.actorId, actor.actorRole, JSON.stringify(input), actor.requestId],
      );

      const list = await this.listQcInspections(
        input.warehouseId,
        principal,
        undefined,
        tx as unknown as DbPool,
      );
      return list.find((q) => q.id === id)!;
    });
  }

  async decideQcInspection(
    inspectionId: string,
    input: DecideQcInspectionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundQcInspection> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const qRes = await tx.query<{
        id: string;
        warehouse_id: string;
        inspector_id: string;
        status: string;
        version: number;
      }>(`SELECT id, warehouse_id, inspector_id, status, version FROM inbound_qc_inspections WHERE id = $1 FOR UPDATE`, [
        inspectionId,
      ]);
      const qc = qRes.rows[0];
      if (!qc) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'QC inspection not found.' });
      }
      this.assertWarehouseAccess(qc.warehouse_id, principal);
      if (qc.status !== 'pending') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `QC inspection decision is final (current status: ${qc.status}).`,
        });
      }
      if (input.expectedVersion !== undefined && qc.version !== input.expectedVersion) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'QC inspection modified concurrently.' });
      }
      if (qc.inspector_id === actor.actorId) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Inspector cannot self-approve or self-reject a QC inspection.',
        });
      }

      await tx.query(
        `UPDATE inbound_qc_inspections
         SET status = $2, notes = COALESCE($3, notes), approved_by = $4, approved_at = now(), version = version + 1, updated_at = now()
         WHERE id = $1`,
        [inspectionId, input.decision, input.notes ?? null, actor.actorId],
      );

      const list = await this.listQcInspections(
        qc.warehouse_id,
        principal,
        undefined,
        tx as unknown as DbPool,
      );
      return list.find((q) => q.id === inspectionId)!;
    });
  }
}
