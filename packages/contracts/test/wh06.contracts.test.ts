import { describe, expect, it } from 'vitest';
import {
  CreateInventoryAdjustmentSchema,
  InventoryBalanceListQuerySchema,
  InventoryLedgerListQuerySchema,
  InventoryMovementTypeSchema,
  StockStateSchema,
} from '../src/index.js';

describe('WH-06 Inventory Contracts', () => {
  it('accepts approved stock states and rejects unsupported states', () => {
    for (const s of ['available', 'quarantined', 'blocked', 'damaged']) {
      expect(StockStateSchema.parse(s)).toBe(s);
    }
    expect(() => StockStateSchema.parse('reserved')).toThrow();
    expect(() => StockStateSchema.parse('unknown')).toThrow();
  });

  it('accepts approved movement types and rejects unsupported types', () => {
    expect(InventoryMovementTypeSchema.parse('putaway_receipt')).toBe('putaway_receipt');
    expect(InventoryMovementTypeSchema.parse('reversal')).toBe('reversal');
    expect(() => InventoryMovementTypeSchema.parse('silent_edit')).toThrow();
  });

  it('validates query filters and adjustment request shapes', () => {
    const q = InventoryBalanceListQuerySchema.parse({
      warehouseId: '11111111-1111-4111-8111-111111111111',
      stockState: 'available',
      positiveOnly: 'true',
    });
    expect(q.positiveOnly).toBe(true);

    const lq = InventoryLedgerListQuerySchema.parse({
      movementType: 'putaway_receipt',
    });
    expect(lq.movementType).toBe('putaway_receipt');

    const adj = CreateInventoryAdjustmentSchema.parse({
      warehouseId: '11111111-1111-4111-8111-111111111111',
      clientId: '22222222-2222-4222-8222-222222222222',
      productId: '33333333-3333-4333-8333-333333333333',
      locationId: '44444444-4444-4444-8444-444444444444',
      stockState: 'available',
      direction: 'decrease',
      qtyBase: 5,
      reasonCode: 'CYCLE_VARIANCE',
      reasonNotes: 'Shortage confirmed during cycle count',
    });
    expect(adj.qtyBase).toBe(5);

    expect(() =>
      CreateInventoryAdjustmentSchema.parse({
        warehouseId: '11111111-1111-4111-8111-111111111111',
        clientId: '22222222-2222-4222-8222-222222222222',
        productId: '33333333-3333-4333-8333-333333333333',
        locationId: '44444444-4444-4444-8444-444444444444',
        stockState: 'available',
        direction: 'decrease',
        qtyBase: -1,
        reasonCode: 'BAD',
        reasonNotes: 'Negative qty invalid',
      }),
    ).toThrow();
  });
});

import {
  CreateCycleCountSessionSchema,
  CreateWh06ReconciliationSchema,
  StateTransitionInputSchema,
  SubmitCycleCountLineSchema,
} from '../src/index.js';

describe('WH-06 M06-D02 Contracts', () => {
  it('validates state transitions, cycle counts, and reconciliations', () => {
    expect(() =>
      StateTransitionInputSchema.parse({
        warehouseId: '11111111-1111-4111-8111-111111111111',
        clientId: '22222222-2222-4222-8222-222222222222',
        productId: '33333333-3333-4333-8333-333333333333',
        locationId: '44444444-4444-4444-8444-444444444444',
        fromState: 'available',
        toState: 'available',
        qtyBase: 2,
        reasonCode: 'HOLD',
        reasonNotes: 'Same state invalid',
      }),
    ).toThrow();

    const st = StateTransitionInputSchema.parse({
      warehouseId: '11111111-1111-4111-8111-111111111111',
      clientId: '22222222-2222-4222-8222-222222222222',
      productId: '33333333-3333-4333-8333-333333333333',
      locationId: '44444444-4444-4444-8444-444444444444',
      fromState: 'available',
      toState: 'quarantined',
      qtyBase: 2,
      reasonCode: 'QA_HOLD',
      reasonNotes: 'Moved to quarantine for inspection',
    });
    expect(st.toState).toBe('quarantined');

    const cc = CreateCycleCountSessionSchema.parse({
      warehouseId: '11111111-1111-4111-8111-111111111111',
      scopeType: 'location',
      locationIds: ['44444444-4444-4444-8444-444444444444'],
    });
    expect(cc.isBlind).toBe(true);

    expect(SubmitCycleCountLineSchema.parse({ countedQtyBase: 0 }).countedQtyBase).toBe(0);
    expect(
      CreateWh06ReconciliationSchema.parse({
        putawayExceptionId: '55555555-5555-4555-8555-555555555555',
        resolutionNotes: 'Confirmed shortfall write-off',
      }).reconciliationType,
    ).toBe('shortfall_writeoff');
  });
});
