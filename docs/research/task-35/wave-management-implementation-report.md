# Task #35 (`WMS-WAVE01`) — Wave Management & Batch/Cluster Picking Implementation Report

**Task:** Task #35 (`WMS-NEXT` -> `WMS-WAVE01`)  
**Date:** 2026-12-01  
**Status:** Complete (`DEVELOPMENT FIRST` — verified with live PostgreSQL integration tests, frontend UI tests, workspace `typecheck`, and `build`)

---

## 1. Selection & Architecture Summary
- Selected **Wave Management & Batch/Cluster Picking (`WMS-WAVE01`)** from `docs/research/wms-complete-functional-benchmark-and-gap-checklist.md` (DM-09 Critical / Phase 2 High), as `WH-08` allocation and `WH-09` picking execution were mature while picking was strictly discrete (`1 order = 1 pick_task`).
- Built on top of `WH-08` (`outbound_orders`) and `WH-09` (`Wh09Service.materializePickTask`, `claimPickTask`, `startPickTask`, `confirmPick`) so all `WH-06` `pick_out` ledger entries, reservation decrements, and order status transitions remain 100% authoritative.

---

## 2. Database & Contracts
- [0030_wave_management.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0030_wave_management.sql): Added `pick_waves`, `pick_wave_orders` (`uq_pick_wave_active_order`), and nullable `pick_tasks.wave_id`.
- [wave.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wave/wave.contract.ts) & [index.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/index.ts): Exported `PickWave`, `PickWaveOrderItem`, `WaveConsolidatedPickLine`, `CreatePickWaveSchema`, `ConfirmWaveBatchPickSchema`, `AssignPickWaveSchema`, and `CancelPickWaveSchema`.

---

## 3. Backend (`@ops/api`)
- [wave.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wave/wave.repository.ts), [wave.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wave/wave.service.ts), [wave.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wave/wave.routes.ts), and [app.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/app.ts):
  - `/api/v1/waves` (`GET`, `POST`), `/api/v1/waves/:waveId` (`GET`), `/release` (`POST`), `/assign` (`POST`), `/confirm-pick` (`POST`), `/cancel` (`POST`).
  - Consolidated route aggregation sorted by `location_code ASC, sku_code ASC`.
  - Batch pick confirmation distributes quantity across underlying `pick_task_lines` using `Wh09Service.confirmPick` and advances `pick_waves.status` to `in_progress` / `completed`.

---

## 4. Frontend (`@ops/web`)
- [waveClient.ts](file:///Users/webkorps/Desktop/new%20product/frontend/src/services/waveClient.ts)
- [PickingWavesTab.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/picking/PickingWavesTab.tsx) & [PickingWorkspacePage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/picking/PickingWorkspacePage.tsx): Added `Picking Waves` tab and `Create Picking Wave` drawer with cluster `toteCode` assignment.
- [WaveDetailPage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/picking/WaveDetailPage.tsx) & [App.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/app/App.tsx): Added `/picking/waves/:waveId` route with `Release Wave`, `Cancel Wave`, consolidated pick route table, and `Confirm Batch Pick` drawer.

---

## 5. Verification & Limitations
- **Backend Live PostgreSQL Tests** ([wave.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/wave.postgres.test.ts)): `4/4` passed against live PostgreSQL (`warehouse_ops`).
- **Frontend UI Tests** ([WavePicking.test.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/test/WavePicking.test.tsx)): `1/1` passed (`jsdom`, mocked `fetch`).
- **Workspace Typecheck & Build** (`npm run typecheck && npm run build`): Passed (`exit 0`) across all 5 workspaces.
- **Limitations:** Put-wall sortation hardware and TSP coordinate-graph routing remain deferred per [task-35-development-scope.md](file:///Users/webkorps/Desktop/new%20product/docs/research/task-35/task-35-development-scope.md); routing uses deterministic `location_code` ascending order.
