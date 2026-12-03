export type OfflineMutationStatus = 'pending' | 'syncing' | 'synced' | 'failed' | 'conflict';
export type OfflineSafetyClass = 'offline_safe' | 'conditional';

export interface QueuedScanMutation {
  id: string;
  url: string;
  method: 'POST' | 'PATCH' | 'PUT';
  body: string;
  idempotencyKey?: string;
  entityType?: string;
  entityId?: string;
  safetyClass?: OfflineSafetyClass;
  status?: OfflineMutationStatus;
  attempts?: number;
  lastError?: string | null;
  queuedAt: string;
}

const STORAGE_KEY = 'ops_scan_offline_queue_v1';

const DISALLOWED_OFFLINE_PATTERNS = [
  '/approve',
  '/reject',
  '/finalize',
  '/allocate',
  '/unallocate',
  '/billing',
  '/users',
];

export function isOfflineEligibleUrl(url: string): boolean {
  return !DISALLOWED_OFFLINE_PATTERNS.some((pattern) => url.includes(pattern));
}

function saveQueue(items: QueuedScanMutation[]): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function listOfflineMutations(): QueuedScanMutation[] {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineMutation(
  mutation: Omit<QueuedScanMutation, 'id' | 'queuedAt'>,
): QueuedScanMutation {
  if (!isOfflineEligibleUrl(mutation.url)) {
    throw new Error(`Operation ${mutation.url} requires live validation and cannot be queued offline.`);
  }
  const existing = listOfflineMutations();
  if (
    mutation.idempotencyKey &&
    existing.some((m) => m.idempotencyKey === mutation.idempotencyKey)
  ) {
    return existing.find((m) => m.idempotencyKey === mutation.idempotencyKey)!;
  }

  const entry: QueuedScanMutation = {
    ...mutation,
    id: `off-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    status: mutation.status ?? 'pending',
    attempts: mutation.attempts ?? 0,
    lastError: mutation.lastError ?? null,
    safetyClass: mutation.safetyClass ?? 'conditional',
    queuedAt: new Date().toISOString(),
  };
  saveQueue([...existing, entry]);
  return entry;
}

export function removeOfflineMutation(id: string): void {
  saveQueue(listOfflineMutations().filter((item) => item.id !== id));
}

export function clearOfflineMutations(): void {
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export async function flushOfflineMutations(
  sender: (item: QueuedScanMutation) => Promise<boolean | { ok: boolean; conflict?: boolean; error?: string }>,
): Promise<{ flushed: number; remaining: number }> {
  const queue = listOfflineMutations();
  if (queue.length === 0) return { flushed: 0, remaining: 0 };

  const remaining: QueuedScanMutation[] = [];
  let flushed = 0;

  for (const item of queue) {
    if (item.status === 'conflict') {
      remaining.push(item);
      continue;
    }
    try {
      const result = await sender({ ...item, status: 'syncing' });
      const ok = typeof result === 'boolean' ? result : result.ok;
      if (ok) {
        flushed += 1;
      } else {
        const conflict = typeof result === 'object' && Boolean(result.conflict);
        const errorMsg = typeof result === 'object' ? result.error ?? null : 'Sync failed';
        remaining.push({
          ...item,
          status: conflict ? 'conflict' : 'failed',
          attempts: (item.attempts ?? 0) + 1,
          lastError: errorMsg,
        });
      }
    } catch (err) {
      remaining.push({
        ...item,
        status: 'failed',
        attempts: (item.attempts ?? 0) + 1,
        lastError: err instanceof Error ? err.message : 'Network error during sync',
      });
    }
  }

  saveQueue(remaining);
  return { flushed, remaining: remaining.length };
}

export function resetFailedOfflineMutation(id: string): void {
  const next = listOfflineMutations().map((item) =>
    item.id === id ? { ...item, status: 'pending' as const, lastError: null } : item,
  );
  saveQueue(next);
}
