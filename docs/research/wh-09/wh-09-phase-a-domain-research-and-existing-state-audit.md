# WH-09 · Picking & Wave Execution — Phase A: Domain Research & Existing-State Audit

**Task Identity:** `WH-09` — Picking & Wave Execution · Phase A (`Domain Research & Existing-State Audit`)  
**Audit Date:** 2026-11-26  
**Execution Mode:** READ-ONLY (zero application code, schema/migration, API, permission, or UI changes)  
**Predecessor:** `WH-08` — Order & Fulfillment, formally closed through `M08-G01` on `2026-11-26` ([m08-g01-module-acceptance-and-closure-review.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-08/m08-g01-module-acceptance-and-closure-review.md))

---

## 1. Executive Findings
- **Verified Existing Behavior:** `WH-08` cleanly implements order intake, `FIFO`/`FEFO`/`LIFO` + shelf-life allocation, `reserved_qty_base` tracking, immutable `reservation_events`, and `release-to-picking` (`order_allocations.status = 'released_to_picking'`), stopping strictly at the `WH-08 → WH-09` handoff boundary (`0012_wh08_order_fulfillment.sql`, `wh08.service.ts`).
- **Verified Existing Behavior:** Zero physical picking, wave planning, pick-task generation, pick confirmation, or short-pick recovery code exists in the repository.
- **Verified Existing Behavior:** `WH-06` `inventory_ledger_entries.chk_inv_ledger_type` (`0011_wh07_replenishment_internal_movement.sql:9-24`) does not yet include a pick deduction movement type (e.g., `'pick_out'`), meaning `WH-09` will require an additive `chk_inv_ledger_type` extension following the `0011` pattern.
- **Proposed Design:** Phase 1 of `WH-09` should prioritize **Discrete (Single-Order) Picking** + optional **Pick Waves / Batch Grouping** consuming `WH-08` `order_allocations` (`released_to_picking` | `partially_picked`) via the atomic 5-way commit established in `M08-C03-R02`, while deferring Packing/Cartonization (`WH-10`) and Shipping/Dispatch (`WH-11`).
- **Unverified / Blocked:** Automated Browser E2E remains blocked (`DevToolsActivePort` missing / no Playwright or Cypress configured), and `RBAC_MATRIX.md` cross-module API read-role ambiguities remain open.

---

## 2. Existing WMS Architecture Summary
- **Verified Existing Behavior:** Modular monorepo (`packages/contracts`, `packages/ui`, `backend`, `frontend`) on Fastify v5 + PostgreSQL 16+ + React/Vite.
- **Verified Existing Behavior:** Sequential SQL migrations `0001`–`0012`; cookie + `x-csrf-token` session auth (`auth.ts`, `0005`); `withTransaction` + deterministic `FOR UPDATE` locking; `idempotency_key` + `request_fingerprint`; immutable `audit_logs` via `Wh06Repository.insertAuditLog`.
- **Verified Existing Behavior:** 9 canonical roles in `packages/contracts/src/common/roles.ts`: `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, `viewer`.

---

## 3. WH-08 Order & Allocation Lifecycle Findings
- **Verified Existing Behavior:**
  - `outbound_orders.status`: `draft` → `confirmed` → `allocated` | `partially_allocated` | `backordered` → `released_to_picking` (terminal/immutable in `WH-08` via `trg_outbound_orders_terminal_immutable`) or `cancelled` (pre-release only).
  - `order_allocations.status` (`0012_wh08_order_fulfillment.sql:154-156`, `M08-C03-R01`): `reserved`, `unreserved` (terminal), `released_to_picking`, `partially_picked`, `picked` (terminal), `short_closed` (terminal).
  - **WH-09 Consumption Rule (`M08-C03-R01`):** `WH-09` may **only** consume `order_allocations` where `status IN ('released_to_picking', 'partially_picked')`.
  - **Atomic 5-Way Pick Commit (`M08-C03-R02`):** Each `WH-09` pick confirmation must atomically update: (1) `inventory_balances` (`reserved_qty_base -= qty`, `on_hand_qty_base -= qty`), (2) `order_allocations` (`picked_base_qty += qty`, `status`), (3) `WH-06` `inventory_ledger_entries` (`-qty`), (4) `WH-08` `reservation_events` (`release`, `-qty`, `idempotency_key = 'wh09-pick-' + allocId + '-' + pickExecId`), and (5) `audit_logs`.
  - **Short-Close Recovery (`M08-C03-R02`):** `remaining = allocated_base_qty - picked_base_qty`; transitions allocation to `'short_closed'`, decrements `reserved_qty_base` by `remaining`, and writes `reservation_events` (`release`, `-remaining`, `wh09-short-${allocId}`) without touching already-picked stock.

---

## 4. WH-06 Inventory Authority Findings
- **Verified Existing Behavior:** `WH-06` (`0010_wh06_inventory_control.sql`, `wh06.repository.ts`, `wh06.service.ts`) is the **single authoritative owner** of `inventory_balances` and append-only `inventory_ledger_entries`.
- **Verified Existing Behavior:** `chk_inv_ledger_type` (`0011:9-24`) currently permits: `putaway_receipt`, `state_transfer_out`, `state_transfer_in`, `adjustment_in`, `adjustment_out`, `cycle_count_variance_in`, `cycle_count_variance_out`, `reconciliation_adjustment`, `reversal`, `internal_transfer_out`, `internal_transfer_in`, `replenishment_out`, `replenishment_in`.
- **Proposed Design:** `WH-09` must **not** create a second inventory balance or stock ledger. Its migration (`0013`) must additively extend `chk_inv_ledger_type` (e.g., `'pick_out'`) and invoke `Wh06Repository` ledger/balance methods inside `withTransaction`.

---

## 5. WH-04 / WH-05 / WH-07 & Master Data Dependency Findings
- **Verified Existing Behavior:**
  - `WH-01` (`0001`): `locations` provides `is_picking_eligible`, `is_dispatch_eligible`, `parent_location_id` tree, `location_code`, `barcode_value`, and `qr_payload` for directed pick-path ordering and bin scan verification.
  - `WH-03` (`0006`): `products` provides `base_uom`, `track_batch`, `track_serial`, `track_expiry`, `picking_rule`; `product_uoms` provides multipliers; `product_barcodes` + `GET /api/v1/products/lookup/barcode` support SKU barcode verification.
  - `WH-05` (`0009`) & `WH-07` (`0011`): Establish proven `pending → assigned → in_progress → completed | exception_hold | cancelled` task patterns, hybrid assign/claim concurrency, and non-self exception resolution.
  - `WH-07` (`0011`): Replenishment tasks move stock into `is_picking_eligible` bins; `WH-09` short-picks can trigger replenishment or cycle counts via `WH-07`/`WH-06`.

---

## 6. Picking Strategy Comparison (`External Domain Research`)

| Strategy | Workflow & Best Fit | Travel vs. Sorting Trade-off | Complexity | Phase 1 Recommendation (`Proposed Design` / `Open Decision`) |
|---|---|---|---|---|
| **Discrete (Single-Order)** | 1 picker picks 1 order end-to-end. Best for B2B, bulky, or low-volume orders. | Highest travel; **zero** downstream sorting. | Low | **Recommended Core** (`OQ-WH09-01`) |
| **Batch Picking** | 1 picker picks same SKU across N orders in one trip; sorted at put-wall/pack. | Lowest travel for high-overlap SKUs; requires secondary sortation. | Medium–High | **Optional / Phase 2 or Wave-grouped** |
| **Cluster Picking** | Multi-tote cart; picker sorts into order totes while picking. | Low travel + in-line sorting; limited by cart slots. | Medium | **Optional / Open Decision** |
| **Zone Picking** | Pickers stay in assigned `WH-01` zones (pick-and-pass or zone-and-consolidate). | Short picker travel; requires consolidation staging. | High | **Defer** (depends on `WH-10` consolidation) |
| **Wave Planning** | Time-phased grouping/release of orders by cutoff, priority, carrier, or zone. | Coordinates floor labor & dock schedules. | Medium | **Open Decision (`OQ-WH09-02`)**: lightweight wave grouping vs. direct order pick tasks |

---

## 7. Wave Planning vs. Execution Batch & Pick Execution Lifecycle (`Proposed Design`)
- **External Domain Research:** A **Wave** is a planning/scheduling container (grouping eligible `released_to_picking` orders by priority/cutoff/warehouse), whereas a **Pick Task / Execution Batch** is the floor assignment unit executed by a `picking_operator`.
- **Proposed Pick Task Lifecycle (`Proposed Design`):**
  - Materialize `pick_tasks` (and `pick_task_lines` linked 1:1 or N:1 to `WH-08` `order_allocations`) for `released_to_picking` orders (directly or via wave release).
  - Statuses: `pending` → `assigned` → `in_progress` → `partially_picked` / `completed` | `exception_hold` | `short_closed` | `cancelled`.
  - Hybrid assign (`WH09_MANAGE_ROLES`) + self-claim (`WH09_EXECUTE_ROLES`: `picking_operator` + supervisors/controllers) using `FOR UPDATE` + optimistic `version` locking.
  - Pick confirmation validates `location_id`, `product_id`, `batch_number`/`serial_number`, `qty > 0 <= remaining`, and `idempotency_key`, executing the `M08-C03-R02` 5-way atomic commit.

---

## 8. Short-Pick & Operational Exception Analysis (`External Domain Research` + `Proposed Design`)
- **Short Pick / Missing Stock / Damaged Stock at Bin:**
  - Operator records actual picked qty (0 or partial) + exception reason (`stock_short`, `damaged_stock`, `expired_stock`, `wrong_sku`, `bin_blocked`).
  - Task/line enters `exception_hold` (or partial pick committed + remainder held).
  - Supervisor (`WH09_MANAGE_ROLES`, non-self `resolved_by <> reported_by`) resolves via:
    1. **Short-Close (`short_closed`):** Releases remaining `reserved_qty_base` via `M08-C03-R02` (`wh09-short-${allocId}`), logs `reservation_events`, and optionally triggers a `WH-06` blind cycle count or `WH-07` replenishment.
    2. **Re-resource / Re-pick:** If alternate available stock exists, escalate/re-allocate or move via `WH-07` before completing.
- **Duplicate Pick Confirmation / Concurrent Picking:** Prevented by `FOR UPDATE` row locking on `order_allocations` + `inventory_balances` and operation-scoped `idempotency_key` (`wh09-pick-${allocId}-${pickExecId}`).
- **Post-Release Wave/Order Cancellation:** Because `outbound_orders` is immutable after `released_to_picking`, cancellation post-release must flow through controlled `WH-09` `short_closed` handling (`M08-C03-R01` Rule 7).

---

## 9. Proposed Data Entities & API Boundaries (`Proposed Design` — Not Implemented)
- **Proposed Tables (`0013_wh09_picking_execution.sql` target):**
  - `pick_waves` (optional if wave planning is approved in Phase 1)
  - `pick_tasks` (`warehouse_id`, `wave_id?`, `order_id`, `status`, `priority`, `assigned_to`, `version`, `started_at`, `completed_at`)
  - `pick_task_lines` (references `order_allocations(id)`, `order_line_id`, `location_id`, `product_id`, `target_base_qty`, `picked_base_qty`, `status`)
  - `pick_executions` (immutable pick confirmation records with `idempotency_key`, `request_fingerprint`, `wh06_ledger_ref_id`, `res_event_id`)
  - `pick_exceptions` (non-self `resolved_by <> reported_by`, reason, resolution)
- **Proposed API Surface (`/api/v1/picking/*`):** List/create waves & pick tasks from `released_to_picking` orders, `assign`, `claim`, `start`, `confirm-pick` (5-way atomic commit), `report-exception`, `resolve-exception` (`short_close` / `re-open`), `cancel`.

---

## 10. RBAC, Frontend, Hardware & Verification Findings
- **RBAC (`Verified Existing Behavior` + `Open Decision`):**
  - `picking_operator` is currently blocked (`403`) from `WH-08` `/api/v1/orders` (`WH08_READ_ROLES` excludes operators). `WH-09` must expose `/api/v1/picking/*` to `WH09_EXECUTE_ROLES` (`picking_operator`, supervisors, managers, admin) without weakening `WH-08` isolation.
  - Cross-module `RBAC_MATRIX.md` ambiguities (`WH03/05/06/07_READ_ROLES`) remain open.
- **Frontend & Mobile (`Verified Existing Behavior` + `Proposed Design`):**
  - `WH-08` `OrdersWorkspacePage` raw UUID inputs remain a documented limitation (do not block `WH-09`).
  - `WH-09` floor UI for `picking_operator` should be **mobile-first** (scan location + SKU/serial → confirm qty) while supervisor wave/exception queues remain desktop-friendly.
- **Testing Strategy (`Verified Existing Behavior` + `Unverified / Blocked`):**
  - Live PostgreSQL 16+ concurrency, 5-way atomic commit, `short_closed` remainder release, idempotency replay/conflict, and RBAC tests (matching `wh08.postgres.test.ts`).
  - Browser E2E remains **Unverified / Blocked** (`DevToolsActivePort` missing).

---

## 11. Open Decisions Requiring Product-Owner Approval (`Open Decision`)
1. **`OQ-WH09-01` Picking Strategy Scope:** Discrete single-order picking only in Phase 1 vs. Discrete + Cluster/Batch picking.
2. **`OQ-WH09-02` Wave Planning Scope:** Include lightweight `pick_waves` grouping/release in Phase 1 vs. direct `released_to_picking` → `pick_tasks` generation (deferring waves to Phase 2).
3. **`OQ-WH09-03` Pick-Path Ordering:** Order by `locations.location_code` alphanumeric vs. explicit `pick_sequence` integer column on `locations`.
4. **`OQ-WH09-04` Short-Pick Resolution:** `short_close` + automatic `WH-06` cycle-count trigger vs. manual supervisor cycle-count/replenishment escalation.
5. **`OQ-WH09-05` Staging / Handoff Destination:** Require staging location (`is_dispatch_eligible` / `staging_bay`) on pick completion vs. logical `picked` state awaiting future `WH-10` Packing.
6. **`OQ-WH09-06` Role Boundaries (`WH09_READ_ROLES`, `WH09_MANAGE_ROLES`, `WH09_EXECUTE_ROLES`):** Confirm whether `receiving_operator` is excluded from `WH09_EXECUTE_ROLES` (unlike `WH-05`/`WH-07`) and confirm non-self exception resolution roles.

---

## 12. Recommended WH-09 Phase Breakdown (`Proposed Design` — Awaiting Authorization)
- **Phase A (`M09-A01`):** Domain Research & Existing-State Audit *(this report)*
- **Phase B (`M09-B01` / `M09-B02`):** Workflows, Business Rules & PO Decision Lock (`OQ-WH09-01`–`06`)
- **Phase C (`M09-C01`–`C03`):** Schema (`0013_wh09_picking_execution.sql` + additive `chk_inv_ledger_type`), Constraints, Indexes & Consolidation
- **Phase D (`M09-D01`–`D02`):** Migration `0013`, Zod Contracts, Core Backend API, 5-Way Atomic Commit & RBAC Tests
- **Phase E (`M09-E01`):** Mobile-First Picking Execution & Supervisor Wave/Exception Frontend Workspace
- **Phase F (`M09-F01`):** Live Integration & Workflow Acceptance
- **Phase G (`M09-G01`):** Module Acceptance & Closure Review

**Explicit Out-of-Scope for `WH-09`:** Packing/Cartonization (`WH-10`), Shipping/Carrier Dispatch (`WH-11`), Returns (`WH-12`), Billing (`WH-13`), and modifying `WH-01`–`WH-08` core behavior.

---

## 13. Evidence Appendix (Inspected Files & Executed Commands)
- **Files Inspected:** `docs/roadmap/phase-status-and-roadmap.md`, `docs/research/wh-08/m08-g01-module-acceptance-and-closure-review.md`, `docs/research/wh-08/wh-08-schema-and-migration-plan.md`, `backend/src/db/migrations/0010_wh06_inventory_control.sql`, `0011_wh07_replenishment_internal_movement.sql`, `0012_wh08_order_fulfillment.sql`, `packages/contracts/src/common/roles.ts`.
- **External Research Consulted:** RoriXTech, Picka, Buske, Davanti-WICS, Aniche-Solutions (picking strategies, wave planning, short-pick exception handling).
- **Commands & Tests:** Read-only `grep` on `chk_inv_ledger_type` (`0010`/`0011`) and `wh08.postgres.test.ts` (`6/6` pass), `wh08.rbac.postgres.test.ts` (`3/3` pass), `OrdersPage.test.tsx` (`4/4` pass), `RbacNavigation.test.tsx` (`5/5` pass), `@ops/contracts` (`15/15` pass) observed immediately prior in `M08-G01`.
