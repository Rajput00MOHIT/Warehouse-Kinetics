import { describe, expect, it } from 'vitest';
import {
  AssignPackTaskSchema,
  CancelPackTaskSchema,
  CreatePackPackageSchema,
  MaterializePackTaskSchema,
  PackExceptionListQuerySchema,
  PackExceptionResolutionActionSchema,
  PackExceptionResolutionStatusSchema,
  PackExceptionTypeSchema,
  PackItemSchema,
  PackPackageListQuerySchema,
  PackPackageStatusSchema,
  PackTaskLineSchema,
  PackTaskLineStatusSchema,
  PackTaskListQuerySchema,
  PackTaskListResponseSchema,
  PackTaskStatusSchema,
  PackTaskVersionSchema,
  ReportPackExceptionSchema,
  ResolvePackExceptionSchema,
  RoleSchema,
  SealPackPackageSchema,
  VoidPackPackageSchema,
  WH10_EXECUTE_ROLES,
  WH10_MANAGE_ROLES,
  WH10_NAV_ROLES,
  WH10_READ_ROLES,
} from '../src/index.js';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const UUID_4 = '44444444-4444-4444-8444-444444444444';
const NOW_ISO = '2026-11-27T10:00:00.000Z';

describe('WH-10 Packing Contracts', () => {
  it('validates task, line, package, and exception enums', () => {
    for (const s of ['pending', 'assigned', 'in_progress', 'packed', 'exception_hold', 'cancelled']) {
      expect(PackTaskStatusSchema.parse(s)).toBe(s);
    }
    expect(() => PackTaskStatusSchema.parse('dispatched')).toThrow();

    for (const ls of ['pending', 'in_progress', 'packed', 'short_closed', 'cancelled']) {
      expect(PackTaskLineStatusSchema.parse(ls)).toBe(ls);
    }
    for (const ps of ['open', 'sealed', 'voided']) {
      expect(PackPackageStatusSchema.parse(ps)).toBe(ps);
    }
    for (const et of ['damaged_at_pack', 'missing_from_tote', 'excess_item', 'sku_mismatch', 'other']) {
      expect(PackExceptionTypeSchema.parse(et)).toBe(et);
    }
    for (const rs of ['open', 'short_closed', 'reopened', 'cancelled']) {
      expect(PackExceptionResolutionStatusSchema.parse(rs)).toBe(rs);
    }
    for (const ra of ['short_close', 'reopen', 'cancel']) {
      expect(PackExceptionResolutionActionSchema.parse(ra)).toBe(ra);
    }
  });

  it('validates materialize, assign, version, package create/seal/void, and cancel payloads', () => {
    expect(MaterializePackTaskSchema.parse({ orderId: UUID_1 }).orderId).toBe(UUID_1);
    expect(() => MaterializePackTaskSchema.parse({ orderId: 'bad' })).toThrow();

    expect(AssignPackTaskSchema.parse({ assignToUserId: UUID_2, version: 1 }).assignToUserId).toBe(UUID_2);
    expect(PickOrPackVersionCheck(PackTaskVersionSchema.parse({ version: 2 }).version)).toBe(2);

    const pkg = CreatePackPackageSchema.parse({
      cartonTypeCode: 'BOX-M',
      weightKg: 2.5,
      version: 1,
    });
    expect(pkg.cartonTypeCode).toBe('BOX-M');
    expect(() => CreatePackPackageSchema.parse({ weightKg: -1, version: 1 })).toThrow();

    expect(SealPackPackageSchema.parse({ version: 2 }).version).toBe(2);
    expect(VoidPackPackageSchema.parse({ voidReason: 'Damaged box', version: 2 }).voidReason).toBe('Damaged box');
    expect(() => VoidPackPackageSchema.parse({ voidReason: 'ab', version: 2 })).toThrow();
    expect(CancelPackTaskSchema.parse({ cancelReason: 'Order hold', version: 1 }).cancelReason).toBe('Order hold');
  });

  it('validates PackItemSchema partial quantities, idempotencyKey, and serial quantity rule', () => {
    const partial = PackItemSchema.parse({
      packageId: UUID_1,
      taskLineId: UUID_2,
      productId: UUID_3,
      packedQtyBase: 2.5,
      idempotencyKey: 'wh10-pack-1',
      version: 1,
    });
    expect(partial.packedQtyBase).toBe(2.5);

    expect(() =>
      PackItemSchema.parse({
        packageId: UUID_1,
        taskLineId: UUID_2,
        productId: UUID_3,
        packedQtyBase: 0,
        idempotencyKey: 'k1',
        version: 1,
      }),
    ).toThrow();

    expect(() =>
      PackItemSchema.parse({
        packageId: UUID_1,
        taskLineId: UUID_2,
        productId: UUID_3,
        packedQtyBase: 2,
        serialNumber: 'SN-1',
        idempotencyKey: 'k1',
        version: 1,
      }),
    ).toThrow();
  });

  it('validates PackTaskLineSchema bounds and query/response schemas', () => {
    const line = PackTaskLineSchema.parse({
      id: UUID_1,
      taskId: UUID_2,
      pickTaskLineId: UUID_3,
      orderAllocationId: UUID_4,
      orderLineId: UUID_1,
      warehouseId: UUID_2,
      clientId: UUID_3,
      productId: UUID_4,
      baseUom: 'unit',
      pickedBaseQty: 5,
      packedBaseQty: 3,
      status: 'in_progress',
      batchNumber: null,
      serialNumber: null,
      expiryDate: null,
      version: 1,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    });
    expect(line.packedBaseQty).toBe(3);
    expect(() => PackTaskLineSchema.parse({ ...line, packedBaseQty: 6 })).toThrow();

    expect(PackTaskListQuerySchema.parse({ warehouseId: UUID_1, status: 'pending' }).status).toBe('pending');
    expect(PackPackageListQuerySchema.parse({ taskId: UUID_2, status: 'sealed' }).status).toBe('sealed');
    expect(PackExceptionListQuerySchema.parse({ resolutionStatus: 'open' }).resolutionStatus).toBe('open');

    expect(
      ReportPackExceptionSchema.parse({
        exceptionType: 'damaged_at_pack',
        affectedQtyBase: 1,
        reason: 'Crushed corner',
        version: 1,
      }).affectedQtyBase,
    ).toBe(1);
    expect(
      ResolvePackExceptionSchema.parse({
        resolutionAction: 'short_close',
        resolutionNotes: 'Closed short',
      }).resolutionAction,
    ).toBe('short_close');

    const resp = PackTaskListResponseSchema.parse({
      success: true,
      data: {
        items: [],
        pagination: {
          page: 1,
          pageSize: 25,
          totalItems: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      },
    });
    expect(resp.success).toBe(true);
  });

  it('reuses picking_operator and excludes receiving_operator and finance_manager (OQ-WH10-12)', () => {
    const valid = new Set(RoleSchema.options);
    for (const r of [...WH10_READ_ROLES, ...WH10_MANAGE_ROLES, ...WH10_EXECUTE_ROLES, ...WH10_NAV_ROLES]) {
      expect(valid.has(r)).toBe(true);
    }
    expect(WH10_EXECUTE_ROLES).toContain('picking_operator');
    expect(WH10_EXECUTE_ROLES).not.toContain('receiving_operator');
    expect(WH10_READ_ROLES).not.toContain('finance_manager');
    expect(WH10_MANAGE_ROLES).not.toContain('picking_operator');
  });
});

function PickOrPackVersionCheck(v: number): number {
  return v;
}
