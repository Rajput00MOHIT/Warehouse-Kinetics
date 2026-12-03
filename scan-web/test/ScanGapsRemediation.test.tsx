// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { WH06_COUNT_ROLES } from '@ops/contracts';
import {
  clearOfflineMutations,
  enqueueOfflineMutation,
  flushOfflineMutations,
  isOfflineEligibleUrl,
  listOfflineMutations,
  resetFailedOfflineMutation,
} from '../src/services/offlineQueue.js';

describe('Scan-Web Gap Remediation Tests', () => {
  afterEach(() => {
    clearOfflineMutations();
  });

  it('GAP-09: WH06_COUNT_ROLES permits receiving_operator and picking_operator', () => {
    expect(WH06_COUNT_ROLES).toContain('inventory_controller');
    expect(WH06_COUNT_ROLES).toContain('operations_supervisor');
    expect(WH06_COUNT_ROLES).toContain('receiving_operator');
    expect(WH06_COUNT_ROLES).toContain('picking_operator');
    expect(WH06_COUNT_ROLES).not.toContain('viewer');
    expect(WH06_COUNT_ROLES).not.toContain('client_user');
  });

  it('GAP-07: offline queue blocks sensitive URLs, deduplicates idempotencyKey, and tracks conflicts', async () => {
    expect(isOfflineEligibleUrl('/api/v1/picking/tasks/t1/confirm-pick')).toBe(true);
    expect(isOfflineEligibleUrl('/api/v1/billing/runs/r1/approve')).toBe(false);

    expect(() =>
      enqueueOfflineMutation({
        url: '/api/v1/orders/o1/allocate',
        method: 'POST',
        body: '{}',
      }),
    ).toThrow(/requires live validation/);

    enqueueOfflineMutation({
      url: '/api/v1/picking/tasks/t1/confirm-pick',
      method: 'POST',
      body: JSON.stringify({ pickedQtyBase: 2 }),
      idempotencyKey: 'idem-1',
    });
    // Duplicate idempotencyKey ignored
    enqueueOfflineMutation({
      url: '/api/v1/picking/tasks/t1/confirm-pick',
      method: 'POST',
      body: JSON.stringify({ pickedQtyBase: 2 }),
      idempotencyKey: 'idem-1',
    });
    expect(listOfflineMutations().length).toBe(1);

    const res = await flushOfflineMutations(async () => ({
      ok: false,
      conflict: true,
      error: 'Version conflict 409',
    }));
    expect(res.flushed).toBe(0);
    expect(res.remaining).toBe(1);
    expect(listOfflineMutations()[0]?.status).toBe('conflict');

    resetFailedOfflineMutation(listOfflineMutations()[0]!.id);
    expect(listOfflineMutations()[0]?.status).toBe('pending');
  });
});
