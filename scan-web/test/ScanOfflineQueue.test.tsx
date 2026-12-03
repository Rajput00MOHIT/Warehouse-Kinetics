// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearOfflineMutations,
  enqueueOfflineMutation,
  flushOfflineMutations,
  listOfflineMutations,
} from '../src/services/offlineQueue.js';

describe('DM16-03 Offline Store-and-Forward Scan Queue', () => {
  afterEach(() => {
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
});
