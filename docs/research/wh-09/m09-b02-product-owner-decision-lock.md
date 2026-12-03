# WH-09 · M09-B02 — Product-Owner Decision Lock (`OQ-WH09-01` to `OQ-WH09-06`)

**Module:** `WH-09` — Picking & Wave Execution  
**Phase / Task:** Phase B · `M09-B02` (Product-Owner Decision Lock)  
**Date:** 2026-11-26  
**Repository Checkpoint:** `WH-08` formally closed (`M08-G01`, `2026-11-26`); `WH-09` Phase A, `M09-B01`, and `M09-B02` Complete (`OQ-WH09-01`–`06` **PO_APPROVED** on `2026-11-26`); Phase C (`M09-C01`) **unblocked** awaiting explicit execution authorization.  
**Governance Notice:** Product Owner explicitly approved all six recommended Phase 1 decisions (`OQ-WH09-01`–`06`) on `2026-11-26`.  
**Approval Source:** Explicit Product-Owner instruction in the project conversation (`2026-11-26`).

---

## 1. Source Documents & Code Inspected
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
- [wh-09-phase-a-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-09/wh-09-phase-a-domain-research-and-existing-state-audit.md)
- [m09-b01-workflows-and-business-rules.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-09/m09-b01-workflows-and-business-rules.md)
- [m08-g01-module-acceptance-and-closure-review.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-08/m08-g01-module-acceptance-and-closure-review.md)
- [wh-08-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-08/wh-08-schema-and-migration-plan.md) (`M08-C03-R01`, `M08-C03-R02`)
- [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md), [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts)
- `0001_wh01_warehouse_location_setup.sql`, `0010_wh06_inventory_control.sql`, `0011_wh07_replenishment_internal_movement.sql`, `0012_wh08_order_fulfillment.sql`
- `wh06.repository.ts`, `wh07.service.ts` (lines 880–940), `wh08.service.ts`

---

## 2. Critical Inventory Semantics Review (Mandatory Deep Check)

Before locking `OQ-WH09-05` and any future `chk_inv_ledger_type` extension, the Product Owner must weigh two distinct inventory models:

1. **Direct Outbound Pick Deduction (`M08-C03-R02` Baseline — `wh-08-schema-and-migration-plan.md:328`):**
   - **Mechanism:** At pick confirmation, one `withTransaction` block atomically executes: (a) `inventory_balances` (`reserved_qty_base -= pick_qty_base`, `on_hand_qty_base -= pick_qty_base`), (b) `order_allocations` (`picked_base_qty += pick_qty_base`, `status` → `partially_picked` | `picked`), (c) `WH-06` `inventory_ledger_entries` (`-pick_qty_base`, proposed `pick_out`), (d) `WH-08` `reservation_events` (`release`, `-pick_qty_base`, `wh09-pick-${allocId}-${pickExecId}`), and (e) `audit_logs`.
   - **Implication:** Total warehouse `on_hand_qty_base` in `WH-06` decreases at **pick confirmation**, not at `WH-11` Dispatch. Stock between picking and shipping is tracked via `order_allocations.picked_base_qty` (and future `WH-10` pack containers), not in `inventory_balances`.
   - **Pre-condition:** Requires an additive `chk_inv_ledger_type` extension in future `0013` (as `0011` did for `WH-07`), because `0011:9-24` currently has no `pick_out` type.

2. **Intra-Warehouse Staging Transfer (`WH-07` Paired Movement Pattern — `wh07.service.ts:888-940`):**
   - **Mechanism:** A physical pick from storage bin → `staging_bay` (`is_dispatch_eligible = true`) is an internal movement (`-qty` at pick bin, `+qty` at staging bin via paired `WH-06` ledger entries with `transfer_group_id`), preserving total warehouse `on_hand_qty_base` until `WH-11` Dispatch.
   - **Implication / Gap:** If `WH-09` posts `+qty` to `staging_bay` as `available`, `WH-08` would not allocate it only if `staging_bay` has `is_picking_eligible = false` — **but** `WH-08` `reserved_qty_base` is bound to `order_allocations.balance_id` (the source bin). Decrementing `reserved_qty_base` on the source bin while keeping `on_hand` in `staging_bay` diverges from `M08-C03-R02` unless `WH-10`/`WH-11` later deducts `staging_bay` `on_hand` at dispatch.

- **Unverified Assumption Label:** Neither `WH-10` Packing nor `WH-11` Dispatch exists yet in the repository; therefore, whether `WH-11` expects `on_hand` to already be deducted at `WH-09` (Option A) or deducted at `WH-11` Dispatch from `staging_bay` (Option B) is an explicit architectural choice for `OQ-WH09-05`.

---

## 3. Product-Owner Decision Records (`OQ-WH09-01` to `OQ-WH09-06`)

### `OQ-WH09-01` — Picking Strategy (Phase 1)
- **Exact Question:** Discrete single-order picking only in Phase 1 vs. Discrete + Batch/Cluster picking.
- **Options:**
  - **Option A:** Discrete (single-order) picking only in Phase 1.
  - **Option B:** Discrete + Batch/Cluster picking in Phase 1.
- **Evidence:** `WH-08` releases single orders (`OQ-WH08-07`, `wh08.service.ts`), and `WH-10` Packing/Sortation does not exist.
- **Trade-offs:** Option A requires zero downstream sortation/put-wall or cart-slot UI, isolates short-picks to one order, and keeps `pick_tasks` 1:1 with `outbound_orders`. Option B reduces travel for multi-order overlaps but adds sortation/cart-slot complexity and multi-order short-pick splitting.
- **Recommended Phase 1 Decision:** **Option A (Discrete single-order picking only)** — lowest risk and zero `WH-10` dependency.
- **Blocks Phase C?** Yes. **Dependencies:** Feeds `OQ-WH09-02`.
- **PO Approval Status:** `PO_APPROVED` (`2026-11-26` — Option A: Discrete single-order picking only)

---

### `OQ-WH09-02` — Work Creation and Wave Planning
- **Exact Question:** Direct `released_to_picking` → `pick_tasks` creation (waves in Phase 2) vs. lightweight `pick_waves` grouping in Phase 1.
- **Options:**
  - **Option A:** Direct `released_to_picking` → `pick_tasks` (no `pick_waves` in Phase 1).
  - **Option B:** Lightweight `pick_waves` grouping (`draft` → `released` → `completed`) in Phase 1.
- **Evidence:** `WH-08` has no wave table (`0012`); `WH-05` (`0009`) and `WH-07` (`0011`) use direct task materialization from an upstream queue.
- **Trade-offs:** Option A avoids wave cancellation/replanning state machines when discrete single-order picking is used (`OQ-WH09-01`). Option B adds cutoff/priority grouping if supervisors must release multiple orders simultaneously.
- **Recommended Phase 1 Decision:** **Option A (Direct `released_to_picking` → `pick_tasks`)**, keeping `wave_id UUID NULL` optional if waves are added later.
- **Blocks Phase C?** Yes. **Dependencies:** Depends on `OQ-WH09-01`.
- **PO Approval Status:** `PO_APPROVED` (`2026-11-26` — Option A: Direct `released_to_picking` → `pick_tasks`, no Phase 1 wave subsystem)

---

### `OQ-WH09-03` — Pick Location Ordering
- **Exact Question:** Pick-path ordering by `locations.location_code` ascending vs. adding an explicit `pick_sequence` integer column to `locations`.
- **Options:**
  - **Option A:** Lexical `locations.location_code ASC` ordering.
  - **Option B:** Add `pick_sequence INTEGER` to `WH-01` `locations` (with `WH-01` UI/API updates).
- **Evidence:** `0001_wh01_warehouse_location_setup.sql:47-63` has `location_code` and `parent_location_id`, and **no** `pick_sequence` column.
- **Trade-offs:** Option A requires zero `WH-01` schema/UI changes, though lexical sorting is only optimal if `location_code` follows aisle-rack-bin naming (e.g., `A01-R01-B01`). Option B supports arbitrary snake-path routing but requires modifying closed/existing `WH-01` tables and UI.
- **Recommended Phase 1 Decision:** **Option A (`location_code ASC`)** for Phase 1.
- **Blocks Phase C?** Yes. **Dependencies:** None.
- **PO Approval Status:** `PO_APPROVED` (`2026-11-26` — Option A: `locations.location_code ASC` ordering)

---

### `OQ-WH09-04` — Short-Pick and Cycle-Count Escalation
- **Exact Question:** Manual/advisory supervisor escalation to `WH-06` cycle counting vs. automatic `WH-06` cycle-count session creation on `short_closed`.
- **Options:**
  - **Option A:** Manual/advisory escalation (operator logs `pick_exception`; non-self supervisor resolves via `short_close`, releasing remaining `reserved_qty_base`, and optionally initiates a `WH-06` blind cycle count).
  - **Option B:** Automatic creation of a `WH-06` `cycle_count_sessions` row inside the `short_close` transaction.
- **Evidence:** `WH-06` owns `cycle_count_sessions` (`0010`); `WH-05` (`0009`) and `WH-07` (`0011`) use non-self exception escalation without auto-creating `WH-06` cycle counts; `M08-C03-R02` (`wh-08-schema-and-migration-plan.md:321`) specifies `short_close` releases remaining `reserved_qty_base` without touching `on_hand_qty_base`.
- **Trade-offs:** Option A preserves strict `WH-06`/`WH-09` coupling boundaries and prevents duplicate cycle-count spam when multiple orders hit the same short bin. Option B automates count creation but couples `WH-09` writes to `WH-06` session rules.
- **Recommended Phase 1 Decision:** **Option A (Manual/advisory escalation to `WH-06`)**.
- **Blocks Phase C?** Yes. **Dependencies:** None.
- **PO Approval Status:** `PO_APPROVED` (`2026-11-26` — Option A: Manual/advisory escalation to `WH-06` cycle counting)

---

### `OQ-WH09-05` — Picked Stock and Staging Handoff
- **Exact Question:** Logical `picked` state with `M08-C03-R02` direct `pick_out` deduction vs. physical transfer to `staging_bay` (`is_dispatch_eligible = true`) preserving `on_hand` until `WH-11` Dispatch.
- **Options:**
  - **Option A:** `M08-C03-R02` 5-way atomic commit (`pick_out` deduction on `on_hand_qty_base` & `reserved_qty_base`) + logical `picked` state awaiting `WH-10`.
  - **Option B:** Paired `WH-06` internal transfer from pick bin → `staging_bay` (`is_dispatch_eligible = true`) keeping `on_hand_qty_base` in staging until `WH-11` Dispatch.
- **Evidence:** `0001:62,88` already defines `staging_bay` and `is_dispatch_eligible`; `M08-C03-R02` (`wh-08-schema-and-migration-plan.md:328`) explicitly designed the 5-way commit with `on_hand_qty_base -= pick_qty_base` and `WH-06 ledger (-pick_qty_base)`.
- **Trade-offs:** Option A honors the already-reviewed `M08-C03-R02` contract and works even if a warehouse has not configured a `staging_bay`. Option B models physical staging inventory on `inventory_balances`, but requires `staging_bay` setup and changes `M08-C03-R02` ledger semantics (`WH-11` would perform the final `on_hand` deduction).
- **Recommended Phase 1 Decision:** **Option A (`M08-C03-R02` 5-way commit + logical `picked` state)** (or optional `staging_location_id` metadata on `pick_tasks` without altering `M08-C03-R02` ledger semantics).
- **Blocks Phase C?** Yes. **Dependencies:** Directly governs `0013` `chk_inv_ledger_type` values.
- **PO Approval Status:** `PO_APPROVED` (`2026-11-26` — Option A: `M08-C03-R02` 5-way commit `pick_out` deduction + logical `picked` state)

---

### `OQ-WH09-06` — WH-09 Role Separation
- **Exact Question:** Approve proposed `WH09_READ_ROLES`, `WH09_MANAGE_ROLES`, and `WH09_EXECUTE_ROLES` boundaries.
- **Proposed Role Sets:**
  - `WH09_READ_ROLES`: `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `picking_operator`, `viewer` *(excludes `finance_manager` and `receiving_operator`)*.
  - `WH09_MANAGE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller` (materialize/assign/cancel tasks, non-self exception resolution).
  - `WH09_EXECUTE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `picking_operator` (claim, start, confirm-pick, report-exception).
- **Evidence:** `roles.ts` & `RBAC_MATRIX.md` (note `picking_operator` is currently excluded from `WH08_READ_ROLES`, so `WH-09` is their primary outbound execution workspace; cross-module `WH03/05/06/07_READ_ROLES` ambiguities remain open in `RBAC_MATRIX.md:34`).
- **Recommended Phase 1 Decision:** **Approve proposed `WH09_READ_ROLES`, `WH09_MANAGE_ROLES`, `WH09_EXECUTE_ROLES`** (preserving `receiving_operator` and `finance_manager` exclusion from `WH-09`).
- **Blocks Phase C?** Yes. **Dependencies:** None.
- **PO Approval Status:** `PO_APPROVED` (`2026-11-26` — Proposed `WH09_READ_ROLES` / `WH09_MANAGE_ROLES` / `WH09_EXECUTE_ROLES`)

---

## 4. Consolidated Summary & Phase C Entry Blockers

| OQ ID | Topic | Recommended Phase 1 Default | Current Status | Blocks Phase C? |
|---|---|---|---|---|
| `OQ-WH09-01` | Picking Strategy | Option A: Discrete single-order only | `PO_APPROVED` (`2026-11-26`) | Unblocked |
| `OQ-WH09-02` | Wave Planning | Option A: Direct `released_to_picking` → `pick_tasks` | `PO_APPROVED` (`2026-11-26`) | Unblocked |
| `OQ-WH09-03` | Pick-Path Ordering | Option A: `locations.location_code ASC` | `PO_APPROVED` (`2026-11-26`) | Unblocked |
| `OQ-WH09-04` | Short-Pick Escalation | Option A: Manual/advisory escalation to `WH-06` | `PO_APPROVED` (`2026-11-26`) | Unblocked |
| `OQ-WH09-05` | Staging & Deduction | Option A: `M08-C03-R02` 5-way commit (`pick_out`) | `PO_APPROVED` (`2026-11-26`) | Unblocked |
| `OQ-WH09-06` | Role Separation | Proposed `WH09_READ` / `MANAGE` / `EXECUTE` | `PO_APPROVED` (`2026-11-26`) | Unblocked |

**Phase C Entry Status:** `OQ-WH09-01` through `OQ-WH09-06` are **`PO_APPROVED`** (`2026-11-26`). Phase C (`M09-C01` Schema & Migration Design) is **UNBLOCKED** and awaiting explicit authorization to start.
