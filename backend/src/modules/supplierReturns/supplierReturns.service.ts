import { randomUUID } from 'node:crypto';
import type {
  CreateSupplierReturnInput,
  Role,
  SupplierReturnLine,
  SupplierReturnOrder,
  SupplierReturnVersionInput,
} from '@ops/contracts';
import { WH12_EXECUTE_ROLES, WH12_MANAGE_ROLES, WH12_READ_ROLES } from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { withTransaction } from '../../db/connection.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';

function toIso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function assertHasRole(principal: RequestPrincipal, allowed: readonly Role[]): void {
  if (!principal.roles.some((r) => allowed.includes(r))) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'Insufficient role permissions for supplier return operation.',
    });
  }
}

export class SupplierReturnsService {
  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database pool is not configured.',
      });
    }
    return this.pool;
  }

  private mapLine(r: Record<string, any>): SupplierReturnLine {
    return {
      id: r.id,
      supplierReturnId: r.supplier_return_id,
      productId: r.product_id,
      skuCode: r.sku_code ?? undefined,
      locationId: r.location_id,
      locationCode: r.location_code ?? undefined,
      stockState: r.stock_state,
      batchNumber: r.batch_number,
      qtyBase: Number(r.qty_base),
      unitCost: Number(r.unit_cost),
      lineDebitAmount: Number(r.line_debit_amount),
      ledgerEntryId: r.ledger_entry_id,
      reasonNotes: r.reason_notes,
    };
  }

  private mapOrder(r: Record<string, any>, lines?: SupplierReturnLine[]): SupplierReturnOrder {
    return {
      id: r.id,
      returnNumber: r.return_number,
      warehouseId: r.warehouse_id,
      clientId: r.client_id,
      supplierName: r.supplier_name,
      sourceInboundOrderId: r.source_inbound_order_id,
      sourceDamageIncidentId: r.source_damage_incident_id,
      status: r.status,
      reasonCode: r.reason_code,
      notes: r.notes,
      totalQtyBase: Number(r.total_qty_base),
      totalDebitAmount: Number(r.total_debit_amount),
      currency: r.currency,
      debitNoteNumber: r.debit_note_number,
      requestedBy: r.requested_by,
      approvedBy: r.approved_by,
      approvedAt: r.approved_at ? toIso(r.approved_at) : null,
      shippedBy: r.shipped_by,
      shippedAt: r.shipped_at ? toIso(r.shipped_at) : null,
      debitIssuedBy: r.debit_issued_by,
      debitIssuedAt: r.debit_issued_at ? toIso(r.debit_issued_at) : null,
      settledBy: r.settled_by,
      settledAt: r.settled_at ? toIso(r.settled_at) : null,
      version: Number(r.version),
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
      ...(lines ? { lines } : {}),
    };
  }

  async listSupplierReturns(warehouseId: string, principal: RequestPrincipal): Promise<SupplierReturnOrder[]> {
    assertHasRole(principal, WH12_READ_ROLES);
    assertWarehouseScope(principal, warehouseId);
    const pool = this.requirePool();

    const res = await pool.query(
      `SELECT * FROM supplier_return_orders WHERE warehouse_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [warehouseId],
    );
    return res.rows.map((r) => this.mapOrder(r));
  }

  async getSupplierReturn(id: string, principal: RequestPrincipal): Promise<SupplierReturnOrder> {
    assertHasRole(principal, WH12_READ_ROLES);
    const pool = this.requirePool();

    const ordRes = await pool.query(`SELECT * FROM supplier_return_orders WHERE id = $1`, [id]);
    if (ordRes.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Supplier return not found.' });
    }
    const ord = ordRes.rows[0]!;
    assertWarehouseScope(principal, ord.warehouse_id);

    const linesRes = await pool.query(
      `SELECT l.*, p.sku_code, loc.location_code
       FROM supplier_return_lines l
       JOIN products p ON p.id = l.product_id
       JOIN locations loc ON loc.id = l.location_id
       WHERE l.supplier_return_id = $1
       ORDER BY l.created_at ASC`,
      [id],
    );

    return this.mapOrder(ord, linesRes.rows.map((r) => this.mapLine(r)));
  }

  async createSupplierReturn(
    input: CreateSupplierReturnInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<SupplierReturnOrder> {
    assertHasRole(principal, WH12_EXECUTE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    return withTransaction(this.requirePool(), async (tx) => {
      const alloc = await tx.query(
        `SELECT 1 FROM client_warehouse_allocations WHERE client_id = $1 AND warehouse_id = $2 AND is_active = true`,
        [input.clientId, input.warehouseId],
      );
      if (alloc.rows.length === 0) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Client is not actively allocated to this warehouse.',
        });
      }

      const id = randomUUID();
      const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const returnNumber = `SRET-${ymd}-${id.slice(0, 6).toUpperCase()}`;

      let totalQty = 0;
      let totalDebit = 0;
      for (const l of input.lines) {
        totalQty = Math.round((totalQty + l.qtyBase) * 10000) / 10000;
        totalDebit = Math.round((totalDebit + l.qtyBase * l.unitCost) * 100) / 100;
      }

      await tx.query(
        `INSERT INTO supplier_return_orders (
           id, return_number, warehouse_id, client_id, supplier_name,
           source_inbound_order_id, source_damage_incident_id,
           status, reason_code, notes, total_qty_base, total_debit_amount,
           currency, requested_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', $8, $9, $10, $11, $12, $13)`,
        [
          id,
          returnNumber,
          input.warehouseId,
          input.clientId,
          input.supplierName,
          input.sourceInboundOrderId ?? null,
          input.sourceDamageIncidentId ?? null,
          input.reasonCode,
          input.notes ?? null,
          totalQty,
          totalDebit,
          input.currency.toUpperCase(),
          actor.actorId,
        ],
      );

      for (const l of input.lines) {
        const lineDebit = Math.round(l.qtyBase * l.unitCost * 100) / 100;
        await tx.query(
          `INSERT INTO supplier_return_lines (
             id, supplier_return_id, warehouse_id, client_id, product_id,
             location_id, stock_state, batch_number, qty_base, unit_cost,
             line_debit_amount, reason_notes
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            randomUUID(),
            id,
            input.warehouseId,
            input.clientId,
            l.productId,
            l.locationId,
            l.stockState,
            l.batchNumber ?? null,
            l.qtyBase,
            l.unitCost,
            lineDebit,
            l.reasonNotes ?? null,
          ],
        );
      }

      const ordRes = await tx.query(`SELECT * FROM supplier_return_orders WHERE id = $1`, [id]);
      const linesRes = await tx.query(`SELECT * FROM supplier_return_lines WHERE supplier_return_id = $1`, [id]);
      return this.mapOrder(ordRes.rows[0]!, linesRes.rows.map((r) => this.mapLine(r)));
    });
  }

  async approveSupplierReturn(
    id: string,
    input: SupplierReturnVersionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<SupplierReturnOrder> {
    assertHasRole(principal, WH12_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const ordRes = await tx.query<Record<string, any>>(
        `SELECT * FROM supplier_return_orders WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (ordRes.rows.length === 0) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Supplier return not found.' });
      }
      const ord = ordRes.rows[0]!;
      assertWarehouseScope(principal, ord.warehouse_id);

      if (Number(ord.version) !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Supplier return version mismatch.' });
      }
      if (ord.status !== 'draft') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only draft supplier returns can be approved (current: '${ord.status}').`,
        });
      }
      if (ord.requested_by === actor.actorId) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Self-approval of supplier return is not permitted.',
        });
      }

      const upd = await tx.query(
        `UPDATE supplier_return_orders
         SET status = 'approved',
             approved_by = $2,
             approved_at = CURRENT_TIMESTAMP,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [id, actor.actorId],
      );
      return this.mapOrder(upd.rows[0]!);
    });
  }

  async shipSupplierReturn(
    id: string,
    input: SupplierReturnVersionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<SupplierReturnOrder> {
    assertHasRole(principal, WH12_EXECUTE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const ordRes = await tx.query<Record<string, any>>(
        `SELECT * FROM supplier_return_orders WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (ordRes.rows.length === 0) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Supplier return not found.' });
      }
      const ord = ordRes.rows[0]!;
      assertWarehouseScope(principal, ord.warehouse_id);

      if (Number(ord.version) !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Supplier return version mismatch.' });
      }
      if (ord.status !== 'approved') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Supplier return must be approved before shipping (current: '${ord.status}').`,
        });
      }

      const linesRes = await tx.query<Record<string, any>>(
        `SELECT l.*, p.base_uom
         FROM supplier_return_lines l
         JOIN products p ON p.id = l.product_id
         WHERE l.supplier_return_id = $1`,
        [id],
      );

      for (const line of linesRes.rows) {
        const balRes = await tx.query<Record<string, any>>(
          `SELECT id, on_hand_qty_base, reserved_qty_base, serial_number, expiry_date
           FROM inventory_balances
           WHERE warehouse_id = $1 AND client_id = $2 AND product_id = $3
             AND location_id = $4 AND stock_state = $5
             AND COALESCE(batch_number, '') = COALESCE($6, '')
           ORDER BY created_at ASC
           LIMIT 1
           FOR UPDATE`,
          [
            ord.warehouse_id,
            ord.client_id,
            line.product_id,
            line.location_id,
            line.stock_state,
            line.batch_number,
          ],
        );
        if (balRes.rows.length === 0) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `No matching ${line.stock_state} inventory balance found for supplier return line.`,
          });
        }
        const bal = balRes.rows[0]!;
        const avail = Number(bal.on_hand_qty_base) - Number(bal.reserved_qty_base);
        const qty = Number(line.qty_base);
        if (avail < qty) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Insufficient available ${line.stock_state} stock (${avail}) for return qty (${qty}).`,
          });
        }

        const newOnHand = Math.round((Number(bal.on_hand_qty_base) - qty) * 10000) / 10000;
        await tx.query(
          `UPDATE inventory_balances SET on_hand_qty_base = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
          [bal.id, newOnHand],
        );

        const ledgerId = randomUUID();
        const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const entryNumber = `LED-${ymd}-${ledgerId.slice(0, 8).toUpperCase()}`;
        await tx.query(
          `INSERT INTO inventory_ledger_entries (
             id, entry_number, warehouse_id, client_id, product_id, location_id,
             balance_id, base_uom, stock_state, batch_number, serial_number, expiry_date,
             movement_type, qty_delta_base, balance_after_base,
             source_module, source_entity_type, source_entity_id,
             reason_code, reason_notes, actor_id, actor_role, created_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, $11, $12,
             'adjustment_out', $13, $14,
             'WH-SUPP-RET', 'supplier_return_order', $15,
             'supplier_return', $16, $17, $18, CURRENT_TIMESTAMP
           )`,
          [
            ledgerId,
            entryNumber,
            ord.warehouse_id,
            ord.client_id,
            line.product_id,
            line.location_id,
            bal.id,
            line.base_uom,
            line.stock_state,
            line.batch_number,
            bal.serial_number,
            bal.expiry_date,
            -qty,
            newOnHand,
            id,
            `Shipped supplier return ${ord.return_number} to ${ord.supplier_name}`,
            actor.actorId,
            actor.actorRole,
          ],
        );

        await tx.query(`UPDATE supplier_return_lines SET ledger_entry_id = $2 WHERE id = $1`, [
          line.id,
          ledgerId,
        ]);
      }

      const upd = await tx.query(
        `UPDATE supplier_return_orders
         SET status = 'shipped',
             shipped_by = $2,
             shipped_at = CURRENT_TIMESTAMP,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [id, actor.actorId],
      );
      return this.mapOrder(upd.rows[0]!);
    });
  }

  async issueDebitNote(
    id: string,
    input: SupplierReturnVersionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<SupplierReturnOrder> {
    assertHasRole(principal, WH12_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const ordRes = await tx.query<Record<string, any>>(
        `SELECT * FROM supplier_return_orders WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (ordRes.rows.length === 0) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Supplier return not found.' });
      }
      const ord = ordRes.rows[0]!;
      assertWarehouseScope(principal, ord.warehouse_id);

      if (Number(ord.version) !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Supplier return version mismatch.' });
      }
      if (ord.status !== 'shipped') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Debit note requires 'shipped' status (current: '${ord.status}').`,
        });
      }

      const debitNoteNumber =
        input.debitNoteNumber ?? `DN-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${id.slice(0, 6).toUpperCase()}`;

      const upd = await tx.query(
        `UPDATE supplier_return_orders
         SET status = 'debit_issued',
             debit_note_number = $2,
             debit_issued_by = $3,
             debit_issued_at = CURRENT_TIMESTAMP,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [id, debitNoteNumber, actor.actorId],
      );
      return this.mapOrder(upd.rows[0]!);
    });
  }

  async settleSupplierReturn(
    id: string,
    input: SupplierReturnVersionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<SupplierReturnOrder> {
    assertHasRole(principal, WH12_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const ordRes = await tx.query<Record<string, any>>(
        `SELECT * FROM supplier_return_orders WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (ordRes.rows.length === 0) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Supplier return not found.' });
      }
      const ord = ordRes.rows[0]!;
      assertWarehouseScope(principal, ord.warehouse_id);

      if (Number(ord.version) !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Supplier return version mismatch.' });
      }
      if (ord.status !== 'debit_issued') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Settlement requires 'debit_issued' status (current: '${ord.status}').`,
        });
      }

      const upd = await tx.query(
        `UPDATE supplier_return_orders
         SET status = 'settled',
             settled_by = $2,
             settled_at = CURRENT_TIMESTAMP,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [id, actor.actorId],
      );
      return this.mapOrder(upd.rows[0]!);
    });
  }
}
