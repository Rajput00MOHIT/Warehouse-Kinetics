import { describe, expect, it } from 'vitest';
import {
  AssignPickTaskSchema,
  CancelPickTaskSchema,
  ConfirmPickSchema,
  MaterializePickTaskSchema,
  PickExceptionListQuerySchema,
  PickExceptionResolutionActionSchema,
  PickExceptionResolutionStatusSchema,
  PickExceptionTypeSchema,
  PickExecutionListQuerySchema,
  PickExecutionSchema,
  PickTaskLineSchema,
  PickTaskLineStatusSchema,
  PickTaskListQuerySchema,
  PickTaskListResponseSchema,
  PickTaskPrioritySchema,
  PickTaskStatusSchema,
  PickTaskVersionSchema,
  ReportPickExceptionSchema,
  ResolvePickExceptionSchema,
  RoleSchema,
  WH09_EXECUTE_ROLES,
  WH09_MANAGE_ROLES,
  WH09_NAV_ROLES,
  WH09_READ_ROLES,
} from '../src/index.js';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const UUID_4 = '44444444-4444-4444-8444-444444444444';
const NOW_ISO = '2026-11-26T12:00:00.000Z';

describe('WH-09 Picking Contracts', () => {
  it('validates task, line, priority, and exception status enums', () => {
    for (const s of [
      'pending',
      'assigned',
      'in_progress',
      'completed',
      'exception_hold',
      'short_closed',
      'cancelled',
    ]) {
      expect(PickTaskStatusSchema.parse(s)).toBe(s);
    }
    expect(() => PickTaskStatusSchema.parse('wave_released')).toThrow();

    for (const ls of ['pending', 'in_progress', 'picked', 'short_closed', 'cancelled']) {
      expect(PickTaskLineStatusSchema.parse(ls)).toBe(ls);
    }
    expect(() => PickTaskLineStatusSchema.parse('packed')).toThrow();

    for (const p of ['normal', 'high', 'urgent']) {
      expect(PickTaskPrioritySchema.parse(p)).toBe(p);
    }
    expect(() => PickTaskPrioritySchema.parse('critical')).toThrow();

    for (const et of [
      'stock_short',
      'damaged_stock',
      'expired_stock',
      'wrong_sku',
      'bin_blocked',
      'other',
    ]) {
      expect(PickExceptionTypeSchema.parse(et)).toBe(et);
    }
    for (const rs of ['open', 'short_closed', 'reopened', 'cancelled']) {
      expect(PickExceptionResolutionStatusSchema.parse(rs)).toBe(rs);
    }
    for (const ra of ['short_close', 'reopen', 'cancel']) {
      expect(PickExceptionResolutionActionSchema.parse(ra)).toBe(ra);
    }
  });

  it('validates materialize, assign, version, and cancel payloads', () => {
    expect(MaterializePickTaskSchema.parse({ orderId: UUID_1 }).orderId).toBe(UUID_1);
    expect(() => MaterializePickTaskSchema.parse({ orderId: 'not-a-uuid' })).toThrow();
    expect(() => MaterializePickTaskSchema.parse({})).toThrow();

    expect(
      AssignPickTaskSchema.parse({ assignToUserId: UUID_2, version: 1 }).assignToUserId,
    ).toBe(UUID_2);
    expect(() => AssignPickTaskSchema.parse({ assignToUserId: UUID_2, version: 0 })).toThrow();

    expect(PickTaskVersionSchema.parse({ version: 2 }).version).toBe(2);
    expect(() => PickTaskVersionSchema.parse({ version: -1 })).toThrow();

    expect(
      CancelPickTaskSchema.parse({ cancelReason: 'Order superseded', version: 1 }).cancelReason,
    ).toBe('Order superseded');
    expect(() => CancelPickTaskSchema.parse({ cancelReason: 'ab', version: 1 })).toThrow();
  });

  it('validates ConfirmPickSchema including partial pick, idempotencyKey, and serial quantity', () => {
    const partialPick = ConfirmPickSchema.parse({
      taskLineId: UUID_1,
      pickedQtyBase: 3.5,
      locationId: UUID_2,
      productId: UUID_3,
      idempotencyKey: 'wh09-pick-alloc1-exec1',
      version: 1,
    });
    expect(partialPick.pickedQtyBase).toBe(3.5);

    const serialPick = ConfirmPickSchema.parse({
      taskLineId: UUID_1,
      pickedQtyBase: 1,
      locationId: UUID_2,
      productId: UUID_3,
      serialNumber: 'SN-001',
      idempotencyKey: 'wh09-pick-alloc1-exec2',
      version: 1,
    });
    expect(serialPick.serialNumber).toBe('SN-001');

    // Rejects zero, negative, missing idempotencyKey, or serial qty != 1
    expect(() =>
      ConfirmPickSchema.parse({
        taskLineId: UUID_1,
        pickedQtyBase: 0,
        locationId: UUID_2,
        productId: UUID_3,
        idempotencyKey: 'k1',
        version: 1,
      }),
    ).toThrow();
    expect(() =>
      ConfirmPickSchema.parse({
        taskLineId: UUID_1,
        pickedQtyBase: -2,
        locationId: UUID_2,
        productId: UUID_3,
        idempotencyKey: 'k1',
        version: 1,
      }),
    ).toThrow();
    expect(() =>
      ConfirmPickSchema.parse({
        taskLineId: UUID_1,
        pickedQtyBase: 2,
        locationId: UUID_2,
        productId: UUID_3,
        idempotencyKey: '   ',
        version: 1,
      }),
    ).toThrow();
    expect(() =>
      ConfirmPickSchema.parse({
        taskLineId: UUID_1,
        pickedQtyBase: 2,
        locationId: UUID_2,
        productId: UUID_3,
        serialNumber: 'SN-001',
        idempotencyKey: 'k1',
        version: 1,
      }),
    ).toThrow();
  });

  it('validates PickTaskLineSchema quantity bounds and PickExecutionSchema', () => {
    const validLine = PickTaskLineSchema.parse({
      id: UUID_1,
      taskId: UUID_2,
      orderAllocationId: UUID_3,
      orderLineId: UUID_4,
      warehouseId: UUID_1,
      clientId: UUID_2,
      productId: UUID_3,
      locationId: UUID_4,
      baseUom: 'unit',
      targetBaseQty: 10,
      pickedBaseQty: 4,
      status: 'in_progress',
      batchNumber: null,
      serialNumber: null,
      expiryDate: null,
      version: 1,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    });
    expect(validLine.pickedBaseQty).toBe(4);

    // Rejects pickedBaseQty > targetBaseQty
    expect(() =>
      PickTaskLineSchema.parse({
        ...validLine,
        pickedBaseQty: 11,
      }),
    ).toThrow();

    // Rejects serial line with targetBaseQty != 1
    expect(() =>
      PickTaskLineSchema.parse({
        ...validLine,
        serialNumber: 'SN-99',
        targetBaseQty: 2,
      }),
    ).toThrow();

    const exec = PickExecutionSchema.parse({
      id: UUID_1,
      executionNumber: 'PEX-001',
      taskLineId: UUID_2,
      taskId: UUID_3,
      warehouseId: UUID_4,
      clientId: UUID_1,
      productId: UUID_2,
      locationId: UUID_3,
      orderAllocationId: UUID_4,
      baseUom: 'unit',
      pickedQtyBase: 4,
      batchNumber: null,
      serialNumber: null,
      expiryDate: null,
      idempotencyKey: 'wh09-pick-1',
      wh06LedgerRefId: UUID_1,
      resEventRefId: UUID_2,
      pickedBy: UUID_3,
      pickedAt: NOW_ISO,
    });
    expect(exec.pickedQtyBase).toBe(4);
  });

  it('validates exception report/resolve schemas and list query/response wrappers', () => {
    const exc = ReportPickExceptionSchema.parse({
      taskLineId: UUID_1,
      exceptionType: 'stock_short',
      affectedQtyBase: 2,
      reason: 'Only 3 units found in bin instead of 5',
      version: 1,
    });
    expect(exc.affectedQtyBase).toBe(2);

    expect(() =>
      ReportPickExceptionSchema.parse({
        exceptionType: 'stock_short',
        affectedQtyBase: 0,
        reason: 'Short',
        version: 1,
      }),
    ).toThrow();

    const res = ResolvePickExceptionSchema.parse({
      resolutionAction: 'short_close',
      resolutionNotes: 'Short-closed remaining 2 units and flagged for WH-06 count',
    });
    expect(res.resolutionAction).toBe('short_close');

    const tq = PickTaskListQuerySchema.parse({
      warehouseId: UUID_1,
      status: 'pending',
      priority: 'urgent',
    });
    expect(tq.status).toBe('pending');

    const eq = PickExecutionListQuerySchema.parse({ taskId: UUID_2 });
    expect(eq.taskId).toBe(UUID_2);

    const exq = PickExceptionListQuerySchema.parse({ resolutionStatus: 'open' });
    expect(exq.resolutionStatus).toBe('open');

    const listResp = PickTaskListResponseSchema.parse({
      success: true,
      data: {
        items: [],
        pagination: {
          page: 1,
          pageSize: 20,
          totalItems: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      },
    });
    expect(listResp.success).toBe(true);
  });

  it('exports approved WH-09 role sets with canonical role membership', () => {
    const validRoles = new Set(RoleSchema.options);
    for (const r of [...WH09_READ_ROLES, ...WH09_MANAGE_ROLES, ...WH09_EXECUTE_ROLES, ...WH09_NAV_ROLES]) {
      expect(validRoles.has(r)).toBe(true);
    }

    expect(WH09_READ_ROLES).toContain('picking_operator');
    expect(WH09_READ_ROLES).toContain('viewer');
    expect(WH09_READ_ROLES).not.toContain('receiving_operator');
    expect(WH09_READ_ROLES).not.toContain('finance_manager');

    expect(WH09_EXECUTE_ROLES).toContain('picking_operator');
    expect(WH09_EXECUTE_ROLES).not.toContain('receiving_operator');
    expect(WH09_EXECUTE_ROLES).not.toContain('viewer');

    expect(WH09_MANAGE_ROLES).not.toContain('picking_operator');
    expect(WH09_MANAGE_ROLES).not.toContain('receiving_operator');
    expect(WH09_MANAGE_ROLES).not.toContain('warehouse_owner');
    expect(WH09_MANAGE_ROLES).not.toContain('finance_manager');
    expect(WH09_MANAGE_ROLES).not.toContain('viewer');

    expect(WH09_NAV_ROLES).toEqual(WH09_READ_ROLES);
  });
});
