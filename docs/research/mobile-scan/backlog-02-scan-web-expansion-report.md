# Task #41 (Backlog 02 · DM06-03 / DM07-03 / DM12-01) — Mobile Scan Web Expansion Report

## 1. Existing-State Audit Findings

- `@ops/scan-web` already contained `SCAN-F04` (`WH-04`, `WH-05`, `WH-09`, `WH-10`) and `SCAN-F05` (`WH-06` `ScanCycleCountPage.tsx`, `WH-07` `ScanMovementsPage.tsx`).
- **Missing Capabilities:**
  1. `ScanCycleCountPage.tsx` lacked session search/filtering on the discovery screen.
  2. `ScanMovementsPage.tsx` only supported `WH-07` `internal_movement_tasks` and had no integration with `WMS-REPLENISH01` (`replenishment_recommendations`).
  3. **Mobile RMA Intake (`WH-12`)** did not exist in `@ops/scan-web`.

## 2. Files Created & Modified

- **API Client:** [`scanApi.ts`](file:///Users/webkorps/Desktop/new%20product/scan-web/src/services/scanApi.ts) — added `listReplenishmentTasks`, `startReplenishmentTask`, `executeReplenishmentTask`, `listRmas`, `getRmaDetail`, and `receiveRmaLine`.
- **Cycle Counting (`DM06-03`):** [`ScanCycleCountPage.tsx`](file:///Users/webkorps/Desktop/new%20product/scan-web/src/features/cycle-counts/ScanCycleCountPage.tsx) — added session search/filter while preserving blind-count mode and `WH-06` ledger ownership.
- **Replenishment & Movements (`DM07-03`):** [`ScanMovementsPage.tsx`](file:///Users/webkorps/Desktop/new%20product/scan-web/src/features/movements/ScanMovementsPage.tsx) — added `Movements` / `Replenishment` mode toggle and full `WMS-REPLENISH01` scan-to-execute flow (source bin -> SKU -> qty -> destination pick bin -> idempotent execution via `Wh07Service`).
- **Mobile RMA Intake (`DM12-01`):** [`ScanReturnsPage.tsx`](file:///Users/webkorps/Desktop/new%20product/scan-web/src/features/returns/ScanReturnsPage.tsx) — RMA scan/search discovery, quarantine location + returned SKU barcode verification, batch/qty intake, and `WH-12` quarantine receipt submission (`POST /api/v1/returns/rmas/:rmaId/receive`).
- **Routing & Hub:** [`App.tsx`](file:///Users/webkorps/Desktop/new%20product/scan-web/src/app/App.tsx) (`/returns`, `WH12_EXECUTE_ROLES`) and [`ScanHubPage.tsx`](file:///Users/webkorps/Desktop/new%20product/scan-web/src/features/hub/ScanHubPage.tsx).
- **Tests:** [`ScanExpansionBacklog02.test.tsx`](file:///Users/webkorps/Desktop/new%20product/scan-web/test/ScanExpansionBacklog02.test.tsx).

## 3. Verification & Limitations

- **`@ops/scan-web` Vitest Suite:** **3/3 files, 14/14 tests passed** (`ScanApp.test.tsx` 5/5, `ScanWorkflowsF05.test.tsx` 6/6, `ScanExpansionBacklog02.test.tsx` 3/3).
- **Database & API:** Zero new migrations required; reuses `WH-06`, `WH-07`, `WMS-REPLENISH01`, and `WH-12` backend APIs.
- **Known Limitations / Deferred:** Offline store-and-forward queue (`DM16-03`) and physical Zebra printer integration remain deferred.
