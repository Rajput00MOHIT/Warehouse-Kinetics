// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  classifyOfflineCommand,
  clearOfflineMutations,
  enqueueOfflineMutation,
  flushOfflineMutations,
  listOfflineMutations,
  resetFailedOfflineMutation,
  setOfflineQueueUser,
} from '../src/services/offlineQueue.js';

describe('DM16-03 Offline Store-and-Forward Scan Queue', () => {
  afterEach(() => {
    setOfflineQueueUser(null);
    clearOfflineMutations();
  });

  it('enqueues offline scan mutations and flushes them in order when online', async () => {
    enqueueOfflineMutation({
      url: '/api/v1/picking/tasks/t1/confirm-pick',
      method: 'POST',
      body: JSON.stringify({ pickedQtyBase: 2 }),
    });
    enqueueOfflineMutation({
      url: '/api/v1/putaway/tasks/p1/complete',
      method: 'POST',
      body: JSON.stringify({ placedQtyBase: 5 }),
    });

    expect(listOfflineMutations().length).toBe(2);

    const sentUrls: string[] = [];
    const res = await flushOfflineMutations(async (item) => {
      sentUrls.push(item.url);
      return true;
    });

    expect(res.flushed).toBe(2);
    expect(res.remaining).toBe(0);
    expect(sentUrls).toEqual([
      '/api/v1/picking/tasks/t1/confirm-pick',
      '/api/v1/putaway/tasks/p1/complete',
    ]);
    expect(listOfflineMutations().length).toBe(0);
  });

  it('P11-03 & P11-04: preserves scans queued mid-flush and deduplicates concurrent flushes with single-flight lock', async () => {
    enqueueOfflineMutation({
      url: '/api/v1/picking/tasks/t1/confirm-pick',
      method: 'POST',
      body: JSON.stringify({ pickedQtyBase: 1 }),
    });

    const sentIds: string[] = [];
    let enqueuedMidFlush = false;

    const p1 = flushOfflineMutations(async (item) => {
      sentIds.push(item.id);
      if (!enqueuedMidFlush) {
        enqueuedMidFlush = true;
        enqueueOfflineMutation({
          url: '/api/v1/picking/tasks/t2/confirm-pick',
          method: 'POST',
          body: JSON.stringify({ pickedQtyBase: 2 }),
        });
      }
      await new Promise((r) => setTimeout(r, 15));
      return true;
    });

    // Second flush called immediately while first is in-flight
    const p2 = flushOfflineMutations(async (item) => {
      sentIds.push(item.id);
      return true;
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.flushed).toBe(1);
    expect(r2.flushed).toBe(1);
    expect(sentIds).toHaveLength(1);
    expect(listOfflineMutations()).toHaveLength(1);
    expect(listOfflineMutations()[0]!.url).toBe('/api/v1/picking/tasks/t2/confirm-pick');
  });

  it('S8: isolates queued scans by operator userId and drops prior operator scans on switch', () => {
    setOfflineQueueUser('operator-1');
    enqueueOfflineMutation({
      url: '/api/v1/picking/tasks/t1/confirm-pick',
      method: 'POST',
      body: JSON.stringify({ pickedQtyBase: 1 }),
    });
    expect(listOfflineMutations()).toHaveLength(1);
    expect(listOfflineMutations()[0]!.userId).toBe('operator-1');

    // Next operator logs in -> operator-1's queued scans are purged
    setOfflineQueueUser('operator-2');
    expect(listOfflineMutations()).toHaveLength(0);
  });

  it('C03: enforces explicit command safety classifications and rejects online-only commands', () => {
    expect(classifyOfflineCommand('/api/v1/picking/tasks/t1/confirm-pick').safetyClass).toBe('offline_safe');
    expect(classifyOfflineCommand('/api/v1/putaway/tasks/p1/claim').safetyClass).toBe('conditional');
    expect(classifyOfflineCommand('/api/v1/inventory/adjustments/a1/approve').safetyClass).toBe('online_only');

    expect(() =>
      enqueueOfflineMutation({
        url: '/api/v1/inventory/adjustments/a1/approve',
        method: 'POST',
        body: JSON.stringify({ version: 1 }),
      }),
    ).toThrow(/online-only/i);
  });

  it('C03: blocks out-of-order replay behind conflicted entity head, deduplicates retries, and quarantines old appVersion', async () => {
    // 1. Duplicate idempotencyKey returns existing entry
    const m1 = enqueueOfflineMutation({
      url: '/api/v1/putaway/tasks/p1/placements',
      method: 'POST',
      entityType: 'putaway_task',
      entityId: 'p1',
      idempotencyKey: 'dup-key-1',
      body: JSON.stringify({ expectedTaskVersion: 1, placedQty: 2 }),
    });
    const m1Dup = enqueueOfflineMutation({
      url: '/api/v1/putaway/tasks/p1/placements',
      method: 'POST',
      entityType: 'putaway_task',
      entityId: 'p1',
      idempotencyKey: 'dup-key-1',
      body: JSON.stringify({ expectedTaskVersion: 1, placedQty: 2 }),
    });
    expect(m1Dup.id).toBe(m1.id);
    expect(m1.expectedVersion).toBe(1);

    // Second dependent mutation for same entity p1 + independent mutation for p2
    enqueueOfflineMutation({
      url: '/api/v1/putaway/tasks/p1/complete',
      method: 'POST',
      entityType: 'putaway_task',
      entityId: 'p1',
      idempotencyKey: 'p1-complete',
      body: JSON.stringify({ expectedTaskVersion: 2 }),
    });
    enqueueOfflineMutation({
      url: '/api/v1/picking/tasks/t9/confirm-pick',
      method: 'POST',
      entityType: 'pick_task',
      entityId: 't9',
      idempotencyKey: 't9-pick',
      body: JSON.stringify({ pickedQtyBase: 1 }),
    });

    const sentKeys: string[] = [];
    const res = await flushOfflineMutations(async (item) => {
      sentKeys.push(item.idempotencyKey ?? '');
      if (item.idempotencyKey === 'dup-key-1') {
        return { ok: false, statusCode: 409, error: 'Stale task version' };
      }
      return { ok: true };
    });

    // p1-complete MUST NOT be sent because dup-key-1 conflicted; t9-pick succeeds
    expect(sentKeys).toEqual(['dup-key-1', 't9-pick']);
    expect(res).toEqual({ flushed: 1, remaining: 2 });
    const remaining = listOfflineMutations();
    expect(remaining[0]!.status).toBe('conflict');
    expect(remaining[1]!.status).toBe('pending');

    // Resetting conflict allows retry
    resetFailedOfflineMutation(remaining[0]!.id);
    expect(listOfflineMutations()[0]!.status).toBe('pending');

    // Legacy appVersion quarantine
    globalThis.localStorage.setItem(
      'ops_scan_offline_queue_v1',
      JSON.stringify([
        {
          id: 'legacy-1',
          appVersion: '1',
          url: '/api/v1/picking/tasks/t1/confirm-pick',
          method: 'POST',
          body: '{}',
          queuedAt: new Date().toISOString(),
        },
      ]),
    );
    const quarantined = listOfflineMutations();
    expect(quarantined[0]!.status).toBe('conflict');
    expect(quarantined[0]!.lastError).toMatch(/schema v1/i);
  });
});
