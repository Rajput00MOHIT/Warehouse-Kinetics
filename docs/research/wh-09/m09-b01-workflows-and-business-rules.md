# WH-09 · Picking & Wave Execution — Phase B: Workflows & Business Rules (`M09-B01`)

**Task Identity:** `WH-09` — Picking & Wave Execution · Phase B (`M09-B01`)  
**Date:** 2026-11-26  
**Execution Mode:** READ-ONLY — specification and research only (zero code, schema, migration, contract, permission, seed, or UI changes)  
**Predecessors:** `WH-08` formally closed (`M08-G01`, `2026-11-26`); `WH-09` Phase A complete ([wh-09-phase-a-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-09/wh-09-phase-a-domain-research-and-existing-state-audit.md))

---

## 1. Context Reviewed
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md), [wh-09-phase-a-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-09/wh-09-phase-a-domain-research-and-existing-state-audit.md)
- [m08-g01-module-acceptance-and-closure-review.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-08/m08-g01-module-acceptance-and-closure-review.md), [wh-08-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-08/wh-08-schema-and-migration-plan.md) (`M08-C03-R01`, `M08-C03-R02`)
- [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md), [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts)
- `0001_wh01_warehouse_location_setup.sql`, `0010_wh06_inventory_control.sql`, `0011_wh07_replenishment_internal_movement.sql`, `0012_wh08_order_fulfillment.sql`, `wh06.repository.ts`, `wh07.service.ts`, `wh08.service.ts`

---

## 2. Verified Existing Behavior
- **Verified Existing Behavior:** `WH-08` transitions eligible orders to `outbound_orders.status = 'released_to_picking'` (`outbound_order_lines.line_status = 'released'`, `order_allocations.status = 'released_to_picking'`, `picked_base_qty = 0`), enforced immutable in `WH-08` by `trg_outbound_orders_terminal_immutable` (`0012_wh08_order_fulfillment.sql`).
- **Verified Existing Behavior:** `order_allocations.status` supports 6 states: `reserved`, `unreserved` (terminal), `released_to_picking`, `partially_picked`, `picked` (terminal), and `short_closed` (terminal) (`0012:154-156`, `M08-C03-R01`).
- **Verified Existing Behavior:** `WH-06` (`0010`, `wh06.repository.ts:595`) owns `inventory_balances` and `inventory_ledger_entries`; `chk_inv_ledger_type` (`0011:9-24`) does not yet include a pick movement type.
- **Verified Existing Behavior:** `WH-01` (`0001:62,88`) supports `level_type = 'staging_bay'` (`is_leaf_storable = true`) and `is_dispatch_eligible = true`.
- **Unverified / Blocked:** Browser E2E remains unverified (`DevToolsActivePort` missing), `RBAC_MATRIX.md` cross-module API read-role ambiguities remain open, and `WH-08` create-order drawer uses raw UUID inputs.

---

## 3. Proposed WH-09 Scope Tiers
- **Minimum Viable / Recommended First Release (`Recommendation`):**
  1. Direct picking work creation (`pick_tasks` + `pick_task_lines`) from `WH-08` `released_to_picking` orders/allocations (Discrete single-order picking).
  2. Optional lightweight `pick_waves` grouping (`OQ-WH09-02` — recommended for Phase 1 or Phase 1.1).
  3. Hybrid supervisor assign + operator self-claim (`pending` → `assigned` → `in_progress` → `completed` | `exception_hold` | `short_closed` | `cancelled`).
  4. Atomic pick confirmation (partial + full) with barcode/location/batch/serial validation and idempotency.
  5. Short-pick exception reporting & non-self supervisor resolution (`short_closed` releasing remaining `reserved_qty_base`).
- **Deferred to Future Phases (`Recommendation`):** Batch/zone sortation (`WH-10` dependency), automated pick-to-light/conveyor, carrier packing/manifesting (`WH-10`/`WH-11`).

---

## 4. Picking Work Creation & Strategy (`Workflow A`)
- **Proposed Business Rule:** Only `outbound_orders` with `status = 'released_to_picking'` and `order_allocations` with `status IN ('released_to_picking', 'partially_picked')` are eligible for `WH-09` work creation.
- **Granularity (`Proposed Business Rule`):** 1 `pick_task` per `outbound_order` (containing 1 `pick_task_line` per released `order_allocation`, ordered by pick path), preventing duplicate tasks via a partial unique constraint on active `pick_tasks(order_id)` (`status NOT IN ('cancelled')`).
- **Repeated Release / Cancelled Orders (`Proposed Business Rule`):** Because `WH-08` blocks post-release edits/cancels, a `released_to_picking` order cannot be re-released; idempotent task creation returns the existing `pick_task` if already materialized.
- **Strategy Recommendation (`Recommendation` for `OQ-WH09-01`):** Start with **Discrete (Single-Order) Picking** for Phase 1 (zero downstream sortation, lowest complexity, zero `WH-10` dependency), while structuring `pick_waves` (`OQ-WH09-02`) so batch/cluster picking can be added later without breaking `order_allocations` consumption.

---

## 5. Wave Planning vs. Execution Task (`Workflow B`)
- **Proposed Business Rule:** Distinguish **Planning Wave (`pick_waves`)** from **Execution Task (`pick_tasks`)**:
  - `pick_waves` groups multiple `released_to_picking` orders in the same `warehouse_id` by priority/cutoff (`draft` → `released` → `in_progress` → `completed` | `cancelled`).
  - Releasing a wave atomically materializes `pick_tasks` for each included order.
  - **Cancellation:** Before execution starts (`0` picks confirmed), cancelling a wave cancels its `pending`/`assigned` tasks; once any pick is confirmed, the wave cannot be bulk-cancelled—remaining lines must be `short_closed` individually.

---

## 6. Pick Task Lifecycle & Transitions (`Workflow C`)

| Transition | Trigger & Actor | Preconditions & Validation | Side Effects & Audit |
|---|---|---|---|
| `→ pending` | Materialize from `released_to_picking` order or wave release (`WH09_MANAGE_ROLES`) | Order `released_to_picking`; ≥ 1 `released_to_picking` allocation; no active task for order | Create `pick_task` + `pick_task_lines`; `audit_logs` |
| `pending → assigned` | Supervisor assigns (`WH09_MANAGE_ROLES`) or operator self-claims (`WH09_EXECUTE_ROLES`) | Task `pending`; `version` matches; assignee active & scoped to `warehouse_id` | Set `assigned_to`, `assigned_at`, `version + 1`; `audit_logs` |
| `assigned → in_progress` | Assigned operator starts (`WH09_EXECUTE_ROLES`) | `assigned_to === actorId` (or supervisor override); `version` matches | Set `started_at`, `version + 1`; `audit_logs` |
| `in_progress → in_progress` (Partial Pick) | Operator confirms partial qty (`0 < qty < remaining`) | Valid location, SKU, batch/serial, `idempotency_key`; `picked + qty < target` | Commit pick execution (`M08-C03-R02`), update `picked_base_qty` & allocation `partially_picked` |
| `in_progress → completed` | Final pick brings all lines to `picked == target` (or `short_closed`) | All `pick_task_lines` terminal (`picked` or `short_closed`) | Set `completed_at`, `status = 'completed'`; `audit_logs` |
| `in_progress → exception_hold` | Operator reports shortage/damage/wrong bin (`WH09_EXECUTE_ROLES`) | Reason code + affected qty `> 0`; `assigned_to === actorId` | Create `pick_exception` (`open`); block further picks on held line |
| `exception_hold → in_progress / completed` | Non-self supervisor resolves (`WH09_MANAGE_ROLES`, `resolved_by <> reported_by`) | `short_close` releases remaining `reserved_qty_base`; or `reopen` resumes line | Update allocation (`short_closed` if short-closed) + `reservation_events` + `audit_logs` |
| `pending / assigned → cancelled` | Supervisor cancels before any physical pick (`WH09_MANAGE_ROLES`) | `SUM(picked_base_qty) === 0`; cancel reason required | Cancel task; order allocations remain `released_to_picking` (or short-close explicitly) |

---

## 7. Pick Confirmation & Critical Inventory / Allocation Boundary

### A. Physical Movement vs. Inventory Deduction (`Product-Owner Decision Required` in `OQ-WH09-05`)
- **Verified Existing Behavior (`M08-C03-R02`):** `wh-08-schema-and-migration-plan.md:328` specifies that each `WH-09` pick confirmation decrements `inventory_balances.reserved_qty_base` AND `on_hand_qty_base`, posts a negative `WH-06` `inventory_ledger_entries` row (`-pick_qty_base`), increments `order_allocations.picked_base_qty`, and inserts `reservation_events` (`release`, `-pick_qty_base`, `wh09-pick-${allocId}-${pickExecId}`).
- **Alternative Considered (Staging Transfer):** Moving picked stock into an internal `staging_bay` (`is_dispatch_eligible = true`) keeps total warehouse `on_hand_qty_base` intact until `WH-11` Dispatch using paired `-out`/`+in` `WH-06` ledger entries (`pick_stage_out` / `pick_stage_in`), while still decrementing `reserved_qty_base` on the source bin (or transferring reservation to staging).
- **Recommendation (`Recommendation`):** Follow the already-approved `M08-C03-R02` 5-way commit (`pick_out` deduction + logical `picked` state) for Phase 1 simplicity—or, if `OQ-WH09-05` selects physical staging, model it as a paired `WH-06` transfer so total warehouse `on_hand` stays exact without inventing a second ledger. **WH-06 remains the sole inventory ledger authority in both cases.**

### B. Pick Confirmation Validation (`Proposed Business Rule`)
- Validate: `warehouse_id` scope, `task.status === 'in_progress'`, `assigned_to === actorId`, `source_location_id === allocation.location_id`, `product_id === allocation.product_id`, optional barcode lookup match (`WH-03`), UOM multiplier to `qty_base > 0`, `batch_number`/`serial_number` exact match, `picked_base_qty + qty_base <= allocated_base_qty`, and `idempotency_key` + `request_fingerprint`.

---

## 8. Short-Pick Recovery (`OQ-WH09-04`)
- **Proposed Business Rule:** When physical stock at the pick bin is short/missing/damaged, operator reports `pick_exception` (`exception_hold`). Supervisor (non-self) resolves via:
  1. **`short_close`:** Sets `order_allocations.status = 'short_closed'`, decrements `inventory_balances.reserved_qty_base` by `allocated_base_qty - picked_base_qty`, emits `reservation_events` (`release`, `-remaining`, `wh09-short-${allocId}`).
  2. **Inventory Reconciliation:** Recommends **manual/advisory escalation to `WH-06` cycle count (`OQ-WH09-04` Option A)** or an explicit supervisor-triggered `WH-06` blind cycle count on that `(location_id, product_id)`, rather than silently auto-writing off `on_hand_qty_base` without a physical count.

---

## 9. Concurrency, Idempotency & RBAC (`OQ-WH09-06`)
- **Concurrency (`Proposed Business Rule`):** Lock `pick_tasks` `FOR UPDATE`, `order_allocations` `FOR UPDATE`, and `inventory_balances` `FOR UPDATE` in deterministic `(location_id, stock_state, id)` order inside `withTransaction(...)`.
- **Idempotency (`Proposed Business Rule`):** Operation-scoped keys (`wh09-pick-${allocId}-${pickExecId}`, `wh09-short-${allocId}`) prevent duplicate deductions on mobile network retries; mismatched payloads return `409 CONFLICT`.
- **RBAC (`Product-Owner Decision Required`):**
  - `WH09_READ_ROLES`: `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `picking_operator`, `viewer` (note `finance_manager` & `receiving_operator` excluded from nav, or aligned with PO decision).
  - `WH09_MANAGE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller` (wave/task creation, assign, cancel, non-self exception resolution).
  - `WH09_EXECUTE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `picking_operator` (claim, start, confirm-pick, report-exception).

---

## 10. Product-Owner Decision Register (`OQ-WH09-01`–`06`)

| ID | Question & Options | Evidence & Operational / Architectural Impact | Recommended Default | Blocks Phase C? |
|---|---|---|---|---|
| **`OQ-WH09-01`** | **Picking Strategy (Phase 1):** (A) Discrete single-order only; (B) Discrete + Batch/Cluster | `WH-08` releases single orders (`OQ-WH08-07`); Batch/Cluster requires sortation/cart slots (`WH-10` dependency). | **Option A (Discrete only)** | **Yes** |
| **`OQ-WH09-02`** | **Wave Planning:** (A) Direct `released_to_picking` → `pick_tasks` (waves in Phase 2); (B) Lightweight `pick_waves` grouping in Phase 1 | Waves add `pick_waves` table & release step; direct tasks get single-order picking live faster while staying wave-extensible. | **Option A (or B if wave cutoff needed now)** | **Yes** |
| **`OQ-WH09-03`** | **Pick-Path Ordering:** (A) Order by `locations.location_code` ASC; (B) Add `pick_sequence` integer column to `locations` | Option A needs zero `WH-01` schema change; Option B requires `locations` alteration & UI maintenance. | **Option A (`location_code` ASC)** | **Yes** |
| **`OQ-WH09-04`** | **Short-Pick Cycle-Count Trigger:** (A) Manual supervisor escalation to `WH-06` cycle count; (B) Auto-create `WH-06` blind cycle count on `short_closed` | Auto-creating cycle counts couples `WH-09` writes to `WH-06` sessions; manual/advisory escalation preserves clean module boundaries. | **Option A (Manual/advisory escalation)** | **Yes** |
| **`OQ-WH09-05`** | **Staging & Inventory Deduction:** (A) `M08-C03-R02` direct `pick_out` deduction + logical `picked` state; (B) Paired `WH-06` transfer to `staging_bay` (`is_dispatch_eligible`) | Option A matches locked `M08-C03-R02` (`wh-08-schema-and-migration-plan.md:328`); Option B preserves warehouse `on_hand` until `WH-11` Dispatch. | **Option A (`M08-C03-R02` 5-way commit)** | **Yes** |
| **`OQ-WH09-06`** | **Role Boundaries (`WH09_*_ROLES`):** Confirm `picking_operator` execute access, `receiving_operator` exclusion, and non-self resolution roles | `picking_operator` is currently blocked from `WH-08` (`403`); needs `WH-09` read/execute access without exposing `WH-08` admin screens. | **Approve proposed `WH09_READ/MANAGE/EXECUTE_ROLES`** | **Yes** |

---

## 11. Business Invariants (`Proposed Business Rule`)
1. `0 < pick_qty_base <= (allocated_base_qty - picked_base_qty)` on `released_to_picking` or `partially_picked` allocations only.
2. No pick may decrement `reserved_qty_base` below `0` or `on_hand_qty_base` below `reserved_qty_base`.
3. Every pick confirmation commits atomically with `WH-06` ledger + `WH-08` `reservation_events` (`release`) + `audit_logs`.
4. `short_closed` releases **only** `allocated_base_qty - picked_base_qty` (never double-releasing already-picked stock).
5. Duplicate requests with the same `idempotency_key` replay idempotently; mismatched payloads fail with `409 CONFLICT`.
6. Non-self exception resolution: `resolved_by <> reported_by`.
7. Cancelled tasks (`SUM(picked_base_qty) = 0`) cannot be picked; tasks with confirmed picks cannot be cancelled (must `short_close`).
8. `WH-09` never performs `WH-10` packing/cartonization or `WH-11` dispatch.

---

## 12. Acceptance Scenarios & Phase C Entry Criteria
- **Future Acceptance Suite (`Proposed`):** Unit/contract Zod validation; live PostgreSQL 16+ integration tests (full pick, partial pick, short-pick + `short_closed`, duplicate idempotency replay/conflict, concurrent claim/pick `FOR UPDATE`, wrong SKU/location/serial rejection, task cancel, RBAC & warehouse scope); and Browser E2E once Chrome/Playwright runner is configured (**currently Unverified / Blocked**).
- **Phase C Entry Criteria:** Explicit Product-Owner approval of `OQ-WH09-01`–`06` (`M09-B02` Decision Lock), confirming picking strategy, wave model, pick sequencing, short-pick recovery, staging/deduction boundary, and `WH09_*_ROLES`.
