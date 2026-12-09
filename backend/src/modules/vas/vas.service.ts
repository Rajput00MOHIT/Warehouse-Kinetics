import { randomUUID } from 'node:crypto';
import { withTransaction, type DbPool } from '../../db/connection.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh06Repository } from '../wh06/wh06.repository.js';
import { Wh13Service } from '../wh13/wh13.service.js';

export interface KitBomComponentItem {
  id: string;
  componentProductId: string;
  componentSku?: string;
  componentName?: string;
  qtyPerKit: number;
}

export interface KitBomItem {
  id: string;
  clientId: string;
  clientName?: string;
  parentProductId: string;
  parentSku?: string;
  parentName?: string;
  name: string;
  isActive: boolean;
  components: KitBomComponentItem[];
  createdAt: string;
}

export interface VasWorkOrderItem {
  id: string;
  workOrderNumber: string;
  warehouseId: string;
  warehouseCode?: string;
  clientId: string;
  clientName?: string;
  workType: 'kit_assembly' | 'relabeling' | 'bundling' | 'custom_vas';
  parentProductId: string | null;
  parentSku?: string | null;
  targetLocationId: string | null;
  quantity: number;
  status: 'draft' | 'in_progress' | 'completed' | 'cancelled';
  notes: string | null;
  completedAt: string | null;
  createdAt: string;
}

export class VasService {
  private readonly wh06Repo = new Wh06Repository();

  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    return this.pool;
  }

  public async listBoms(clientId?: string): Promise<KitBomItem[]> {
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      client_id: string;
      client_name: string;
      parent_product_id: string;
      parent_sku: string;
      parent_name: string;
      name: string;
      is_active: boolean;
      created_at: Date | string;
    }>(
      `SELECT kb.id, kb.client_id, c.display_name AS client_name,
              kb.parent_product_id, p.sku_code AS parent_sku, p.name AS parent_name,
              kb.name, kb.is_active, kb.created_at
       FROM kit_boms kb
       JOIN clients c ON c.id = kb.client_id
       JOIN products p ON p.id = kb.parent_product_id
       ${clientId ? 'WHERE kb.client_id = $1' : ''}
       ORDER BY kb.created_at DESC`,
      clientId ? [clientId] : [],
    );

    const bomIds = res.rows.map((r) => r.id);
    const compMap = new Map<string, KitBomComponentItem[]>();
    if (bomIds.length > 0) {
      const compRes = await pool.query<{
        id: string;
        bom_id: string;
        component_product_id: string;
        component_sku: string;
        component_name: string;
        qty_per_kit: string;
      }>(
        `SELECT kbc.id, kbc.bom_id, kbc.component_product_id,
                p.sku_code AS component_sku, p.name AS component_name, kbc.qty_per_kit::text
         FROM kit_bom_components kbc
         JOIN products p ON p.id = kbc.component_product_id
         WHERE kbc.bom_id = ANY($1::uuid[])`,
        [bomIds],
      );
      for (const c of compRes.rows) {
        const list = compMap.get(c.bom_id) ?? [];
        list.push({
          id: c.id,
          componentProductId: c.component_product_id,
          componentSku: c.component_sku,
          componentName: c.component_name,
          qtyPerKit: Number(c.qty_per_kit),
        });
        compMap.set(c.bom_id, list);
      }
    }

    return res.rows.map((r) => ({
      id: r.id,
      clientId: r.client_id,
      clientName: r.client_name,
      parentProductId: r.parent_product_id,
      parentSku: r.parent_sku,
      parentName: r.parent_name,
      name: r.name,
      isActive: r.is_active,
      components: compMap.get(r.id) ?? [],
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  public async upsertBom(
    input: {
      clientId: string;
      parentProductId: string;
      name: string;
      components: Array<{ componentProductId: string; qtyPerKit: number }>;
    },
    actor: AuditActorContext,
  ): Promise<KitBomItem> {
    const pool = this.requirePool();
    const bomId = await withTransaction(pool, async (tx) => {
      const existing = await tx.query<{ id: string }>(
        `SELECT id FROM kit_boms WHERE client_id = $1 AND parent_product_id = $2`,
        [input.clientId, input.parentProductId],
      );
      const id = existing.rows[0]?.id ?? randomUUID();
      if (existing.rows[0]) {
        await tx.query(
          `UPDATE kit_boms SET name = $2, is_active = true, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
          [id, input.name],
        );
        await tx.query(`DELETE FROM kit_bom_components WHERE bom_id = $1`, [id]);
      } else {
        await tx.query(
          `INSERT INTO kit_boms (id, client_id, parent_product_id, name, created_by)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, input.clientId, input.parentProductId, input.name, actor.actorId],
        );
      }
      for (const comp of input.components) {
        await tx.query(
          `INSERT INTO kit_bom_components (id, bom_id, component_product_id, qty_per_kit)
           VALUES ($1, $2, $3, $4)`,
          [randomUUID(), id, comp.componentProductId, comp.qtyPerKit],
        );
      }
      return id;
    });
    const boms = await this.listBoms(input.clientId);
    return boms.find((b) => b.id === bomId)!;
  }

  public async listWorkOrders(
    principal: RequestPrincipal,
    warehouseId?: string,
  ): Promise<VasWorkOrderItem[]> {
    const pool = this.requirePool();
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (warehouseId) {
      assertWarehouseScope(principal, warehouseId);
      params.push(warehouseId);
      conditions.push(`v.warehouse_id = $${params.length}`);
    } else if (!principal.hasGlobalWarehouseAccess) {
      if (principal.warehouseIds.length === 0) return [];
      params.push(principal.warehouseIds);
      conditions.push(`v.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await pool.query<{
      id: string;
      work_order_number: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      client_name: string;
      work_type: VasWorkOrderItem['workType'];
      parent_product_id: string | null;
      parent_sku: string | null;
      target_location_id: string | null;
      quantity: string;
      status: VasWorkOrderItem['status'];
      notes: string | null;
      completed_at: Date | string | null;
      created_at: Date | string;
    }>(
      `SELECT v.*, w.code AS warehouse_code, c.display_name AS client_name, p.sku_code AS parent_sku
       FROM vas_work_orders v
       JOIN warehouses w ON w.id = v.warehouse_id
       JOIN clients c ON c.id = v.client_id
       LEFT JOIN products p ON p.id = v.parent_product_id
       ${where}
       ORDER BY v.created_at DESC
       LIMIT 100`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      workOrderNumber: r.work_order_number,
      warehouseId: r.warehouse_id,
      warehouseCode: r.warehouse_code,
      clientId: r.client_id,
      clientName: r.client_name,
      workType: r.work_type,
      parentProductId: r.parent_product_id,
      parentSku: r.parent_sku,
      targetLocationId: r.target_location_id,
      quantity: Number(r.quantity),
      status: r.status,
      notes: r.notes,
      completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  public async createWorkOrder(
    principal: RequestPrincipal,
    input: {
      warehouseId: string;
      clientId: string;
      workType: VasWorkOrderItem['workType'];
      parentProductId?: string | null | undefined;
      targetLocationId?: string | null | undefined;
      quantity: number;
      notes?: string | null | undefined;
    },
    actor: AuditActorContext,
  ): Promise<VasWorkOrderItem> {
    const pool = this.requirePool();
    assertWarehouseScope(principal, input.warehouseId);
    const id = randomUUID();
    const num = `VAS-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${id.slice(0, 6).toUpperCase()}`;

    await pool.query(
      `INSERT INTO vas_work_orders (
         id, work_order_number, warehouse_id, client_id, work_type,
         parent_product_id, target_location_id, quantity, status, notes, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'draft', $9, $10)`,
      [
        id,
        num,
        input.warehouseId,
        input.clientId,
        input.workType,
        input.parentProductId ?? null,
        input.targetLocationId ?? null,
        input.quantity,
        input.notes ?? null,
        actor.actorId,
      ],
    );
    const all = await this.listWorkOrders(principal, input.warehouseId);
    return all.find((w) => w.id === id)!;
  }

  public async completeWorkOrder(
    principal: RequestPrincipal,
    workOrderId: string,
    actor: AuditActorContext,
  ): Promise<VasWorkOrderItem> {
    const pool = this.requirePool();
    const wo = await withTransaction(pool, async (tx) => {
      const res = await tx.query<{
        id: string;
        work_order_number: string;
        warehouse_id: string;
        client_id: string;
        work_type: VasWorkOrderItem['workType'];
        parent_product_id: string | null;
        target_location_id: string | null;
        quantity: string;
        status: string;
      }>(`SELECT * FROM vas_work_orders WHERE id = $1 FOR UPDATE`, [workOrderId]);
      const row = res.rows[0];
      if (!row) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'VAS work order not found.' });
      }
      assertWarehouseScope(principal, row.warehouse_id);
      if (row.status === 'completed' || row.status === 'cancelled') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Work order is already ${row.status}.` });
      }

      const kitQty = Number(row.quantity);
      // If kit_assembly with BOM & parentProductId, deduct components from available balances & credit parent kit
      if (row.work_type === 'kit_assembly' && row.parent_product_id) {
        const bomRes = await tx.query<{ id: string }>(
          `SELECT id FROM kit_boms WHERE client_id = $1 AND parent_product_id = $2 AND is_active = true`,
          [row.client_id, row.parent_product_id],
        );
        if (bomRes.rows[0]) {
          const compsRes = await tx.query<{ component_product_id: string; qty_per_kit: string }>(
            `SELECT component_product_id, qty_per_kit::text FROM kit_bom_components WHERE bom_id = $1`,
            [bomRes.rows[0].id],
          );
          for (const comp of compsRes.rows) {
            let need = kitQty * Number(comp.qty_per_kit);
            const balRes = await tx.query<{
              id: string;
              location_id: string;
              base_uom: string;
              batch_number: string | null;
              serial_number: string | null;
              expiry_date: string | null;
              on_hand_qty_base: string;
              reserved_qty_base: string;
            }>(
              `SELECT id, location_id, base_uom, batch_number, serial_number, expiry_date::text,
                      on_hand_qty_base::text, reserved_qty_base::text
               FROM inventory_balances
               WHERE warehouse_id = $1 AND client_id = $2 AND product_id = $3
                 AND stock_state = 'available' AND on_hand_qty_base > reserved_qty_base
               ORDER BY created_at ASC
               FOR UPDATE`,
              [row.warehouse_id, row.client_id, comp.component_product_id],
            );
            for (const b of balRes.rows) {
              if (need <= 0) break;
              const avail = Number(b.on_hand_qty_base) - Number(b.reserved_qty_base);
              const take = Math.min(avail, need);
              if (take > 0) {
                const after = Number(b.on_hand_qty_base) - take;
                await tx.query(
                  `UPDATE inventory_balances
                   SET on_hand_qty_base = on_hand_qty_base - $2, updated_at = CURRENT_TIMESTAMP
                   WHERE id = $1`,
                  [b.id, take],
                );
                await this.wh06Repo.insertLedgerEntry(tx, {
                  warehouseId: row.warehouse_id,
                  clientId: row.client_id,
                  productId: comp.component_product_id,
                  locationId: b.location_id,
                  balanceId: b.id,
                  baseUom: b.base_uom,
                  stockState: 'available',
                  batchNumber: b.batch_number,
                  serialNumber: b.serial_number,
                  expiryDate: b.expiry_date,
                  movementType: 'adjustment_out',
                  qtyDeltaBase: -take,
                  balanceAfterBase: after,
                  sourceModule: 'wh06',
                  sourceEntityType: 'vas_work_order',
                  sourceEntityId: row.id,
                  reasonCode: 'vas_kit_consume',
                  reasonNotes: `Kit assembly ${row.work_order_number}`,
                  idempotencyKey: null,
                  actorId: actor.actorId,
                  actorRole: actor.actorRole,
                });
                need -= take;
              }
            }
          }

          const targetLocId =
            row.target_location_id ??
            (
              await tx.query<{ id: string }>(
                `SELECT id FROM locations WHERE warehouse_id = $1 AND status = 'active' LIMIT 1`,
                [row.warehouse_id],
              )
            ).rows[0]?.id;

          if (targetLocId) {
            const prodRes = await tx.query<{ base_uom: string }>(
              `SELECT base_uom FROM products WHERE id = $1`,
              [row.parent_product_id],
            );
            const baseUom = prodRes.rows[0]?.base_uom ?? 'unit';
            const existingKitBal = await tx.query<{ id: string; on_hand_qty_base: string }>(
              `SELECT id, on_hand_qty_base::text FROM inventory_balances
               WHERE warehouse_id = $1 AND client_id = $2 AND product_id = $3 AND location_id = $4 AND stock_state = 'available'
               LIMIT 1 FOR UPDATE`,
              [row.warehouse_id, row.client_id, row.parent_product_id, targetLocId],
            );
            const before = existingKitBal.rows[0] ? Number(existingKitBal.rows[0].on_hand_qty_base) : 0;
            const kitBalanceId = existingKitBal.rows[0]?.id ?? randomUUID();
            if (existingKitBal.rows[0]) {
              await tx.query(
                `UPDATE inventory_balances SET on_hand_qty_base = on_hand_qty_base + $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
                [kitBalanceId, kitQty],
              );
            } else {
              await tx.query(
                `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base)
                 VALUES ($1, $2, $3, $4, $5, $6, 'available', $7, 0)`,
                [kitBalanceId, row.warehouse_id, row.client_id, row.parent_product_id, targetLocId, baseUom, kitQty],
              );
            }
            await this.wh06Repo.insertLedgerEntry(tx, {
              warehouseId: row.warehouse_id,
              clientId: row.client_id,
              productId: row.parent_product_id,
              locationId: targetLocId,
              balanceId: kitBalanceId,
              baseUom,
              stockState: 'available',
              batchNumber: null,
              serialNumber: null,
              expiryDate: null,
              movementType: 'adjustment_in',
              qtyDeltaBase: kitQty,
              balanceAfterBase: before + kitQty,
              sourceModule: 'wh06',
              sourceEntityType: 'vas_work_order',
              sourceEntityId: row.id,
              reasonCode: 'vas_kit_produce',
              reasonNotes: `Kit assembly ${row.work_order_number}`,
              idempotencyKey: null,
              actorId: actor.actorId,
              actorRole: actor.actorRole,
            });
          }
        }
      }

      await tx.query(
        `UPDATE vas_work_orders
         SET status = 'completed', completed_by = $2, completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [workOrderId, actor.actorId],
      );
      return row;
    });

    // Auto-emit WH-13 billable event for VAS work
    try {
      const wh13 = new Wh13Service(pool);
      await wh13.ingestBillableEvent(
        principal,
        {
          warehouseId: wo.warehouse_id,
          clientId: wo.client_id,
          sourceModule: 'wh06',
          sourceEntityType: 'vas_work_order',
          sourceEntityId: wo.id,
          activityType: 'vas_manual',
          billingUnit: 'unit',
          quantity: Number(wo.quantity),
          eventTimestamp: new Date().toISOString(),
          idempotencyKey: `vas-wo-complete:${wo.id}`,
        },
        actor,
      );
    } catch {
      // Non-blocking billing emission
    }

    const all = await this.listWorkOrders(principal, wo.warehouse_id);
    return all.find((w) => w.id === wo.id)!;
  }
}
