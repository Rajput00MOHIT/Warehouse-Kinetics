# Backlog 10 — Workflow & Architecture Proposal (`R06` / `DM-09`)

**Task:** Task #49 (Backlog 10) — Advanced Picking Extensions (`B10-A01`)  
**Source References:** `R06`, `DM-09`  
**Status:** Proposal Only (No Migrations, APIs, or Code Implemented in `B10-A01`)  
**Date:** 2026-12-02

---

## 1. Domain Ownership Preservation

- **WH-06:** Sole owner of `inventory_balances` and `inventory_ledger_entries`.
- **WH-08:** Sole owner of `outbound_orders`, `order_allocations`, and `reservation_events`.
- **WH-09:** Sole owner of `pick_tasks`, `pick_task_lines`, `pick_executions`, and `pick_exceptions`.
- **WMS-WAVE01:** Sole owner of `pick_waves` and `pick_wave_orders`.
- **WMS-ROUTE01:** Sole owner of spatial graph & TSP/Dijkstra pick-path sequencing (`computeRouteForWarehouseLocations`).
- **WMS-WORK01:** Sole owner of unified `work_items` dispatch & `WMS-LABOUR01` eligibility.
- **WH-10 & Task #40 (`ConsolidationService`):** Sole owners of Put-Wall sortation and `pack_tasks`.

---

## 2. Proposed Workflows (7 Core Operational Flows)

```mermaid
flowchart LR
    OP["Task #48 OrderPromise (Eligible)"] --> STRAT["Strategy Selector (Discrete / Batch / Cluster / Zone)"]
    STRAT -->|"Single-Order"| WH09["WH-09 Discrete Pick"]
    STRAT -->|"Batch / Cluster"| WAVE["WMS-WAVE01 + Cart/Tote Scan"]
    STRAT -->|"Multi-Zone"| ZONE["Zone Pick / Pick-and-Pass"]
    WAVE -->|"WMS-ROUTE01"| SCAN["@ops/scan-web Execution"]
    WH09 -->|"WMS-ROUTE01"| SCAN
    ZONE -->|"Zone Handoff"| SCAN
    SCAN -->|"Short Pick"| EXC["WH-09 Exception + Backlog 08 Trigger"]
    SCAN -->|"Picked"| GATE["Multi-Zone / Put-Wall Gate"]
    GATE --> WH10["WH-10 Packing"]
```

### 2.1 Existing vs. Proposed Workflows
1. **Single-Order Picking (Existing `WH-09` + Proposed Mobile Exception):** Triggered on `WH-09` task release; picker scans location -> SKU -> qty in `ScanPickingPage.tsx`. *Proposed extension:* mobile `Report Short/Damage` action calling `Wh09Service.reportPickException`.
2. **Batch / Cluster Picking (Extended `WMS-WAVE01`):** Triggered when wave `wave_type IN ('batch', 'cluster')` is released. For `cluster`, picker scans cart + target `tote_code` per order allocation; `WaveService.confirmBatchPick` distributes picks across `Wh09Service.confirmPick` idempotently.
3. **Zone Picking — Parallel & Sequential Pick-and-Pass (Proposed):** Triggered when an order spans multiple `zones`. Creates `pick_task_zone_segments` (one per `(pick_task_id, zone_id)`, with `sequence_order` for sequential `pick_and_pass` or concurrent for `parallel`). In `pick_and_pass`, Zone `N+1` unlocks only after Zone `N` records `handed_off` with a `tote_code`.
4. **Pick-Path Execution (Existing `WMS-ROUTE01` + Proposed Dynamic Recalculation):** Uses `RoutingService.computeRouteForWarehouseLocations` at release; proposed `POST /api/v1/picking/tasks/:taskId/resequence` recomputes remaining unpicked lines if an aisle edge is marked `is_blocked`.
5. **Short-Pick Recovery (Extended `WH-09` + Backlog 08):** Picker reports `short_pick` -> `Wh09Service.reportPickException` sets `exception_hold` -> optionally invokes `CountGovernanceService.fireTrigger` (`pick_discrepancy`) -> supervisor resolves via `resolvePickException` (`short_close` releases `order_allocations` in `WH-08`).
6. **Multi-Zone Order Completion (Proposed):** `WH-10` `Wh10Service.materializePackTask` (and `ConsolidationService`) verifies all `pick_task_zone_segments` for the `pick_task_id` are `completed` before allowing packing.
7. **Picking-to-Packing Handover (Existing `WH-10` / Task #40):** Completed discrete/zone picks materialize `pack_tasks`; batch picks route through `put_walls` (`ConsolidationService`) into `pack_tasks`.

---

## 3. Proposed Data Architecture (Additive Only — Not Applied in `B10-A01`)

1. **`pick_strategy_rules` (New Table):**
   - `(id, warehouse_id, client_id NULLABLE, rule_name, strategy_type ['discrete','batch','cluster','zone_parallel','zone_pick_and_pass'], min_lines, max_lines, require_multi_zone, max_orders_per_batch, priority_order, is_active, created_by, created_at, updated_at)`
   - FK to `warehouses(id)` (`ON DELETE RESTRICT`); unique active `priority_order` per warehouse.
2. **`pick_task_zone_segments` (New Table):**
   - `(id, warehouse_id, pick_task_id, zone_id, sequence_order, execution_mode ['parallel','pick_and_pass'], status ['pending','locked','in_progress','handed_off','completed','cancelled'], tote_code, assigned_to, started_at, handed_off_at, completed_at, version)`
   - FK to `pick_tasks(id)` (`ON DELETE CASCADE`) and `zones(id)` (`ON DELETE RESTRICT`); `UNIQUE (pick_task_id, zone_id)`.
3. **`pick_task_lines` Additive Column:**
   - `zone_segment_id UUID REFERENCES pick_task_zone_segments(id) ON DELETE SET NULL` (nullable for backward compatibility with single-zone tasks).
4. **Rollback:** Additive tables/columns can be cleanly dropped without affecting existing `WH-09` or `WMS-WAVE01` rows.

---

## 4. Proposed API Architecture (Not Implemented in `B10-A01`)

| Method & Route | Purpose | Auth & Scope | Idempotency / Validation |
|---|---|---|---|
| `POST /api/v1/picking/strategy/recommend` | Recommend picking strategy & wave candidates for eligible orders | `WH09_MANAGE_ROLES` + `assertWarehouseScope` | Read-only evaluation; Zod validated |
| `POST /api/v1/picking/waves/auto-build` | Auto-create `WMS-WAVE01` wave from eligible orders using `pick_strategy_rules` | `WH09_MANAGE_ROLES` + `assertWarehouseScope` | `idempotencyKey` |
| `GET /api/v1/picking/tasks/:taskId/zones` | List zone segments & handoff status for a pick task | `WH09_READ_ROLES` + `assertWarehouseScope` | Read-only |
| `POST /api/v1/picking/tasks/:taskId/zones/:segmentId/handoff` | Complete/hand off zone segment & unlock next sequential zone | `WH09_EXECUTE_ROLES` + `assertWarehouseScope` | Optimistic `version` + `toteCode` required |
| `POST /api/v1/picking/tasks/:taskId/resequence` | Recompute `route_snapshot` for remaining unpicked lines via `WMS-ROUTE01` | `WH09_EXECUTE_ROLES` + `assertWarehouseScope` | Optimistic `version` |
| `GET /api/v1/picking/productivity` | Aggregate pick rate (units/hr, lines/hr) & exception rate per operator | `WH09_READ_ROLES` + `assertWarehouseScope` | Read-only |

---

## 5. Recommended Implementation Sequence (Post-Approval)

1. **B10-B01 (Schema & Contracts):** Additive migration `0042_advanced_picking_extensions.sql` + `@ops/contracts` schemas.
2. **B10-C01 (Zone Picking & Strategy Engine):** `ZonePickingService` (`pick_task_zone_segments`, `WH-10` completion gate) + `PickStrategyService` + dynamic `WMS-ROUTE01` resequencing.
3. **B10-D01 (Mobile Scan Expansion `@ops/scan-web`):** Wave batch/cluster tote-scan execution + zone handoff + mobile short-pick exception reporting (with optional Backlog 08 perpetual count trigger).
4. **B10-E01 (Web UI & Productivity Telemetry):** `PickingWorkspacePage` strategy/zone tabs + productivity metrics + focused PostgreSQL & Vitest suites.
