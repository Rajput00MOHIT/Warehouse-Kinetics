import { describe, expect, it } from 'vitest';
import {
  CreateBillingAdjustmentSchema,
  CreateBillingRunSchema,
  IngestBillableEventSchema,
  WH13_APPROVE_ROLES,
  WH13_NAV_ROLES,
  WH13_PREPARE_ROLES,
  WH13_READ_ROLES,
} from '../src/index.js';

describe('WH-13 Billing & Financial Reconciliation Contracts', () => {
  it('validates IngestBillableEventSchema and rejects non-positive quantity', () => {
    const valid = IngestBillableEventSchema.parse({
      warehouseId: '11111111-1111-4111-8111-111111111111',
      clientId: '22222222-2222-4222-8222-222222222222',
      sourceModule: 'wh09',
      sourceEntityType: 'pick_execution',
      sourceEntityId: '33333333-3333-4333-8333-333333333333',
      activityType: 'picking',
      quantity: 12,
      eventTimestamp: '2026-11-27T10:00:00.000Z',
      idempotencyKey: 'evt-1',
    });
    expect(valid.activityType).toBe('picking');

    const bad = IngestBillableEventSchema.safeParse({
      ...valid,
      quantity: 0,
    });
    expect(bad.success).toBe(false);
  });

  it('enforces periodEndUtc > periodStartUtc on CreateBillingRunSchema', () => {
    const ok = CreateBillingRunSchema.parse({
      warehouseId: '11111111-1111-4111-8111-111111111111',
      clientId: '22222222-2222-4222-8222-222222222222',
      periodStartUtc: '2026-11-01T00:00:00.000Z',
      periodEndUtc: '2026-11-30T23:59:59.999Z',
      taxRatePercent: 18,
      idempotencyKey: 'run-1',
    });
    expect(ok.taxRatePercent).toBe(18);

    const inverted = CreateBillingRunSchema.safeParse({
      ...ok,
      periodEndUtc: '2026-10-31T00:00:00.000Z',
    });
    expect(inverted.success).toBe(false);
  });

  it('validates CreateBillingAdjustmentSchema and canonical WH13 role groups', () => {
    const adj = CreateBillingAdjustmentSchema.parse({
      statementId: '44444444-4444-4444-8444-444444444444',
      adjustmentType: 'credit',
      amount: 125.5,
      reason: 'Short-shipped carton credit',
      idempotencyKey: 'adj-1',
    });
    expect(adj.adjustmentType).toBe('credit');

    expect(WH13_READ_ROLES).toContain('finance_manager');
    expect(WH13_PREPARE_ROLES).toContain('finance_manager');
    expect(WH13_APPROVE_ROLES).toContain('finance_manager');
    expect(WH13_APPROVE_ROLES).toContain('warehouse_owner');
    expect(WH13_APPROVE_ROLES).not.toContain('warehouse_manager');
    expect(WH13_NAV_ROLES).not.toContain('picking_operator');
    expect(WH13_NAV_ROLES).not.toContain('receiving_operator');
  });
});
