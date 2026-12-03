import { describe, expect, it } from 'vitest';
import {
  CreateRmaSchema,
  DispositionInspectionSchema,
  InspectRmaLineSchema,
  InventoryMovementTypeSchema,
  ReceiveRmaLineSchema,
  ResolveReturnExceptionSchema,
  WH12_EXECUTE_ROLES,
  WH12_MANAGE_ROLES,
  WH12_NAV_ROLES,
  WH12_READ_ROLES,
} from '../src/index.js';

describe('WH-12 Returns & Reverse Logistics Contracts', () => {
  it('includes additive WH-12 ledger movement types in InventoryMovementTypeSchema', () => {
    expect(InventoryMovementTypeSchema.options).toContain('return_receipt');
    expect(InventoryMovementTypeSchema.options).toContain('return_rtv_out');
    expect(InventoryMovementTypeSchema.options).toContain('return_scrap_out');
  });

  it('validates CreateRmaSchema with known productId or unknownSkuDescription', () => {
    const known = CreateRmaSchema.parse({
      warehouseId: '11111111-1111-4111-8111-111111111111',
      clientId: '22222222-2222-4222-8222-222222222222',
      returnType: 'customer_return',
      lines: [
        {
          productId: '33333333-3333-4333-8333-333333333333',
          expectedBaseQty: 5,
        },
      ],
    });
    expect(known.isUnplanned).toBe(false);

    const unknown = CreateRmaSchema.parse({
      warehouseId: '11111111-1111-4111-8111-111111111111',
      clientId: '22222222-2222-4222-8222-222222222222',
      returnType: 'carrier_rto',
      isUnplanned: true,
      lines: [
        {
          unknownSkuDescription: 'Unlabeled blue box',
          expectedBaseQty: 0,
        },
      ],
    });
    expect(unknown.isUnplanned).toBe(true);
  });

  it('rejects CreateRmaSchema line missing both productId and unknownSkuDescription', () => {
    const res = CreateRmaSchema.safeParse({
      warehouseId: '11111111-1111-4111-8111-111111111111',
      clientId: '22222222-2222-4222-8222-222222222222',
      returnType: 'customer_return',
      lines: [{ expectedBaseQty: 2 }],
    });
    expect(res.success).toBe(false);
  });

  it('validates ReceiveRmaLineSchema, InspectRmaLineSchema, DispositionInspectionSchema, and ResolveReturnExceptionSchema', () => {
    const receive = ReceiveRmaLineSchema.parse({
      rmaLineId: '44444444-4444-4444-8444-444444444444',
      locationId: '55555555-5555-4555-8555-555555555555',
      receivedQtyBase: 3,
      idempotencyKey: 'rec-1',
      version: 1,
    });
    expect(receive.receivedQtyBase).toBe(3);

    const inspect = InspectRmaLineSchema.parse({
      rmaLineId: '44444444-4444-4444-8444-444444444444',
      sourceLocationId: '55555555-5555-4555-8555-555555555555',
      inspectedQtyBase: 3,
      grade: 'grade_a_sellable',
      version: 2,
    });
    expect(inspect.grade).toBe('grade_a_sellable');

    const disp = DispositionInspectionSchema.parse({
      dispositionAction: 'restock_available',
      targetLocationId: '66666666-6666-4666-8666-666666666666',
      idempotencyKey: 'disp-1',
      version: 1,
    });
    expect(disp.dispositionAction).toBe('restock_available');

    const badResolve = ResolveReturnExceptionSchema.safeParse({
      resolutionAction: 'map_sku',
      resolutionNotes: 'Mapped to SKU-1',
    });
    expect(badResolve.success).toBe(false);
  });

  it('reuses receiving_operator in WH12 role groups without adding returns_operator', () => {
    expect(WH12_EXECUTE_ROLES).toContain('receiving_operator');
    expect(WH12_READ_ROLES).toContain('receiving_operator');
    expect(WH12_NAV_ROLES).toContain('receiving_operator');
    expect(WH12_MANAGE_ROLES).not.toContain('receiving_operator');
    expect(WH12_EXECUTE_ROLES).not.toContain('picking_operator');
  });
});
