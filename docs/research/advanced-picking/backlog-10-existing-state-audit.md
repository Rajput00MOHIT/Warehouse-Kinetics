# Backlog 10 — Existing-State Audit (`R06` / `DM-09`)

**Task:** Task #49 (Backlog 10) — Advanced Picking Extensions (`B10-A01`)  
**Source References:** `R06`, `DM-09`  
**Audit Date:** 2026-12-02  
**Execution Mode:** Research & Architecture Only (Implementation Not Started)

---

## 1. Canonical Task Register & Migration Baseline Verification

- **Canonical Task Number:** **Task #49** is the next available task number in `docs/roadmap/phase-status-and-roadmap.md` following **Task #48 (Backlog 09 · `R05`, `DM-08`) — Order Promise & Release Optimization**. No prior `Backlog 10` or `Task #49` entry exists in the repository.
- **Migration Baseline:** Migrations `0001` through `0041` exist. Earlier 406-test QA closure covered `0001`–`0038`; later development added `0039_inbound_container_pallet_qc.sql` (Task #46), `0040_count_governance.sql` (Task #47), and `0041_order_promise_release.sql` (Task #48).

---

## 2. Existing Order-to-Picking Lifecycle Audit

| Stage | Authoritative Module & Service | Key Tables | Frontend / Mobile |
|---|---|---|---|
| **Order Intake & Commitments** | `WH-08` (`Wh08Service`), `OrderPromiseService` (Task #48) | `outbound_orders`, `outbound_order_lines`, `client_shelf_life_rules`, `order_release_policies` | `OrdersWorkspacePage.tsx`, `OrderPromisePage.tsx` |
| **Inventory Availability & Allocation** | `WH-08` (`Wh08Service.allocateOrder`) | `inventory_balances` (`WH-06`), `order_allocations`, `reservation_events` | `OrderDetailPage.tsx` |
| **Release & Throttling** | `OrderPromiseService.evaluateAndReleaseOrder` -> `Wh08Service.releaseToPicking` | `order_promise_evaluations`, `order_release_decisions`, `outbound_orders` | `OrderPromisePage.tsx`, `OrderDetailPage.tsx` |
| **Wave & Batch/Cluster Grouping** | `WMS-WAVE01` (`WaveService`) + `WMS-REPLENISH01` + `WMS-ROUTE01` | `pick_waves`, `pick_wave_orders` | `PickingWavesTab.tsx`, `WaveDetailPage.tsx` |
| **Pick Task Materialization & Assignment** | `WH-09` (`Wh09Service.materializePickTask`, `assignPickTask`, `claimPickTask`) + `WMS-WORK01` (`WorkService`) | `pick_tasks`, `pick_task_lines`, `work_items` | `PickingWorkspacePage.tsx`, `WorkOrchestrationPage.tsx` |
| **Pick Execution & Ledger Commit** | `WH-09` (`Wh09Service.confirmPick`), `WaveService.confirmBatchPick` | `pick_executions`, `inventory_balances`, `inventory_ledger_entries`, `reservation_events` | `PickTaskDetailPage.tsx`, `ScanPickingPage.tsx` |
| **Exceptions & Short-Pick Recovery** | `WH-09` (`Wh09Service.reportPickException`, `resolvePickException`) | `pick_exceptions` | `PickTaskDetailPage.tsx` |
| **Consolidation & Handover to Packing** | Task #40 (`ConsolidationService`) + `WH-10` (`Wh10Service.materializePackTask`) | `put_walls`, `put_wall_compartments`, `pack_tasks` | `ConsolidationWorkspacePage.tsx`, `PackingWorkspacePage.tsx` |

---

## 3. Classification of Existing Picking Strategies

| Strategy | Classification | Repository Evidence & Limitations |
|---|---|---|
| **Discrete / Single-Order Picking** | **Fully implemented** | `Wh09Service` (`materializePickTask`, `confirmPick`, `reportPickException`, `resolvePickException`) + `ScanPickingPage.tsx`. |
| **Wave-Based Picking** | **Implemented with limitations** | `WaveService` (`pick_waves`, `pick_wave_orders`) supports `batch`, `cluster`, `priority`, `carrier_cutoff`, replenishment check, and `WMS-ROUTE01` sequencing, but requires manual order selection (no rule-based wave auto-builder). |
| **Batch Picking** | **Implemented with limitations** | `WaveService.confirmBatchPick` aggregates identical `(locationId, productId, batchNumber)` across wave orders and distributes via `Wh09Service.confirmPick`, but `@ops/scan-web` has no batch-pick screen. |
| **Cluster / Cart-Based Picking** | **Partially implemented** | `pick_wave_orders.tote_code` and `wave_type = 'cluster'` exist, but there is no cart/compartment scan verification, tote-to-order validation, or mobile cluster-pick UI. |
| **Zone Picking / Pick-and-Pass** | **Not implemented** | `zones` (`0001`) exist, but `pick_tasks` are strictly 1:1 with `outbound_orders` (no zone-split sub-tasks, no sequential/parallel zone handoff, no multi-zone consolidation gate). |
| **Two-Stage Picking** | **Partially implemented** | Batch pick (`WMS-WAVE01`) -> Put-Wall sortation (Task #40 `ConsolidationService`) -> `WH-10` packing exists, but lacks mobile batch-to-tote handoff scanning. |
| **Pick-Path Optimization** | **Implemented with limitations** | `WMS-ROUTE01` (`routing.engine.ts`) computes deterministic Dijkstra + 2-opt TSP routes at release time; no mid-pick dynamic recalculation or congestion weighting from active pickers. |
| **Priority-Based & Replenishment-Triggered** | **Fully implemented** | `OrderPromiseService` (Task #48) + `outbound_orders.priority` + `WaveService.releaseWave` calling `ReplenishmentService` + `WorkService` dependency blocking. |
| **Goods-to-Person / Light / Voice (MHE)** | **Not implemented** | No MHE/WCS driver or Pick-to-Light/Voice integration exists. |
