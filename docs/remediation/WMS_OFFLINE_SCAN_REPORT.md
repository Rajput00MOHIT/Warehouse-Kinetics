# WMS Offline Scan Queue & CSRF Repair Report (`GAP-07`)

- **Root Cause:** `enqueueOfflineMutation` was unused by scan workflows, and `ScanShell.tsx` `syncQueue()` used raw `fetch()` without `x-csrf-token` or `API_BASE_URL`.
- **Changes:**
  - `scan-web/src/services/offlineQueue.ts`: Added `idempotencyKey` deduplication, `isOfflineEligibleUrl()` safety classification (blocking `/approve`, `/reject`, `/finalize`, `/allocate`, `/billing`, `/users`), `status` (`pending | syncing | synced | failed | conflict`), `resetFailedOfflineMutation`, `removeOfflineMutation`.
  - `scan-web/src/layouts/ScanShell.tsx`: Updated `syncQueue()` to use `apiFetch` (with `credentials: 'include'` and `x-csrf-token`), plus Offline Sync Recovery banner with Retry/Discard controls.
  - `scan-web/src/services/scanApi.ts`: Wired `offlineAwarePost` into `recordPutawayPlacement`, `confirmPick`, `submitCycleCountLine`, and `confirmDispatch`.
- **Verification:** `scan-web/test/ScanOfflineQueue.test.tsx` & `ScanGapsRemediation.test.tsx` (3/3 passed).
