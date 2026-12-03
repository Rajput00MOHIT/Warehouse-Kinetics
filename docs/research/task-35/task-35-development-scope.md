# Task #35 (`WMS-WAVE01`) — Wave Management & Batch/Cluster Picking Scope

**Task:** Task #35 (`WMS-NEXT` -> `WMS-WAVE01`)  
**Date:** 2026-12-01  
**Selected Workstream:** **Wave Management & Batch/Cluster Picking (`WH-09` / `WH-08` Fulfillment Optimization)**

---

## 1. Candidate Evaluation & Selection Rationale

After inspecting `docs/roadmap/phase-status-and-roadmap.md`, `docs/research/wms-complete-functional-benchmark-and-gap-checklist.md`, and `backend/src/modules/`:

| Candidate Workstream | Benchmark Severity | Readiness & Reuse | Decision |
|---|---|---|---|
| **Wave Management & Batch/Cluster Picking (`WMS-WAVE01`)** | **Critical** (DM-09) / **High** (Phase 2) | **Ready:** `WH-08` allocation & `WH-09` `Wh09Service.materializePickTask` / `confirmPick` are 100% mature. | **SELECTED** |
| Dynamic Slotting & ABC Velocity (`DM-01`) | High | Requires historical velocity & volumetric cube data across SKUs; lower immediate throughput ROI than wave picking. | Deferred |
| Automated 3D Cartonization & Put-Walls (`DM-10`) | High | Depends on batch/wave picking existing first to feed put-wall sortation. | Deferred |
| Native Mobile App (`DM-16`) | Medium | `@ops/scan-web` already covers mobile barcode & camera workflows. | Deferred |

**Why `WMS-WAVE01` First:**
Currently `WH-09` supports strictly discrete single-order picking (`1 outbound_order = 1 pick_task`). Warehouse pickers must walk the same aisles repeatedly for orders sharing SKUs. Implementing **Wave Management & Batch/Cluster Picking** directly on top of `WH-08` and `WH-09` enables operators to group orders into waves, view a location-ordered consolidated pick list, assign cluster totes, and execute batch picks through `Wh09Service.confirmPick` without duplicating inventory or ledger logic.

---

## 2. Business Problem & Target Users
- **Problem:** Discrete single-order picking causes excessive warehouse travel time and prevents cutoff-based or carrier-based batching.
- **Target Users & Roles:**
  - `warehouse_admin`, `warehouse_manager`, `operations_supervisor`: create, release, assign, and cancel picking waves (`WH09_MANAGE_ROLES` / `WH08_RELEASE_ROLES`).
  - `picking_operator`: claim/start wave picking and execute consolidated batch picks (`WH09_EXECUTE_ROLES`).
  - `viewer`: read-only wave visibility (`WH09_READ_ROLES`).

---

## 3. Functional Requirements
1. **Wave Creation & Order Grouping:** Create `draft` waves (`batch`, `cluster`, `priority`, `carrier_cutoff`) in a single warehouse from eligible `released_to_picking` outbound orders, optionally assigning `toteCode` per order for cluster cart picking. Prevent an order from belonging to multiple active non-cancelled waves.
2. **Wave Release & WH-09 Materialization:** Release a `draft` wave to `released`, automatically materializing `WH-09` `pick_tasks` via `Wh09Service.materializePickTask` (for orders without an existing active pick task) and linking `pick_tasks.wave_id`.
3. **Consolidated Location-Ordered Pick List:** Aggregate `pick_task_lines` across all orders in the wave by `(locationCode, productId, batchNumber)` sorted by `locationCode` ascending, showing total required/picked/remaining quantities and per-order/tote allocations.
4. **Authoritative Batch Pick Execution:** Execute a consolidated batch pick for a `(locationId, productId)` item, distributing the picked quantity across underlying `pick_task_lines` via `Wh09Service.confirmPick` so all `WH-06` `pick_out` ledger entries, reservation decrements, and `WH-08` order status updates remain 100% authoritative.
5. **Wave Lifecycle & Cancellation:** Automatically advance wave status (`released` -> `in_progress` -> `completed`) as tasks are picked; allow cancelling unstarted waves without cancelling underlying orders.
6. **Frontend Workspace:** Add a `Picking Waves` tab inside `PickingWorkspacePage.tsx` (`PickingWavesTab.tsx`) and a dedicated `/picking/waves/:waveId` (`WaveDetailPage.tsx`) route for consolidated batch/cluster picking execution.

---

## 4. Explicit Exclusions
- Put-wall hardware sortation / pick-to-light / voice headsets.
- Automated 3D cartonization or TSP/serpentine coordinate-graph routing beyond deterministic `location_code` ordering.
- Reopening `WMS-PORTAL-CLOSURE`, `WMS-CARRIER01`, or `WMS-REVERSE01`.
- Comprehensive QA, penetration testing, or production deployment.
