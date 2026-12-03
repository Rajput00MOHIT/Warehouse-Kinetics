# WH-07 · Replenishment & Internal Movement
## M07-A01 — Domain Research & Existing-State Audit

**Status:** M07-A01 Complete (Domain Research & Existing-State Audit)  
**Next Checkpoint:** M07-B01 — Replenishment & Internal Movement Workflows & Business Rules *(awaiting review and authorization)*  
**Scope:** Research and documentation only. No application code, database migrations, contracts, backend services, frontend screens, or tests are authorized in this checkpoint.

---

## 1. Executive Summary

An audit of the repository (`0001`–`0010` migrations, `@ops/contracts`, `@ops/api`, `@ops/web`, `@ops/ui`, and `docs/`) confirms that **no internal bin-to-bin movement or replenishment tables, contracts, APIs, or UI workspaces exist yet**. Closed modules **WH-01 through WH-06** provide strong foundational primitives that WH-07 must build upon without breaking closed boundaries:

- **WH-01 (`locations`):** Already defines `is_leaf_storable`, `is_putaway_eligible`, `is_picking_eligible`, `is_replenishment_eligible`, `location_type`, `status`, `capacity_enforcement`, and `zones.environment_type` / `hazard_class` / client allocation overrides.
- **WH-02 (`client_warehouse_allocations`):** Enforces `(client_id, warehouse_id)` ownership (`dedicated_only` vs. `shared_allowed`).
- **WH-03 (`products`, `product_uoms`):** Owns `base_uom` (`unit | kg | litre`), UOM multipliers, `picking_rule` (`FIFO | FEFO | LIFO`), and `track_batch` / `track_serial` / `track_expiry`.
- **WH-05 (`putaway_tasks`, `putaway_placements`):** Establishes the operational task-queue pattern (hybrid assign/claim/start/complete/cancel, multi-bin placement, capacity advisory/strict enforcement, exception hold, and non-self resolution).
- **WH-06 (`inventory_balances`, `inventory_ledger_entries`):** Serves as the single authoritative system of record for stock balances and append-only ledger movements. Currently, `chk_inv_ledger_type` only permits `putaway_receipt`, `state_transfer_out`, `state_transfer_in`, `adjustment_in`, `adjustment_out`, `cycle_count_variance_in`, `cycle_count_variance_out`, `reconciliation_adjustment`, and `reversal` — **it does not yet include internal bin-to-bin transfer movement types**. Additionally, `inventory_balances.reserved_qty_base` is fixed at `0` until **WH-08 (Order & Fulfillment)** introduces reservations.

WH-07 will govern **physical intra-warehouse stock movement** (bin-to-bin transfers and forward-pick replenishment) while posting all resulting stock balance changes through WH-06 ledger/balance invariants.

---

## 2. Existing-State Repository Audit

*(All statements below are **Confirmed Repository Facts** verified directly from current files.)*

### 2.1 Database & Schema (`backend/src/db/migrations/`)
- **Migrations `0001`–`0010`** exist; **no WH-07 migration exists**.
- **WH-01 (`0001_wh01_warehouse_location_setup.sql`):**
  - `warehouses` (`status IN ('draft', 'active', 'maintenance', 'inactive')`).
  - `zones` (`environment_type`, `hazard_class`, `client_allocation_mode`, `default_client_id`, `status IN ('active', 'blocked', 'inactive')`).
  - `locations`: includes `location_type` (`'storage'`, etc.), `level_type`, `is_leaf_storable`, `is_putaway_eligible`, `is_picking_eligible`, `is_replenishment_eligible`, `is_receiving_eligible`, `is_dispatch_eligible`, `capacity_enforcement` (`'none' | 'advisory' | 'strict'`), `max_weight`, `max_volume`, `max_units`, `client_allocation_override`, `override_client_id`, `status IN ('active', 'blocked', 'inactive')`.
  - `audit_logs`: immutable audit log (`trg` in `0002_wh01_audit_immutability_trigger.sql`) recording `entity_type`, `entity_id`, `warehouse_id`, `action`, `actor_id`, `actor_role`, `source_system`, `request_id`, `previous_value`, `new_value`, `reason`.
- **WH-02 (`0003_wh02_client_contract_setup.sql`):**
  - `client_warehouse_allocations(client_id, warehouse_id)` with `ownership_rule IN ('dedicated_only', 'shared_allowed')`.
- **WH-03 (`0006_wh03_product_master.sql`):**
  - `products` (`base_uom IN ('unit', 'kg', 'litre')`, `environment_type`, `hazard_class`, `picking_rule IN ('FIFO', 'FEFO', 'LIFO')`, `track_batch`, `track_serial`, `track_expiry`).
  - `product_uoms` (`uom_code IN ('unit', 'kg', 'litre', 'inner_pack', 'carton', 'pallet')`, `base_quantity_multiplier`).
- **WH-05 (`0009_wh05_putaway_storage.sql`):**
  - `putaway_tasks`, `putaway_placements`, `putaway_placement_tracking`, `putaway_exceptions` — models dock/staging-to-bin placement (`wh06_posting_status` `'pending' → 'posted'`), **not** general bin-to-bin moves or replenishment.
- **WH-06 (`0010_wh06_inventory_control.sql`):**
  - `inventory_balances`: keyed by `uq_inv_balance_identity` on `(warehouse_id, client_id, product_id, location_id, stock_state, COALESCE(batch_number, ''), COALESCE(serial_number, ''), COALESCE(expiry_date, DATE '9999-12-31'))`.
  - `uq_inv_balance_active_serial`: partial unique index on `(client_id, product_id, serial_number) WHERE serial_number IS NOT NULL AND on_hand_qty_base > 0`.
  - `chk_inv_bal_non_neg`: `on_hand_qty_base >= 0 AND reserved_qty_base >= 0 AND reserved_qty_base <= on_hand_qty_base`.
  - `chk_inv_bal_serial_qty`: `serial_number IS NULL OR on_hand_qty_base IN (0, 1)`.
  - `inventory_ledger_entries`: strictly append-only (`trg_inv_ledger_immutable` blocks `UPDATE`/`DELETE`), includes `transfer_group_id UUID`, `reverses_entry_id`, `idempotency_key`, and `chk_inv_ledger_type`.

### 2.2 Contracts, Backend, Frontend & Tests
- **Contracts (`packages/contracts/src/`):**
  - `common/roles.ts`: defines `RoleSchema` (`warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, `viewer`) and module role arrays (`WH01_*` through `WH06_*`). No `WH07_*` roles or `wh07/` directory exist.
  - `wh06/inventory.contract.ts`: defines `StockStateSchema` (`available`, `quarantined`, `blocked`, `damaged`), `InventoryMovementTypeSchema` (9 types, none for bin-to-bin transfer or replenishment), and `InventoryBalanceSchema` / `InventoryLedgerEntrySchema`.
- **Backend (`backend/src/modules/`):**
  - `wh01`–`wh06` exist; no `wh07` module exists.
  - `wh05.service.ts` (`validateDestinationLocation` / `assertLocationEligible` pattern): enforces `is_leaf_storable`, `is_putaway_eligible`, `NON_STORAGE_TYPES`, dedicated client allocation, hard-block `environment_type` and `hazard_class` match, and `capacity_enforcement` (`strict` vs `advisory`).
  - `wh06.service.ts` (`transitionStockState`) & `wh06.operations.repository.ts` (`insertStateTransferLedgerPair`): demonstrates paired `out` + `in` ledger entries linked by `transfer_group_id`, decrementing the source balance to `0` **before** incrementing the destination balance to `1` to satisfy `uq_inv_balance_active_serial`, with `idempotencyKey` replay protection.
- **Frontend (`frontend/src/`):**
  - `App.tsx`: routes exist for `/warehouses`, `/clients`, `/products`, `/inbound`, `/putaway`, `/inventory`, and `/dev/*`. No `/replenishment` or `/movements` routes exist.
  - `@ops/ui`: reusable `AppShell`, `DataTable`, `FilterBar`, `StatusBadge`, `FormField`, `ConfirmDialog`, `Drawer`, `ToastProvider`, `LoadingState`, `ErrorState`.

---

## 3. Domain Research Findings

*(Statements below distinguish **Established Warehouse Practices** from **Assumptions Requiring PO Approval**.)*

### 3.1 Core Concepts: Internal Movement vs. Replenishment
1. **Internal Warehouse Movement (Bin-to-Bin Transfer):**
   - Moves existing posted inventory from one storable location (`from_location_id`) to another (`to_location_id`) within the **same warehouse** and **same client** without changing ownership or total warehouse on-hand quantity.
   - Common operational uses: bin consolidation, moving stock from reserve/bulk storage to staging/packing/quarantine, clearing damaged/blocked bins, or correcting mis-slotted inventory.
2. **Replenishment:**
   - A specialized, rule- or demand-driven internal movement that moves stock from **reserve/bulk storage locations** to **forward-pick (primary pick) locations** so picking operations (`WH-09`) do not run out of stock in pick faces.
   - **Location Roles:** WH-01 already provides `is_picking_eligible` and `is_replenishment_eligible` on `locations`, enabling a distinction between reserve bins (`is_picking_eligible = false` or secondary, `is_replenishment_eligible = true`) and forward-pick bins (`is_picking_eligible = true`), though explicit **location-to-SKU min/max slotting rules** do not yet exist in the schema.

### 3.2 Replenishment Triggers (Established Practice)
- **Min/Max (Threshold-Based) Replenishment:** Each `(warehouse, client, product, pick_location)` has a configured `min_qty_base` (reorder/trigger point) and `max_qty_base` (target fill level). When pick-face available stock falls to or below `min_qty_base`, a replenishment task is generated for `max_qty_base - current_qty` (rounded to carton/pallet UOM if configured).
- **Demand-Driven / Wave Replenishment:** Triggered by outbound order/wave demand (`WH-08` / `WH-09`) when pick-face stock is insufficient for released picks. *(Depends on WH-08/WH-09, which are not yet built.)*
- **Manual / Ad-Hoc Replenishment:** Triggered by a supervisor or inventory controller observing low pick-face stock or preparing for anticipated demand.

### 3.3 Movement & Replenishment Constraints
- **Same-Warehouse & Same-Client Invariant:** Internal movements never cross `warehouse_id` (inter-warehouse transfers are outbound/inbound orders) and never cross `client_id`.
- **Stock State Rules:** Normal replenishment into forward-pick locations must only move `available` stock (never `quarantined`, `blocked`, or `damaged` stock). Ad-hoc internal transfers may move `quarantined`/`blocked`/`damaged` stock (e.g., to a quarantine or scrap-hold bin) if destination location type permits it.
- **Lot / Batch / Expiry / Serial Integrity:**
  - Source selection for replenishment should respect `products.picking_rule` (`FEFO` / `FIFO` / `LIFO`) so oldest or soonest-expiring compliant stock moves to pick faces first.
  - Serialized items (`track_serial = true`, `qty_base = 1`) must be moved individually by serial number and preserve `uq_inv_balance_active_serial`.
- **Destination Validation:** Destination locations must be `active`, `is_leaf_storable = true`, compatible with `environment_type` and `hazard_class`, respect `dedicated_only` client rules, and enforce `capacity_enforcement` (`strict` vs `advisory`).
- **Concurrency & Duplicate Prevention:**
  - Two operators/tasks must not over-commit the same source bin or over-fill the same destination bin.
  - Task-level idempotency (`idempotency_key`), optimistic concurrency (`version`), and deterministic `FOR UPDATE` locking on `(source_balance, destination_balance)` prevent negative stock and deadlocks.

### 3.4 WH-08 Reservation Boundary
- `inventory_balances.reserved_qty_base` is currently `0` across all rows (`WH-08` owns outbound reservations).
- Any internal movement out of a source bin **must only move unreserved available stock** (`available_qty_base = on_hand_qty_base - reserved_qty_base` when `stock_state = 'available'`), preserving `reserved_qty_base <= on_hand_qty_base`.

---

## 4. Candidate Workflows (Pre-Decision Discovery)

*(Candidate workflows below are documented for PO review; **product scope is not finalized in M07-A01**.)*

### Candidate Workflow A — Direct / Ad-Hoc Bin-to-Bin Transfer
- **Trigger:** Operator, supervisor, or inventory controller initiates an immediate bin-to-bin move (e.g., bin consolidation, moving damaged stock to quarantine, or clearing a blocked bin).
- **Preconditions:** Source and destination locations are `active` in the same warehouse; source balance has sufficient unreserved quantity; destination passes client/environment/hazard/capacity checks.
- **Actors & Permissions:** Initiated/executed by authorized warehouse operators/supervisors/inventory controllers (exact role split to be locked in `M07-B01`/`B02`).
- **Main Steps:** Select source balance (SKU, location, stock state, batch/serial/expiry) → select destination location & quantity (in `base_uom` or WH-03 UOM) → confirm transfer → atomic WH-06 ledger debit (`out`) + credit (`in`) with shared `transfer_group_id`.
- **State Transitions:** Single-step atomic execution (or optional `draft → completed` record).
- **Inventory Impact:** Source `on_hand_qty_base` decreases; destination `on_hand_qty_base` increases by equal amount; total warehouse `on_hand_qty_base` is unchanged.
- **Exceptions & Recovery:** Insufficient unreserved stock (`409 CONFLICT`), environment/hazard/capacity mismatch (`409`), idempotent replay returns original `transferGroupId`.
- **Audit Requirements:** Paired `inventory_ledger_entries` + `audit_logs` entry with reason code/notes and `request_id`.
- **Completion Criteria:** Source decremented, destination incremented, ledger pair + audit log committed atomically.

### Candidate Workflow B — Task-Based Internal Movement (`pending → assigned → in_progress → completed | cancelled`)
- **Trigger:** Supervisor/inventory controller creates a planned movement task (e.g., bulk relocation, slotting reorganization, or multi-bin consolidation) for floor execution.
- **Preconditions:** Same location, client, environment, hazard, and unreserved stock preconditions as Workflow A.
- **Actors & Permissions:** Supervisor/controller creates/assigns/cancels; operator claims/starts/executes.
- **Main Steps:** Create movement task (`pending`) → assign/claim (`assigned`) → start (`in_progress`) → scan/confirm source & destination + quantity (full or partial) → post WH-06 transfer → mark `completed` (or `cancelled` with reason).
- **State Transitions:** `pending → assigned → in_progress → completed` (or `pending/assigned/in_progress → cancelled`; optional `exception_hold` if short/blocked).
- **Inventory Impact:** Balance changes occur **only** on physical execution confirmation (not at task creation), unless soft-reserved in a future phase.
- **Exceptions & Recovery:** Source bin blocked/short during execution → exception hold or partial completion + variance escalation to WH-06.
- **Audit Requirements:** Task lifecycle events + paired WH-06 ledger entries + `audit_logs`.
- **Completion Criteria:** `moved_qty_base == target_qty_base` (or remaining quantity cancelled/resolved) and all WH-06 postings committed.

### Candidate Workflow C — Min/Max Forward-Pick Replenishment
- **Trigger:** Scheduled/on-demand replenishment scan detects a pick-face location (`is_picking_eligible = true`) where `available_qty_base <= min_qty_base`, or supervisor triggers manual replenishment for a SKU/pick bin.
- **Preconditions:** Active SKU-location min/max rule exists; eligible reserve location (`is_replenishment_eligible = true`) holds unreserved `available` stock matching `picking_rule` (`FEFO`/`FIFO`/`LIFO`).
- **Actors & Permissions:** System/supervisor generates replenishment tasks; floor operator executes physical move.
- **Main Steps:** Evaluate pick-face deficit (`max_qty_base - current_qty_base`) → select reserve source bin(s) by `picking_rule` → create replenishment task(s) (`priority: normal | urgent`) → operator executes move → atomic WH-06 transfer posting.
- **State Transitions:** `pending → assigned → in_progress → completed | cancelled | exception_hold`.
- **Inventory Impact:** Reserve `available` stock decreases; forward-pick `available` stock increases.
- **Exceptions & Recovery:** Insufficient reserve stock (create partial task or flag `short_reserve`); destination pick bin blocked/full; duplicate open replenishment task prevented per `(warehouse, product, to_location)` or bounded by open task qty.
- **Audit Requirements:** Replenishment rule evaluation metadata, task lifecycle, paired WH-06 ledger entries, and `audit_logs`.
- **Completion Criteria:** Replenishment task reaches terminal state (`completed` or `cancelled`) and WH-06 ledger/balance entries are posted.

---

## 5. WH-06 Integration & Boundary Analysis

WH-07 must interact with closed module **WH-06 (`0010_wh06_inventory_control.sql`)** while preserving every WH-06 invariant:

1. **Append-Only Inventory Ledger & `movement_type` Dependency:**
   - `inventory_ledger_entries` is strictly `INSERT`-only (`trg_inv_ledger_immutable`).
   - **Critical Finding:** `0010_wh06_inventory_control.sql` constraint `chk_inv_ledger_type` and `InventoryMovementTypeSchema` in `inventory.contract.ts` currently allow only 9 movement types (`putaway_receipt`, `state_transfer_out`, `state_transfer_in`, `adjustment_in`, `adjustment_out`, `cycle_count_variance_in`, `cycle_count_variance_out`, `reconciliation_adjustment`, `reversal`).
   - **Dependency:** Posting bin-to-bin transfers or replenishment into `inventory_ledger_entries` requires an **additive migration + contract update** (e.g., adding `'internal_transfer_out'` / `'internal_transfer_in'` or `'replenishment_out'` / `'replenishment_in'`) **or** a dedicated WH-06 movement-posting service method. This must be explicitly approved in Phase B/C without altering historical `0010` semantics.
2. **Transactional Balance Projection & Deterministic Locking:**
   - Every movement must run in `withTransaction(...)`, locking source and destination `inventory_balances` rows with `FOR UPDATE` in **deterministic order** (e.g., ordered by `(warehouse_id, client_id, product_id, location_id, stock_state)` or `balance.id`) to prevent deadlocks.
3. **Serial Active Uniqueness (`uq_inv_balance_active_serial`):**
   - Just like `wh06.service.ts` `transitionStockState`, any serialized bin-to-bin transfer **must decrement** the source `inventory_balances` row to `0` **before** incrementing the destination row to `1`.
4. **Strict Non-Negative & Reservation Seam (`reserved_qty_base`):**
   - Transfers must verify `on_hand_qty_base - reserved_qty_base >= move_qty_base` (`availableQtyBase >= move_qty_base`) so `chk_inv_bal_non_neg` (`reserved_qty_base <= on_hand_qty_base`) is never violated.
   - `reserved_qty_base` remains owned by **WH-08**; WH-07 must never modify `reserved_qty_base`.
5. **Server-Authoritative RBAC, Warehouse Scope & Idempotency:**
   - Enforce `requireRole(...)`, `assertWarehouseScope(...)`, `idempotency_key`, and immutable `audit_logs`.

---

## 6. Data and Architectural Dependencies

| Dependency | Module / File | Role in WH-07 |
|---|---|---|
| Warehouse, Zone, Location, Capacity, `is_picking_eligible`, `is_replenishment_eligible`, `audit_logs` | WH-01 (`0001_wh01_warehouse_location_setup.sql`, `wh01.repository.ts`) | Source/destination eligibility, environment/hazard compatibility, capacity checks |
| Client Warehouse Allocations (`dedicated_only` / `shared_allowed`) | WH-02 (`0003_wh02_client_contract_setup.sql`) | Prevents moving client A stock into client B dedicated locations |
| Products, `base_uom`, `product_uoms`, `picking_rule`, tracking flags | WH-03 (`0006_wh03_product_master.sql`) | UOM conversion, `FIFO`/`FEFO`/`LIFO` source selection, batch/serial/expiry rules |
| Task Queue & Placement Validation Pattern | WH-05 (`0009_wh05_putaway_storage.sql`, `wh05.service.ts`) | Reference pattern for task states, assign/claim, destination validation |
| Balances, Append-Only Ledger, Serial Safety, `reserved_qty_base = 0` seam | WH-06 (`0010_wh06_inventory_control.sql`, `wh06.service.ts`, `inventory.contract.ts`) | Authoritative balance/ledger mutation & `availableQtyBase` checks |
| Outbound Reservations & Wave Demand | WH-08 / WH-09 *(Unstarted)* | Future demand-driven replenishment & pick-face reservation protection |
| UI Primitives & API Client | `@ops/ui`, `frontend/src/services/apiClient.ts` | Operational workspace, `ConfirmDialog`, `DataTable`, `StatusBadge`, CSRF fetch |

---

## 7. Risks and Edge Cases

### Confirmed Repository Facts
- `chk_inv_ledger_type` in `0010_wh06_inventory_control.sql` does not yet include bin-to-bin or replenishment movement types.
- `locations` has `is_picking_eligible` and `is_replenishment_eligible`, but there is no table for SKU-to-location `min_qty`/`max_qty` replenishment rules.
- `inventory_balances.reserved_qty_base` is `0` today; WH-08 is unstarted.

### Inferences
- Executing concurrent replenishment tasks or ad-hoc moves on the same source/destination bin without deterministic lock ordering and open-task deduplication will cause deadlocks, negative-stock `409` failures, or over-replenishment beyond bin capacity.
- Allowing movement of non-`available` stock (`quarantined`, `blocked`, `damaged`) into `is_picking_eligible` forward-pick bins would contaminate pickable inventory.

### Edge Cases Requiring Design Controls
1. **Duplicate Open Replenishment Tasks:** Re-running min/max evaluation while a replenishment task is already `pending`/`in_progress` could double-replenish a pick face unless open task quantities are subtracted from deficit.
2. **Source Stock Depleted Before Execution:** Between task creation and operator execution, an adjustment or another move reduces source `availableQtyBase` below `target_qty_base` (requires partial move + shortfall/re-sourcing or cancellation).
3. **Capacity Exceeded at Destination:** Moving stock into a `strict` capacity bin must block; `advisory` capacity must require explicit confirmation.
4. **Serial / Batch / Expiry Splitting:** Moving part of a batch/expiry balance or individual serial numbers must preserve exact tracking attributes on both ledger entries and balance rows.
5. **Reversal of Incorrect Movement:** Since ledger entries are immutable, reversing a completed movement requires a compensating transfer or reversal workflow rather than deleting/editing ledger rows.

---

## 8. Open Product Owner Questions

Before finalizing WH-07 workflows (`M07-B01`/`M07-B02`), the Product Owner must decide:

1. **OQ-WH07-01 — Phase 1 Scope (Ad-Hoc vs. Task-Based vs. Min/Max Replenishment):** Should WH-07 Phase 1 include (a) both ad-hoc bin-to-bin transfers and task-based min/max replenishment, (b) ad-hoc + manual task-based transfers first (deferring automated min/max rules), or (c) full min/max rules + manual transfers + wave-demand hooks?
2. **OQ-WH07-02 — Replenishment Trigger Mechanism:** Should min/max replenishment be triggered on-demand via an API/UI "Generate Replenishment Tasks" action, automatically on inventory balance changes, or via a scheduled background job?
3. **OQ-WH07-03 — Source Selection Policy:** When generating replenishment tasks, should the system auto-suggest/lock source reserve bins using `products.picking_rule` (`FEFO`/`FIFO`/`LIFO`), or allow operators to pick any eligible reserve bin?
4. **OQ-WH07-04 — Stock States Permitted in Internal Movements:** Should replenishment be strictly restricted to `available → available`, while ad-hoc internal transfers allow moving `quarantined`/`blocked`/`damaged` stock (e.g., to/from `quarantine` locations) without changing `stock_state`?
5. **OQ-WH07-05 — Movement Execution & Scanning Rules:** Are source and destination location confirmations mandatory on execution, and are partial executions allowed on movement/replenishment tasks?
6. **OQ-WH07-06 — Role & Approval Model:** Which roles in `RoleSchema` may (a) execute ad-hoc transfers, (b) create/assign/cancel movement & replenishment tasks, and (c) configure min/max replenishment rules? Does an ad-hoc transfer or movement cancellation require supervisor approval?
7. **OQ-WH07-07 — WH-06 Ledger Movement Type Extension:** Confirm authorizing an additive migration in WH-07 to extend `inventory_ledger_entries.movement_type` (e.g., `internal_transfer_out` / `internal_transfer_in` and/or `replenishment_out` / `replenishment_in`) while keeping all existing `0010` triggers and constraints intact.
8. **OQ-WH07-08 — Destination Pick-Face Eligibility & Dedicated Slotting:** Should forward-pick replenishment require `is_picking_eligible = true` on the destination bin and `is_replenishment_eligible = true` on the source bin (or vice versa)? Note: WH-01 `is_replenishment_eligible` flag semantics should be locked explicitly.

---

## 9. Recommended Next Research / Design Checkpoint

- **Recommended Next Checkpoint:** **`M07-B01` — Replenishment & Internal Movement Workflows & Business Rules** *(awaiting explicit review and authorization; not started)*.
- **Purpose of `M07-B01`:** Convert the candidate workflows and `OQ-WH07-01`–`08` into concrete workflow specifications, state machines, role matrices, and recommended PO defaults prior to decision lock (`M07-B02`) and schema design (`M07-C01`).

---

## 10. Source References and Evidence

- Governance & Conventions:
  - `docs/governance/ANTIGRAVITY_MASTER_EXECUTION.md`
  - `docs/governance/DOCUMENTATION_INDEX.md`
  - `docs/architecture/api-conventions.md`
  - `docs/design/ux-master-instructions.md`
  - `docs/roadmap/phase-status-and-roadmap.md`
- Database Migrations:
  - `backend/src/db/migrations/0001_wh01_warehouse_location_setup.sql`
  - `backend/src/db/migrations/0002_wh01_audit_immutability_trigger.sql`
  - `backend/src/db/migrations/0003_wh02_client_contract_setup.sql`
  - `backend/src/db/migrations/0006_wh03_product_master.sql`
  - `backend/src/db/migrations/0009_wh05_putaway_storage.sql`
  - `backend/src/db/migrations/0010_wh06_inventory_control.sql`
- Contracts, Backend & Frontend:
  - `packages/contracts/src/common/roles.ts`
  - `packages/contracts/src/wh06/inventory.contract.ts`
  - `backend/src/modules/wh05/wh05.service.ts`
  - `backend/src/modules/wh06/wh06.routes.ts`
  - `backend/src/modules/wh06/wh06.service.ts`
  - `backend/src/modules/wh06/wh06.operations.repository.ts`
  - `frontend/src/app/App.tsx`
- Historical Discovery Context (legacy numbering noted):
  - `docs/research/warehouse-operations-deep-dive-workbook.md` (Sections 6.4 & 6.5)
  - `docs/research/wh-06/wh-06-domain-research.md`


---

# Part II — M07-B01: Workflows & Business Rules

**Checkpoint:** `M07-B01` (Workflows & Business Rules — Proposed / Pending PO Decision Lock)  
**Next Checkpoint:** `M07-B02` — Product Owner Decision Lock & Workflow Approval *(awaiting review and authorization)*  
**Evidence Rule:** Every rule below is explicitly tagged as **(1) Confirmed Repository / Prior Decision**, **(2) Proposed WH-07 Business Rule**, or **(3) Unresolved PO Decision**. No candidate workflow or proposal is treated as approved.

---

## 11. Workflow Comparison (Candidates A, B, and C)

| Dimension | A. Direct / Ad-Hoc Bin-to-Bin Transfer | B. Task-Based Internal Movement | C. Min/Max Forward-Pick Replenishment |
|---|---|---|---|
| **Operational Problem Solved** | Immediate floor relocation (consolidation, clearing damaged/blocked bins, mis-slotted fixes) | Planned, assignable, trackable bulk relocations or multi-bin moves | Preventing forward-pick bin stockouts during outbound picking |
| **Trigger** | Manual operator/supervisor initiation | Manual task creation by supervisor/controller | Threshold breach (`available <= min_qty_base`) via on-demand scan, event, or schedule (`OQ-WH07-02`) |
| **Lifecycle** | Single-step atomic execution (or optional draft → completed) | `pending → assigned → in_progress → completed \| cancelled \| exception_hold` | `pending → assigned → in_progress → completed \| cancelled \| exception_hold` |
| **Source Selection** | User selects exact source balance | Creator specifies source or leaves flexible (`OQ-WH07-03`) | System selects/suggests reserve bin by `products.picking_rule` (`FEFO`/`FIFO`/`LIFO`) |
| **Stock States Permitted** | `available`, `quarantined`, `blocked`, `damaged` (preserving state; `OQ-WH07-04`) | `available`, `quarantined`, `blocked`, `damaged` (preserving state; `OQ-WH07-04`) | Strictly `available` only (`OQ-WH07-04`) |
| **Partial Execution** | Not needed (user enters exact qty to move) | Optional partial move + remainder handling (`OQ-WH07-05`) | Supported when reserve bin is short or pick bin hits capacity (`OQ-WH07-05`) |
| **Key Trade-off** | Fast, zero task overhead; less dispatch control | Full queue/accountability; extra step for 1-off moves | Eliminates pick-face stockouts; requires SKU-location min/max slotting config |

---

## 12. Detailed Candidate Workflows

### Workflow A — Direct / Ad-Hoc Bin-to-Bin Transfer *(Proposed)*
- **Business Purpose & Operational Problem:** Enables authorized warehouse staff to move existing posted stock immediately between two storable bins in the same warehouse without creating and claiming a multi-step task.
- **Trigger & Initiation Method:** Manual UI/API submission by an authorized user.
- **Preconditions & Eligibility Rules:** Warehouse is `active`; client allocation is `active`; source balance exists with `availableQtyBase >= moveQtyBase`; source and destination locations are `active`, `is_leaf_storable = true`, and distinct (`fromLocationId <> toLocationId`).
- **Authorized Initiating & Executing Roles:** `WH07_TRANSFER_ROLES` (proposed: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, and optionally `picking_operator` / `receiving_operator` per `OQ-WH07-06`).
- **Source & Destination Location Requirements:** Same `warehouse_id`; destination passes client dedication (`dedicated_only`), `environment_type`, `hazard_class`, and `capacity_enforcement` checks; `quarantined` stock should target `quarantine` or permitted storage bins (`OQ-WH07-04`).
- **Product, UOM, Lot, Serial, Expiry & Stock-State Considerations:** Supports `base_uom` or WH-03 `product_uoms` conversion (`base_quantity_multiplier`); preserves exact `batch_number`, `serial_number`, `expiry_date`, and `stock_state` (stock-state changes remain in WH-06 `transitionStockState`). Serialized items require `qtyBase = 1` per serial.
- **Reservation & Available-Quantity Boundary:** Only unreserved stock (`on_hand_qty_base - reserved_qty_base`) may move; `reserved_qty_base` is never modified by WH-07.
- **Task Lifecycle & Permitted Transitions:** Single atomic transition (no queue).
- **Scan, Confirmation, Partial Execution & Short-Pick Behavior:** Requires explicit source location, destination location, SKU/tracking, quantity, and reason code (`OQ-WH07-05`); no partial state because the user specifies the exact moved quantity.
- **Inventory & Ledger Impact:** Atomic transaction creates paired WH-06 ledger entries (`out` on source, `in` on destination) linked by `transfer_group_id`, decrementing source balance before incrementing destination balance. Total warehouse `on_hand_qty_base` is unchanged.
- **Idempotency & Duplicate-Submission Behavior:** `idempotencyKey` (scoped by `warehouse_id`) replays the original `transferGroupId` and ledger IDs without re-posting.
- **Failure, Cancellation, Recovery & Exception Handling:** Any validation or balance check failure (`409 CONFLICT`) rolls back the entire transaction; no partial ledger state is possible. Reversing an erroneous completed move uses a compensating transfer or WH-06 reversal.
- **Audit Requirements:** Immutable `audit_logs` record (`entity_type`, `warehouse_id`, `action`, `actor_id`, `actor_role`, `request_id`, `previous_value`, `new_value`, `reason`).
- **Completion & Reconciliation Criteria:** Both ledger entries and updated balances committed atomically; zero net warehouse quantity delta.
- **Dependencies, Risks & Trade-offs:** Requires additive WH-06 `movement_type` values (`OQ-WH07-07`). Risk: unguided ad-hoc moves could move stock out of pick faces unless pick-face protection or reason codes are enforced.

### Workflow B — Task-Based Internal Movement *(Proposed)*
- **Business Purpose & Operational Problem:** Supports planned internal relocations (e.g., aisle reorganization, bulk consolidation, clearing a bin for maintenance) that require supervisor assignment, operator claiming, and progress tracking.
- **Trigger & Initiation Method:** Supervisor/controller creates a movement task (`POST`), specifying source, destination, SKU/tracking, `target_qty_base`, and `priority` (`normal | high | urgent`).
- **Preconditions & Eligibility Rules:** Source balance has sufficient `availableQtyBase` at creation (soft warning or check); destination passes eligibility checks.
- **Authorized Initiating & Executing Roles:** Created/assigned/cancelled by `WH07_MANAGE_ROLES`; claimed/started/executed by `WH07_EXECUTE_ROLES` (`OQ-WH07-06`).
- **Source & Destination Location Requirements:** Same `warehouse_id`; `from_location_id <> to_location_id`; destination active, storable, and compatible.
- **Product, UOM, Lot, Serial, Expiry & Stock-State Considerations:** Exact tracking and `stock_state` preserved from source to destination.
- **Reservation & Available-Quantity Boundary:** Balance is **not** reserved at task creation (`reserved_qty_base` remains WH-08-owned); availability is re-verified with `FOR UPDATE` at execution time.
- **Task Lifecycle & Permitted Transitions:** `pending → assigned → in_progress → completed` (with `assigned/in_progress → exception_hold → in_progress | cancelled`, and `pending/assigned/in_progress → cancelled` requiring `cancel_reason`). Follows the WH-05 `putaway_tasks` hybrid assign/claim pattern.
- **Scan, Confirmation, Partial Execution & Short-Pick Behavior:** Operator confirms source, destination, and actual moved quantity. If source stock is short at execution, operator can record a partial move (if `OQ-WH07-05` permits) and place remainder into `exception_hold` or cancel remaining qty.
- **Inventory & Ledger Impact:** **Zero** inventory impact at `pending`/`assigned`/`in_progress`; WH-06 paired ledger entries + balance updates occur **only** on execution confirmation.
- **Idempotency & Duplicate-Submission Behavior:** Task creation and execution confirmations accept `idempotencyKey` + optimistic `version` check.
- **Failure, Cancellation, Recovery & Exception Handling:** Cancellation before any execution leaves inventory untouched; cancellation after partial execution leaves already-posted movements intact and closes remaining `target_qty_base - moved_qty_base`. Exceptions (`source_short`, `destination_blocked`, `tracking_mismatch`) move task to `exception_hold` for non-self supervisor resolution.
- **Audit Requirements:** `audit_logs` for create, assign, claim, start, execute, exception, resolve, cancel.
- **Completion & Reconciliation Criteria:** `moved_qty_base == target_qty_base`, or remaining quantity formally cancelled/resolved, with all executions linked to WH-06 ledger entries.
- **Dependencies, Risks & Trade-offs:** Risk of source stock being consumed between task creation and execution (mitigated by `FOR UPDATE` check at execution + `exception_hold`).

### Workflow C — Min/Max Forward-Pick Replenishment *(Proposed)*
- **Business Purpose & Operational Problem:** Keeps forward-pick locations (`is_picking_eligible = true`) stocked between `min_qty_base` and `max_qty_base` from reserve storage so outbound picking (`WH-09`) does not stall.
- **Trigger & Initiation Method:** On-demand replenishment scan (`POST`), scheduled evaluation, or balance-drop event (`OQ-WH07-02`) comparing forward-pick `availableQtyBase` + open replenishment task qty against configured `min_qty_base`.
- **Preconditions & Eligibility Rules:** Active SKU-location min/max slotting rule exists; destination is `active`, `is_leaf_storable = true`, `is_picking_eligible = true`; source location is `active`, `is_leaf_storable = true`, and holds unreserved `available` stock.
- **Authorized Initiating & Executing Roles:** Triggered/managed by `WH07_MANAGE_ROLES` (or system); executed by `WH07_EXECUTE_ROLES` (`OQ-WH07-06`).
- **Source & Destination Location Requirements:** Destination is the configured forward-pick bin; source is an eligible reserve bin (`OQ-WH07-08` clarifies `is_replenishment_eligible` flag semantics).
- **Product, UOM, Lot, Serial, Expiry & Stock-State Considerations:** Strictly `stock_state = 'available'`. Source bin selection follows `products.picking_rule` (`FEFO` by earliest `expiry_date`, `FIFO` by `first_received_at`, `LIFO` by newest `first_received_at`).
- **Reservation & Available-Quantity Boundary:** Evaluates `availableQtyBase` (`on_hand - reserved`) at both pick face and reserve; never touches `reserved_qty_base`.
- **Task Lifecycle & Permitted Transitions:** `pending → assigned → in_progress → completed | cancelled | exception_hold` (same task engine as Workflow B, tagged `task_type = 'replenishment'`).
- **Scan, Confirmation, Partial Execution & Short-Pick Behavior:** Operator confirms source reserve bin, destination pick bin, and moved quantity; partial execution allowed if reserve bin is short or destination capacity is reached (`OQ-WH07-05`).
- **Inventory & Ledger Impact:** Paired WH-06 ledger entries (`out` reserve, `in` pick face) on physical confirmation.
- **Idempotency & Duplicate-Submission Behavior:** Open-task deduplication prevents generating duplicate replenishment tasks for the same `(warehouse, client, product, to_location)` while an active task already covers the deficit.
- **Failure, Cancellation, Recovery & Exception Handling:** If total reserve `availableQtyBase < deficit`, system either creates a partial task for available reserve stock and flags `short_reserve`, or skips with an actionable shortage alert (`Section 14`).
- **Audit Requirements:** Rule evaluation context, task lifecycle, paired WH-06 ledger entries, and `audit_logs`.
- **Completion & Reconciliation Criteria:** Task reaches `completed` (or `cancelled` with reason) and WH-06 ledger entries match `moved_qty_base`.
- **Dependencies, Risks & Trade-offs:** **Hard Dependency:** Requires a new SKU-location min/max slotting configuration (does not exist in `0001`–`0010`).

---

## 13. Cross-Workflow Business Rules

| # | Rule | Classification |
|---|---|---|
| 1 | **Same-Warehouse & Same-Client Invariant:** Transfers/replenishments never cross `warehouse_id` or `client_id`. | **Confirmed Repository / Prior Decision** (`0010` composite FKs `fk_inv_bal_allocation`, `fk_inv_bal_product`, `fk_inv_bal_location`) |
| 2 | **Distinct Storable Locations:** `from_location_id <> to_location_id`; both must be `active` and `is_leaf_storable = true`. | **Confirmed Repository (`0001`) + Proposed WH-07 Business Rule** (`from <> to`) |
| 3 | **Dedicated Client Location Isolation:** Destination locations with `dedicated_only` allocation or `dedicated` override reject stock belonging to any other `client_id`. | **Confirmed Repository / Prior Decision** (`0001`, `0003`, `wh05.service.ts`) |
| 4 | **Environment & Hazard Hard Block:** Product `environment_type` and `hazard_class` must strictly match destination zone `environment_type` and `hazard_class` (zero override). | **Confirmed Repository / Prior Decision** (`wh05.service.ts` lines 155–168) |
| 5 | **Capacity Enforcement:** Destination `strict` capacity blocks excess weight/units; `advisory` requires explicit confirmation. | **Confirmed Repository (`0001`, `wh05.service.ts`) + Proposed WH-07 Business Rule** |
| 6 | **Stock-State Preservation & Eligibility:** WH-07 moves preserve `stock_state` (state changes stay in WH-06). Replenishment moves only `available` stock; ad-hoc/task moves may move `quarantined`/`blocked`/`damaged` stock. | **Unresolved PO Decision (`OQ-WH07-04`)** |
| 7 | **Lot / Serial / Expiry Preservation:** `batch_number`, `serial_number`, and `expiry_date` must match between source debit and destination credit; serialized moves require `qty_base = 1` and decrement source to `0` before incrementing destination to `1`. | **Confirmed Repository / Prior Decision** (`0010` `uq_inv_balance_active_serial`, `wh06.service.ts`) |
| 8 | **UOM & Base Quantity Precision:** All ledger/balance quantities are stored in `products.base_uom` (`unit \| kg \| litre`) as `NUMERIC(14, 4)` rounded via `roundQty`; `unit` products require integer base quantities. | **Confirmed Repository / Prior Decision** (`0006`, `0010`, `wh-06-domain-research.md`) |
| 9 | **Non-Negative & Reservation Seam:** Source balance must satisfy `on_hand_qty_base - reserved_qty_base >= move_qty_base`; `reserved_qty_base` is never modified by WH-07. | **Confirmed Repository / Prior Decision** (`0010` `chk_inv_bal_non_neg`) |
| 10 | **Deterministic Concurrency Locking:** All multi-row balance mutations acquire `FOR UPDATE` in deterministic key order and check optimistic `version` on tasks. | **Confirmed Repository (`wh06`) + Proposed WH-07 Business Rule** |
| 11 | **RBAC, Warehouse Scope & Separation of Duties:** Every endpoint enforces `requireRole(...)` + `assertWarehouseScope(...)`; task exception resolution / cancellation / approvals enforce non-self where applicable. | **Confirmed Repository (`roles.ts`, `auth.ts`) + Unresolved PO Decision (`OQ-WH07-06`)** |
| 12 | **Transactional Ledger Atomicity & Idempotency:** Paired `out`/`in` ledger entries, balance updates, and `audit_logs` commit in one `withTransaction(...)` block with `idempotency_key` replay protection. | **Confirmed Repository / Prior Decision** (`wh06.service.ts`) |
| 13 | **Immutable History:** Posted ledger entries (`trg_inv_ledger_immutable`), terminal tasks, and `audit_logs` are never updated or deleted; corrections use compensating movements. | **Confirmed Repository / Prior Decision** (`0002`, `0009`, `0010`) |

---

## 14. Min/Max Replenishment Behavior *(Proposed — No Schema Designed Here)*

1. **Missing Configuration Dependency (Confirmed Gap):** `locations` (`0001`) has `is_picking_eligible` and `is_replenishment_eligible`, but **no SKU-to-location `min_qty_base` / `max_qty_base` slotting configuration exists** in `0001`–`0010`. A WH-07 slotting/replenishment rule entity will be required in Phase C if min/max replenishment is approved in Phase 1.
2. **Trigger Condition:** A pick-face location is eligible for replenishment when `effective_pick_qty = pick_available_qty_base + open_replenishment_inbound_qty_base <= min_qty_base`.
3. **Trigger Mode (`OQ-WH07-02`):** Recommended Phase 1 default is **on-demand evaluation** (supervisor/controller triggers scan per warehouse/client/SKU) with optional future hook for scheduled or event-driven evaluation.
4. **Min / Max Interpretation & Calculation:** `deficit_qty_base = max_qty_base - effective_pick_qty` (must be `> 0`), optionally rounded up to a configured replenishment UOM (e.g., carton) if reserve stock and bin capacity allow.
5. **Source Stock Selection (`OQ-WH07-03`):** Queries reserve locations (`is_leaf_storable = true`, `status = 'active'`, `stock_state = 'available'`, `availableQtyBase > 0`) ordered by `products.picking_rule`: `FEFO` (`expiry_date ASC NULLS LAST, first_received_at ASC`), `FIFO` (`first_received_at ASC`), or `LIFO` (`first_received_at DESC`).
6. **Insufficient Reserve Stock:** If total reserve `availableQtyBase < deficit_qty_base`, create task(s) for the available reserve quantity (`> 0`) and record a `short_reserve` indicator/warning rather than failing the entire warehouse scan.
7. **Reservation & Available-Qty Interaction:** Uses `availableQtyBase = on_hand_qty_base - reserved_qty_base` on both pick-face and reserve bins; never touches `reserved_qty_base`.
8. **Recommendation-to-Work Conversion:** Evaluation either creates `pending` replenishment tasks directly or presents a preview list for supervisor confirmation before task creation.
9. **Duplicate Trigger Handling:** Subtracting `open_replenishment_inbound_qty_base` (sum of remaining `target_qty_base - moved_qty_base` on `pending`/`assigned`/`in_progress`/`exception_hold` tasks for that destination bin + SKU) ensures repeated scans are idempotent and do not double-replenish.

---

## 15. Role and Approval Matrix *(Proposed — Subject to `OQ-WH07-06`)*

Uses the 9 canonical roles in `packages/contracts/src/common/roles.ts`:

| Role | View Movements & Replenishment | Configure Min/Max Rules | Trigger Replenishment Scan | Create / Assign / Cancel Tasks | Execute Ad-Hoc Transfer | Claim / Execute Movement Tasks | Resolve Task Exceptions (Non-Self) |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `warehouse_admin` | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `warehouse_manager` | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `operations_supervisor` | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `inventory_controller` | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `picking_operator` | Yes (scoped) | No | No | No | Optional (`OQ-WH07-06`) | Yes | No |
| `receiving_operator` | Yes (scoped) | No | No | No | Optional (`OQ-WH07-06`) | Yes | No |
| `warehouse_owner` | Yes | No | No | No | No | No | No |
| `finance_manager` | Yes | No | No | No | No | No | No |
| `viewer` | Yes | No | No | No | No | No | No |

---

## 16. Exception and Recovery Matrix

| Exception / Failure Scenario | Detection Point | System Behavior | Recovery Path |
|---|---|---|---|
| **Insufficient unreserved source stock** (`availableQtyBase < moveQty`) | Ad-hoc submit or task execution (`FOR UPDATE`) | Reject with `409 CONFLICT` (ad-hoc) or allow partial + `exception_hold` (task) | Supervisor resolves `exception_hold` (re-source from another bin, cancel remainder, or escalate to WH-06 adjustment) |
| **Destination bin blocked/inactive/incompatible** | Validation before ledger write | Reject with `409 CONFLICT`; transaction rolled back | Supervisor reassigns destination bin or cancels task |
| **Strict capacity exceeded at destination** | Validation against `locations.max_units` / `max_weight` | Block with `409 CONFLICT` | Split move across multiple bins or select larger bin |
| **Advisory capacity exceeded** | Validation against `locations` | Return `409` requiring `confirmAdvisoryCapacity=true` | Operator confirms advisory override or chooses another bin |
| **Duplicate submission / network retry** | `idempotency_key` check | Return original result (`idempotentReplay: true`) | No duplicate ledger entry or balance mutation |
| **Wrong bin / wrong qty moved (post-completion)** | Physical floor audit | Completed ledger entries remain immutable | Execute compensating bin-to-bin transfer back to correct bin |
| **Concurrent task claim** | Optimistic `version` / `FOR UPDATE` | First wins; second receives `409 CONFLICT` | UI refreshes task queue |

---

## 17. WH-06 and WH-08 Boundary Analysis

- **WH-06 Boundary (`0010_wh06_inventory_control.sql`):**
  - WH-07 **must** post all physical movements through WH-06's transactional ledger + balance projection engine (`inventory_ledger_entries` + `inventory_balances`), preserving `trg_inv_ledger_immutable`, `uq_inv_balance_active_serial`, `chk_inv_bal_non_neg`, and `audit_logs`.
  - **Required Additive Extension (`OQ-WH07-07`):** `chk_inv_ledger_type` currently allows only 9 types and must be additively extended (e.g., `'internal_transfer_out'`, `'internal_transfer_in'`, `'replenishment_out'`, `'replenishment_in'`) in a WH-07 migration + `@ops/contracts` update without altering existing `0010` behavior.
- **WH-08 Boundary (Order & Fulfillment — Unstarted):**
  - `inventory_balances.reserved_qty_base` remains `0` and owned by WH-08.
  - WH-07 reads `availableQtyBase = onHandQtyBase - reservedQtyBase` to prevent moving committed stock, and **must not** implement sales orders, allocations, picking waves, or `reserved_qty_base` mutations.

---

## 18. Product Owner Decision Register (`OQ-WH07-01` – `OQ-WH07-08`)

| ID | Decision & Original Question | Evidence & Trade-offs | Recommended Answer | Consequence if Unresolved | Status |
|---|---|---|---|---|---|
| **OQ-WH07-01** | **Phase 1 Scope:** Ad-hoc transfers vs. task-based movements vs. min/max replenishment? | Ad-hoc + task-based transfers need no slotting config; min/max needs SKU-location min/max rules (`Section 14`) but delivers core replenishment value. | **Option A:** Include Ad-Hoc Bin-to-Bin Transfers + Task-Based Movements + On-Demand Min/Max Replenishment; defer wave/demand replenishment to WH-08/WH-09. | Cannot bound Phase C tables, APIs, or UI screens. | **Proposed** *(Awaiting PO Approval)* |
| **OQ-WH07-02** | **Replenishment Trigger Mechanism:** On-demand, automatic on balance change, or scheduled job? | Repo has no background job runner/cron infrastructure; on-demand API/UI trigger matches WH-05/WH-06 patterns. | **On-demand API/UI evaluation** in Phase 1 (extensible to scheduled/event triggers later). | Cannot design trigger endpoints or concurrency model. | **Proposed** *(Awaiting PO Approval)* |
| **OQ-WH07-03** | **Source Selection Policy:** Auto-select by `picking_rule` (`FEFO`/`FIFO`/`LIFO`) or manual? | WH-03 `products.picking_rule` already exists; auto-suggesting by `picking_rule` prevents expiry waste. | **Auto-select/suggest source bin by `products.picking_rule`**, allowing supervisor override before execution. | Risk of expired/stale stock remaining in reserve. | **Proposed** *(Awaiting PO Approval)* |
| **OQ-WH07-04** | **Stock States Permitted:** Replenishment `available` only vs. ad-hoc/task moves for all states? | Moving `quarantined`/`damaged` stock into pick faces would corrupt picking; moving them to quarantine bins is operationally needed. | **Replenishment: `available` only.** **Ad-hoc/task moves: all 4 states** (preserving `stock_state` unchanged). | Risk of contaminated pick faces or inability to relocate damaged stock. | **Proposed** *(Awaiting PO Approval)* |
| **OQ-WH07-05** | **Execution & Partial Moves:** Mandatory location confirmation & partial task execution? | Reserve bins often hold less than full deficit; partial execution avoids blocking replenishment. | Require source & destination confirmation; **allow partial execution** on tasks with remainder in `exception_hold` or `cancelled`. | Cannot define task completion/shortfall state machine. | **Proposed** *(Awaiting PO Approval)* |
| **OQ-WH07-06** | **Role & Approval Model:** Which roles can execute ad-hoc transfers vs. manage tasks; approval needed? | `WH05` allows operators to execute tasks while supervisors manage/resolve. | **Manage/Configure/Resolve:** `WH07_MANAGE_ROLES` (`admin`, `manager`, `supervisor`, `controller`). **Execute tasks & ad-hoc transfers:** include `picking_operator` & `receiving_operator` (no pre-approval needed for standard transfers; non-self resolution for exceptions). | Cannot finalize RBAC arrays in `roles.ts`. | **Proposed** *(Awaiting PO Approval)* |
| **OQ-WH07-07** | **WH-06 Ledger Type Extension:** Authorize additive `chk_inv_ledger_type` update? | `0010` restricts `movement_type` to 9 values; WH-07 needs distinct auditability for transfers vs. replenishment. | **Authorize additive migration** adding `'internal_transfer_out'`, `'internal_transfer_in'`, `'replenishment_out'`, `'replenishment_in'`. | WH-07 cannot post movements to `inventory_ledger_entries`. | **Awaiting Product Owner Approval** |
| **OQ-WH07-08** | **Location Flag Semantics (`is_picking_eligible` / `is_replenishment_eligible`):** Which flag marks source vs. destination? | `0001` defines both booleans on `locations` (both default `true`), without documented source vs. destination semantics. | **Destination pick-face** requires `is_picking_eligible = true` AND `is_replenishment_eligible = true`; **source reserve** requires `is_leaf_storable = true` (`location_type = 'storage'`, excluding pick-face itself). | Ambiguous slotting validation in Phase C/D. | **Awaiting Product Owner Approval** |

---

## 19. Recommended Phase 1 Workflow Scope *(Recommendation Only — Not Approved)*

Pending Product Owner approval in `M07-B02`, the recommended **WH-07 Phase 1** scope is:
1. **Ad-Hoc Bin-to-Bin Transfers** (Workflow A) for fast floor consolidation and `quarantined`/`blocked`/`damaged` relocation.
2. **Task-Based Internal Movements** (Workflow B) with hybrid assign/claim/start/execute/exception-hold lifecycle.
3. **On-Demand Min/Max Forward-Pick Replenishment** (Workflow C) with SKU-location min/max rules, `FEFO`/`FIFO`/`LIFO` source selection, and open-task deduplication.
4. **Explicitly Deferred to WH-08/WH-09:** Outbound wave/demand-driven replenishment, order reservations, and automated background schedulers.

---

## 20. Exact Acceptance Criteria for Next Schema-Design Checkpoint (`M07-C01`)

`M07-C01` (Schema & Data Model Design) may begin **only after `M07-B02` locks `OQ-WH07-01`–`08`**, and must deliver:
1. Complete relational design for all approved WH-07 entities (e.g., movement/replenishment tasks, executions, and min/max slotting rules if approved) with composite WH-01/WH-02/WH-03 FKs.
2. Exact additive `ALTER TABLE` specification for `inventory_ledger_entries.chk_inv_ledger_type` preserving `0010` immutability.
3. Deterministic `FOR UPDATE` locking and `uq_inv_balance_active_serial` transfer-ordering specification.
4. Capacity, `dedicated_only`, `environment_type`, `hazard_class`, and `reserved_qty_base` boundary enforcement rules.
5. Full traceability mapping every table/column/constraint back to locked `OQ-WH07-01`–`08` decisions.


---

# Part III — M07-B02: Product Owner Decision Pack & Proposed Workflow Baseline

**Checkpoint:** `M07-B02` (**Decision-Locked — `OQ-WH07-01`–`08` Approved by Product Owner on `2026-11-26`**)  
**Next Checkpoint:** `M07-C01` — Schema & Data Model Design *(unblocked; awaiting explicit authorization)*  
**Approval Protocol:** Product Owner explicitly approved `OQ-WH07-01` through `OQ-WH07-08` as recommended (Option A across all 8 decisions, including `OQ-WH07-03` source-selection and `OQ-WH07-08` location-eligibility clarifications).

---

## 21. Decision Pack & Option Comparison (`OQ-WH07-01` – `OQ-WH07-08`)

### OQ-WH07-01 — Phase 1 Workflow Scope
- **Decision Statement:** Which movement and replenishment workflows should be included in WH-07 Phase 1?
- **Repository Evidence & Constraints:** WH-01 `locations` (`0001`), WH-05 task-queue patterns (`0009`), and WH-06 ledger/balances (`0010`) are live; WH-08 reservations/waves are unstarted.
- **Options & Trade-offs:**
  - *Option A (Recommended):* Include **Ad-Hoc Bin-to-Bin Transfers** + **Task-Based Internal Movements** + **On-Demand Min/Max Forward-Pick Replenishment**; defer wave/demand replenishment to WH-08/WH-09. Delivers complete intra-warehouse movement + pick-face replenishment without blocking on WH-08.
  - *Option B:* Ad-Hoc + Task-Based Transfers only (defer Min/Max Replenishment). Simpler schema, but leaves WH-07 without replenishment.
  - *Option C:* Full Min/Max + Wave/Demand Replenishment. Blocked by unstarted WH-08/WH-09.
- **Recommended Option:** **Option A** (Ad-Hoc + Task-Based + On-Demand Min/Max).
- **Consequences of Other Options:** Option B defers core replenishment value; Option C introduces premature WH-08 coupling.
- **Approval Status:** `RECOMMENDED — AWAITING PO APPROVAL`

### OQ-WH07-02 — Replenishment Trigger Mechanism
- **Decision Statement:** How should Min/Max forward-pick replenishment evaluation be triggered in Phase 1?
- **Repository Evidence & Constraints:** The repository (`backend/package.json`, `backend/src/`) has no background job scheduler or cron worker; WH-05/WH-06 use explicit REST API triggers (`POST`).
- **Options & Trade-offs:**
  - *Option A (Recommended):* **On-demand API/UI trigger** (`POST /api/v1/replenishment/evaluate`) per warehouse/client/SKU. Zero new infra, deterministic, idempotent.
  - *Option B:* Event-driven on every WH-06 balance change. Adds latency and lock contention to WH-06 transactions.
  - *Option C:* Scheduled background cron job. Requires introducing a job-scheduler runtime not yet in the repo.
- **Recommended Option:** **Option A** (On-demand trigger in Phase 1; compatible with future scheduled/event triggers).
- **Consequences of Other Options:** Option B risks WH-06 contention; Option C adds infrastructure scope.
- **Approval Status:** `RECOMMENDED — AWAITING PO APPROVAL`

### OQ-WH07-03 — Source-Stock Selection Policy
- **Decision Statement:** Should `products.picking_rule` (`FIFO`, `FEFO`, `LIFO`) govern replenishment source-bin selection?
- **Repository Evidence & Constraints:** `0006_wh03_product_master.sql` defines `products.picking_rule IN ('FIFO', 'FEFO', 'LIFO')` and `chk_products_fefo_expiry` (`picking_rule <> 'FEFO' OR track_expiry = true`). Today `picking_rule` is metadata for picking; WH-06 `inventory_balances` stores `first_received_at` and `expiry_date` specifically to support `FIFO`/`FEFO`/`LIFO`.
- **Options & Trade-offs:**
  - *Option A (Recommended):* Use `products.picking_rule` as the **default source-bin ordering rule** for replenishment task generation (`FEFO`: `expiry_date ASC NULLS LAST, first_received_at ASC`; `FIFO`: `first_received_at ASC`; `LIFO`: `first_received_at DESC`), while allowing supervisors to override source bin if needed. Does **not** alter WH-03 or future WH-09 picking semantics.
  - *Option B:* Manual source-bin selection only. Increases supervisor effort and risks expired stock sitting in reserve.
- **Recommended Option:** **Option A** (Advisory/default `picking_rule` ordering with supervisor override).
- **Consequences of Other Options:** Option B increases FEFO/FIFO compliance risk.
- **Approval Status:** `RECOMMENDED — AWAITING PO APPROVAL`

### OQ-WH07-04 — Stock-State Movement Rules
- **Decision Statement:** Which `stock_state` values (`available`, `quarantined`, `blocked`, `damaged`) are permitted in replenishment vs. internal movements, and may a movement change `stock_state`?
- **Repository Evidence & Constraints:** `0010_wh06_inventory_control.sql` defines `stock_state IN ('available', 'quarantined', 'blocked', 'damaged')` and WH-06 `transitionStockState` already owns state changes.
- **Options & Trade-offs:**
  - *Option A (Recommended):* **Stock state is strictly preserved during all WH-07 moves** (state transitions stay in WH-06). **Replenishment:** strictly `available` only. **Ad-hoc & Task-based internal transfers:** all 4 states permitted, with `quarantined` moves targeting `quarantine` or permitted non-pickable bins (never `is_picking_eligible` pick faces for non-`available` stock).
  - *Option B:* Restrict all WH-07 moves to `available` only. Prevents relocating damaged/quarantined pallets to quarantine/scrap bays.
- **Recommended Option:** **Option A** (Preserve `stock_state`; replenishment `available`-only; internal moves all 4 states with pick-face protection).
- **Consequences of Other Options:** Option B blocks operational quarantine/damage relocation.
- **Approval Status:** `RECOMMENDED — AWAITING PO APPROVAL`

### OQ-WH07-05 — Scanning, Confirmation & Partial Execution Rules
- **Decision Statement:** What confirmation, partial execution, shortage, and cancellation rules apply to WH-07 movements?
- **Repository Evidence & Constraints:** WH-05 `putaway_tasks` supports partial placements, `exception_hold`, non-self exception resolution, and `cancelled` with `cancel_reason`.
- **Options & Trade-offs:**
  - *Option A (Recommended):* Require explicit source location, destination location, and moved quantity confirmation on execution; allow **partial execution** on tasks (Workflow B & C) when source stock is short or destination reaches capacity, routing unresolved shortfall to `exception_hold` or `cancelled` remainder. Ad-hoc transfers (Workflow A) are single-step atomic (no partial state).
  - *Option B:* All-or-nothing task execution only. Blocks replenishment whenever a reserve bin is slightly short.
- **Recommended Option:** **Option A** (Explicit source/dest/qty confirmation + partial task execution).
- **Consequences of Other Options:** Option B causes unnecessary task cancellations on minor reserve shortfalls.
- **Approval Status:** `RECOMMENDED — AWAITING PO APPROVAL`

### OQ-WH07-06 — Role & Approval Matrix
- **Decision Statement:** Which canonical roles in `packages/contracts/src/common/roles.ts` may configure rules, manage tasks, execute moves/tasks, and resolve exceptions?
- **Repository Evidence & Constraints:** Canonical `RoleSchema` has 9 roles (`warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, `viewer`). No new roles may be invented.
- **Options & Trade-offs:**
  - *Option A (Recommended):*
    - `WH07_READ_ROLES`: all 9 canonical roles (warehouse-scoped).
    - `WH07_MANAGE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller` (configure min/max rules, trigger replenishment, create/assign/cancel tasks, non-self exception resolution).
    - `WH07_EXECUTE_ROLES`: `WH07_MANAGE_ROLES` + `picking_operator`, `receiving_operator` (claim/start/execute tasks & execute ad-hoc transfers; no pre-approval required for standard moves, but non-self resolution required for `exception_hold`).
  - *Option B:* Require supervisor pre-approval for every ad-hoc transfer. Slows floor operations.
- **Recommended Option:** **Option A** (Aligned with `WH05_READ_ROLES` / `WH05_EXECUTE_ROLES` / `WH05_MANAGE_ROLES`).
- **Consequences of Other Options:** Option B adds approval latency to routine bin consolidation.
- **Approval Status:** `RECOMMENDED — AWAITING PO APPROVAL`

### OQ-WH07-07 — WH-06 Ledger Movement-Type Extension
- **Decision Statement:** Authorize an additive extension to `inventory_ledger_entries.chk_inv_ledger_type` and `InventoryMovementTypeSchema` for WH-07 movements.
- **Repository Evidence & Constraints:** `0010_wh06_inventory_control.sql` `chk_inv_ledger_type` allows only 9 types (no bin-to-bin or replenishment types). `0010` is applied and immutable; any extension must be an **additive** `ALTER TABLE` in WH-07 migration `0011+` plus an additive enum update in `packages/contracts/src/wh06/inventory.contract.ts`.
- **Options & Trade-offs:**
  - *Option A (Recommended):* Add 4 distinct movement types: `'internal_transfer_out'`, `'internal_transfer_in'`, `'replenishment_out'`, `'replenishment_in'`, linked by `transfer_group_id` and `source_module = 'wh07'`. Preserves full auditability between transfers and replenishment.
  - *Option B:* Reuse `'state_transfer_out'` / `'state_transfer_in'`. Conflates stock-state changes with physical location moves.
- **Recommended Option:** **Option A** (4 explicit additive movement types).
- **Consequences of Other Options:** Option B degrades ledger audit clarity and WH-12 billing event reporting.
- **Approval Status:** `RECOMMENDED — AWAITING PO APPROVAL`

### OQ-WH07-08 — Location Eligibility Semantics (`is_picking_eligible` & `is_replenishment_eligible`)
- **Decision Statement:** Define the exact operational meaning of WH-01 `locations.is_picking_eligible` and `locations.is_replenishment_eligible`, and confirm the missing SKU-location min/max dependency.
- **Repository Evidence & Constraints:** `0001_wh01_warehouse_location_setup.sql` defines both booleans on `locations` (both default `true`), but no SKU-location min/max slotting table exists.
- **Options & Trade-offs:**
  - *Option A (Recommended):*
    - **Forward-Pick Destination** (for Min/Max replenishment): must have `is_leaf_storable = true`, `status = 'active'`, `is_picking_eligible = true`, `is_replenishment_eligible = true`, and an active SKU-location min/max slotting rule.
    - **Reserve Source** (for Min/Max replenishment): must have `is_leaf_storable = true`, `status = 'active'`, `location_type = 'storage'`, and `location_id <> to_location_id` (optionally preferring bins with `is_picking_eligible = false` first, then secondary storage).
    - **Confirmed Dependency:** SKU-location `min_qty_base` / `max_qty_base` configuration must be designed in `M07-C01` (not present in `0001`).
  - *Option B:* Treat `is_replenishment_eligible = true` as "source reserve bin" rather than "replenishable destination". Inverted relative to standard WMS naming ("eligible to be replenished").
- **Recommended Option:** **Option A** (`is_replenishment_eligible = true` means eligible **destination** for replenishment; SKU-location min/max config added in WH-07).
- **Consequences of Other Options:** Misinterpreting the boolean direction causes invalid source/destination filtering.
- **Approval Status:** `RECOMMENDED — AWAITING PO APPROVAL`

---

## 22. Replenishment Trigger & Quantity Logic *(Proposed)*

*(Explicitly separates trigger threshold, open work, target calculation, source availability, shortage handling, and duplicate prevention.)*

1. **Missing Schema Dependency (Confirmed):** SKU-location `min_qty_base` and `max_qty_base` configuration does **not** exist in `0001`–`0010` and must be introduced in `M07-C01` if `OQ-WH07-01` Option A is approved.
2. **Inputs for a Slotted `(warehouse_id, client_id, product_id, pick_location_id)` Rule:**
   - `pick_available_qty_base`: sum of `(on_hand_qty_base - reserved_qty_base)` in `pick_location_id` where `stock_state = 'available'`.
   - `open_replenishment_inbound_qty_base`: sum of `(target_qty_base - moved_qty_base)` across active (`pending`, `assigned`, `in_progress`, `exception_hold`) replenishment tasks targeting `pick_location_id` for that `(client_id, product_id)`.
   - `effective_pick_qty_base = pick_available_qty_base + open_replenishment_inbound_qty_base`.
3. **Trigger Threshold Check (Boolean):**
   - Replenishment is triggered **if and only if** `effective_pick_qty_base <= min_qty_base`.
4. **Target Replenishment Quantity Calculation (Distinct from Trigger):**
   - `target_replenish_qty_base = max_qty_base - effective_pick_qty_base` (requires `max_qty_base > min_qty_base` and `target_replenish_qty_base > 0`).
   - *(Note: `effective_pick_qty_base <= min_qty_base` determines **whether** to replenish; `max_qty_base - effective_pick_qty_base` determines **how much** to replenish.)*
5. **Available Source Stock & Shortage Handling:**
   - `total_reserve_available_qty_base` = sum of `(on_hand_qty_base - reserved_qty_base)` across eligible reserve locations (`stock_state = 'available'`, `location_id <> pick_location_id`).
   - `task_qty_base = MIN(target_replenish_qty_base, total_reserve_available_qty_base)`.
   - If `total_reserve_available_qty_base == 0`: no task created; evaluation returns `short_reserve` alert with `deficitQtyBase = target_replenish_qty_base`.
   - If `0 < total_reserve_available_qty_base < target_replenish_qty_base`: create task(s) for `task_qty_base` and record `shortageQtyBase = target_replenish_qty_base - task_qty_base`.
6. **Duplicate-Trigger Prevention:**
   - Because `open_replenishment_inbound_qty_base` is added to `pick_available_qty_base` before evaluating `<= min_qty_base` and before computing `max_qty_base - effective_pick_qty_base`, repeated evaluations cannot create duplicate tasks for the same deficit.

---

## 23. Consolidated Proposed Baseline *(Pending PO Approval)*

- **Approved Candidate Workflows (Proposed):** Workflow A (Ad-Hoc Bin-to-Bin), Workflow B (Task-Based Movement), Workflow C (On-Demand Min/Max Replenishment).
- **Task Lifecycle:** `pending → assigned → in_progress → completed` (plus `exception_hold` and `cancelled` with mandatory `cancel_reason`).
- **Location, Client & Product Integrity:** Same `warehouse_id` and `client_id`; `from_location_id <> to_location_id`; both `active` and `is_leaf_storable = true`; `dedicated_only` client isolation; hard-block `environment_type` & `hazard_class` match; `strict`/`advisory` capacity checks; `base_uom` `NUMERIC(14,4)` precision; exact `batch_number`/`serial_number`/`expiry_date` preservation.
- **Stock-State & Serial Safety:** `stock_state` preserved; serialized moves (`qty_base = 1`) decrement source to `0` before incrementing destination to `1` (`uq_inv_balance_active_serial`).
- **Concurrency, Ledger & WH-08 Boundary:** Deterministic `FOR UPDATE` locking, optimistic `version` checks, `idempotency_key` replay, paired immutable ledger entries (`internal_transfer_out/in`, `replenishment_out/in`) + `audit_logs` in one transaction, and strict `availableQtyBase = onHandQtyBase - reservedQtyBase` check without mutating `reserved_qty_base`.

---

## 24. Final `OQ-WH07` Decision Register Status

| ID | Topic | Status |
|---|---|---|
| `OQ-WH07-01` | Phase 1 workflow scope | `APPROVED — Option A (Ad-Hoc + Task-Based + On-Demand Min/Max)` |
| `OQ-WH07-02` | Replenishment trigger mechanism | `APPROVED — Option A (On-demand API/UI evaluation)` |
| `OQ-WH07-03` | Source-stock selection (`picking_rule`) | `APPROVED — Option A (Default picking_rule ordering with supervisor override; WH-03/WH-09 semantics unchanged)` |
| `OQ-WH07-04` | Stock-state movement rules | `APPROVED — Option A (Preserve stock_state; replenishment available-only; internal moves all 4 states)` |
| `OQ-WH07-05` | Scanning & partial execution | `APPROVED — Option A (Confirm source/dest/qty; partial task execution permitted)` |
| `OQ-WH07-06` | Role & approval matrix | `APPROVED — Option A (WH07_MANAGE_ROLES / WH07_EXECUTE_ROLES / WH07_READ_ROLES; non-self exception resolution)` |
| `OQ-WH07-07` | WH-06 ledger movement-type extension | `APPROVED — Option A (Additive 4 movement types in WH-07 migration & @ops/contracts)` |
| `OQ-WH07-08` | Location eligibility & min/max dependency | `APPROVED — Option A (Destination pick-face is_picking_eligible + is_replenishment_eligible; SKU-location min/max config in WH-07)` |

---

## 25. `M07-C01` Schema-Design Entry Criteria

`M07-C01` (Schema & Data Model Design) **cannot begin** until:
1. Product Owner explicitly approves (or modifies) `OQ-WH07-01` through `OQ-WH07-08`.
2. `M07-B02` is formally marked **Decision-Locked** in `phase-status-and-roadmap.md`.
3. Explicit authorization is issued for `M07-C01`.
