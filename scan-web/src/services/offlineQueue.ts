export type OfflineMutationStatus = 'pending' | 'syncing' | 'synced' | 'failed' | 'conflict';
export type OfflineSafetyClass = 'offline_safe' | 'conditional' | 'online_only';

export interface OfflineCommandClassification {
  commandType: string;
  safetyClass: OfflineSafetyClass;
  requiresVersionCheck: boolean;
}

export interface QueuedScanMutation {
  id: string;
  seq?: number;
  appVersion?: string;
  deviceId?: string;
  userId?: string | null;
  commandType?: string;
  url: string;
  method: 'POST' | 'PATCH' | 'PUT';
  body: string;
  idempotencyKey?: string;
  entityType?: string;
  entityId?: string;
  expectedVersion?: number | null;
  safetyClass?: OfflineSafetyClass;
  status?: OfflineMutationStatus;
  attempts?: number;
  lastError?: string | null;
  queuedAt: string;
}

export const SCAN_APP_SCHEMA_VERSION = '2';

const STORAGE_KEY = 'ops_scan_offline_queue_v1';
const DEVICE_ID_KEY = 'ops_scan_device_id_v1';

let currentOfflineUserId: string | null = null;
let activeFlushPromise: Promise<{ flushed: number; remaining: number }> | null = null;
let monotonicSeq = 0;

export function getOfflineDeviceId(): string {
  try {
    const existing = globalThis.localStorage?.getItem(DEVICE_ID_KEY);
    if (existing && existing.trim()) return existing;
    const generated =
      typeof globalThis.crypto?.randomUUID === 'function'
        ? `dev-${globalThis.crypto.randomUUID()}`
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    globalThis.localStorage?.setItem(DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    return 'dev-ephemeral';
  }
}

export function setOfflineQueueUser(userId: string | null): void {
  currentOfflineUserId = userId;
  if (userId) {
    // Drop any stale items queued by a different operator
    const filtered = listOfflineMutations().filter((item) => !item.userId || item.userId === userId);
    saveQueue(filtered);
  }
}

const COMMAND_RULES: Array<{
  pattern: RegExp;
  classification: OfflineCommandClassification;
}> = [
  // Online-only privileged / irreversible / live-validation commands
  {
    pattern: /\/(approve|reject|finalize|allocate|unallocate|billing|users|cancel|reconcil|override)(\/|$)/i,
    classification: {
      commandType: 'privileged_online_only',
      safetyClass: 'online_only',
      requiresVersionCheck: true,
    },
  },
  // Idempotent additive floor scan executions
  {
    pattern: /\/picking\/tasks\/[^/]+\/confirm-pick$/i,
    classification: { commandType: 'picking.confirm_pick', safetyClass: 'offline_safe', requiresVersionCheck: false },
  },
  {
    pattern: /\/putaway\/tasks\/[^/]+\/(placements|complete)$/i,
    classification: { commandType: 'putaway.record', safetyClass: 'offline_safe', requiresVersionCheck: true },
  },
  {
    pattern: /\/receipts\/[^/]+\/lines$/i,
    classification: { commandType: 'receiving.record_line', safetyClass: 'offline_safe', requiresVersionCheck: false },
  },
  {
    pattern: /\/cycle-counts\/[^/]+\/lines\/[^/]+\/count$/i,
    classification: { commandType: 'inventory.cycle_count', safetyClass: 'offline_safe', requiresVersionCheck: true },
  },
  {
    pattern: /\/movements\/tasks\/[^/]+\/execute$/i,
    classification: { commandType: 'movement.execute', safetyClass: 'offline_safe', requiresVersionCheck: true },
  },
  {
    pattern: /\/returns\/rmas\/[^/]+\/receive$/i,
    classification: { commandType: 'returns.receive', safetyClass: 'offline_safe', requiresVersionCheck: false },
  },
  // Conditional state transitions (require version check / online conflict verification)
  {
    pattern: /\/(claim|start|seal|complete|load|pack|dispatch)(\/|$)/i,
    classification: { commandType: 'workflow.state_transition', safetyClass: 'conditional', requiresVersionCheck: true },
  },
];

export function classifyOfflineCommand(
  url: string,
  method: 'POST' | 'PATCH' | 'PUT' = 'POST',
): OfflineCommandClassification {
  const cleanUrl = url.split('?')[0] ?? url;
  for (const rule of COMMAND_RULES) {
    if (rule.pattern.test(cleanUrl)) {
      return rule.classification;
    }
  }
  if (method === 'PUT' || method === 'PATCH') {
    return { commandType: 'generic.conditional_update', safetyClass: 'conditional', requiresVersionCheck: true };
  }
  return { commandType: 'generic.conditional_post', safetyClass: 'conditional', requiresVersionCheck: true };
}

export function isOfflineEligibleUrl(url: string): boolean {
  return classifyOfflineCommand(url).safetyClass !== 'online_only';
}

function extractExpectedVersion(body: string): number | null {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const v = parsed.expectedTaskVersion ?? parsed.expectedVersion ?? parsed.version;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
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
    if (!Array.isArray(parsed)) return [];
    let migrated = false;
    const normalized = (parsed as QueuedScanMutation[]).map((item) => {
      if (item.appVersion && item.appVersion !== SCAN_APP_SCHEMA_VERSION && item.status !== 'conflict') {
        migrated = true;
        return {
          ...item,
          status: 'conflict' as const,
          lastError: `Queued under app schema v${item.appVersion} (current v${SCAN_APP_SCHEMA_VERSION}); review before syncing.`,
        };
      }
      return item;
    });
    if (migrated) saveQueue(normalized);
    return normalized;
  } catch {
    return [];
  }
}

export function enqueueOfflineMutation(
  mutation: Omit<QueuedScanMutation, 'id' | 'queuedAt'>,
): QueuedScanMutation {
  const classification = classifyOfflineCommand(mutation.url, mutation.method);
  if (classification.safetyClass === 'online_only' || mutation.safetyClass === 'online_only') {
    throw new Error(`Operation ${mutation.url} is online-only (requires live validation) and cannot be queued offline.`);
  }

  const existing = listOfflineMutations();
  if (
    mutation.idempotencyKey &&
    existing.some((m) => m.idempotencyKey === mutation.idempotencyKey)
  ) {
    return existing.find((m) => m.idempotencyKey === mutation.idempotencyKey)!;
  }

  const maxSeq = existing.reduce((acc, m) => Math.max(acc, m.seq ?? 0), monotonicSeq);
  monotonicSeq = maxSeq + 1;

  const entry: QueuedScanMutation = {
    ...mutation,
    ...(currentOfflineUserId ? { userId: currentOfflineUserId } : {}),
    id: `off-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    seq: monotonicSeq,
    appVersion: mutation.appVersion ?? SCAN_APP_SCHEMA_VERSION,
    deviceId: mutation.deviceId ?? getOfflineDeviceId(),
    commandType: mutation.commandType ?? classification.commandType,
    expectedVersion: mutation.expectedVersion ?? extractExpectedVersion(mutation.body),
    status: mutation.status ?? 'pending',
    attempts: mutation.attempts ?? 0,
    lastError: mutation.lastError ?? null,
    safetyClass: classification.safetyClass,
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
  sender: (
    item: QueuedScanMutation,
  ) => Promise<boolean | { ok: boolean; conflict?: boolean; statusCode?: number; error?: string }>,
): Promise<{ flushed: number; remaining: number }> {
  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  activeFlushPromise = (async () => {
    const queue = [...listOfflineMutations()].sort((a, b) => {
      if (a.seq !== undefined && b.seq !== undefined && a.seq !== b.seq) {
        return a.seq - b.seq;
      }
      return a.queuedAt.localeCompare(b.queuedAt);
    });
    if (queue.length === 0) return { flushed: 0, remaining: 0 };

    const deviceId = getOfflineDeviceId();
    const outcomes = new Map<string, QueuedScanMutation | null>();
    const blockedEntities = new Set<string>();
    let flushed = 0;

    for (const item of queue) {
      if (currentOfflineUserId && item.userId && item.userId !== currentOfflineUserId) {
        outcomes.set(item.id, null);
        continue;
      }
      if (item.deviceId && item.deviceId !== deviceId) {
        outcomes.set(item.id, {
          ...item,
          status: 'conflict',
          lastError: 'Device mismatch: queued on a different handheld device.',
        });
        continue;
      }

      const entityKey =
        item.entityType && item.entityId ? `${item.entityType}:${item.entityId}` : null;

      if (item.status === 'conflict') {
        if (entityKey) blockedEntities.add(entityKey);
        outcomes.set(item.id, item);
        continue;
      }

      if (entityKey && blockedEntities.has(entityKey)) {
        // Preserve strict per-entity ordering: do not replay later mutations behind a conflicted/failed head
        outcomes.set(item.id, item);
        continue;
      }

      try {
        const result = await sender({ ...item, status: 'syncing' });
        const ok = typeof result === 'boolean' ? result : result.ok;
        if (ok) {
          flushed += 1;
          outcomes.set(item.id, null);
        } else {
          const isVersionOrConflictStatus =
            typeof result === 'object' &&
            (Boolean(result.conflict) ||
              result.statusCode === 409 ||
              result.statusCode === 412 ||
              result.statusCode === 422);
          const errorMsg = typeof result === 'object' ? result.error ?? null : 'Sync failed';
          if (entityKey) blockedEntities.add(entityKey);
          outcomes.set(item.id, {
            ...item,
            status: isVersionOrConflictStatus ? 'conflict' : 'failed',
            attempts: (item.attempts ?? 0) + 1,
            lastError: errorMsg,
          });
        }
      } catch (err) {
        if (entityKey) blockedEntities.add(entityKey);
        outcomes.set(item.id, {
          ...item,
          status: 'failed',
          attempts: (item.attempts ?? 0) + 1,
          lastError: err instanceof Error ? err.message : 'Network error during sync',
        });
      }
    }

    // Merge outcomes with any items enqueued while flushing so concurrent scans are never lost
    const latest = listOfflineMutations();
    const merged: QueuedScanMutation[] = [];
    for (const item of latest) {
      if (!outcomes.has(item.id)) {
        merged.push(item);
      } else {
        const updated = outcomes.get(item.id);
        if (updated) {
          merged.push(updated);
        }
      }
    }

    saveQueue(merged);
    return { flushed, remaining: merged.length };
  })();

  try {
    return await activeFlushPromise;
  } finally {
    activeFlushPromise = null;
  }
}

export function resetFailedOfflineMutation(id: string): void {
  const next = listOfflineMutations().map((item) =>
    item.id === id
      ? {
          ...item,
          appVersion: SCAN_APP_SCHEMA_VERSION,
          status: 'pending' as const,
          lastError: null,
        }
      : item,
  );
  saveQueue(next);
}
