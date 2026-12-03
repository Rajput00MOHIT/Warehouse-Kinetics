# WH-06 · Inventory Control & Ledger
## M06-A01 — Domain Research & Existing-State Audit

**Status:** M06-A01 Complete (Research & Existing-State Audit)  
**Next Checkpoint:** M06-B01 — Inventory Domain Workflows & Business Rules  
**Scope:** Documentation and existing-state audit only. No database migrations, contracts, backend services, or frontend screens are authorized in this step.

---

## 1. Executive Summary

An inspection of the current WMS repository (`0001`–`0009` migrations, `@ops/contracts`, `@ops/api`, `@ops/web`, and project documentation) confirms that **no inventory ledger, stock balance, stock movement, or cycle-count tables or services exist yet**. This is intentional: Modules WH-01 through WH-05 were built with strict boundaries so that:

- **WH-04 (Inbound & Receiving)** records accepted quantities on immutable completed GRNs (`receipts`, `receipt_lines`) with `putaway_handoff_status = 'awaiting_putaway'`.
- **WH-05 (Putaway & Storage)** records immutable physical placements (`putaway_placements`, `putaway_placement_tracking`) and shortfall/damage exceptions (`putaway_exceptions`), explicitly leaving `wh06_posting_status = 'pending'`, `wh06_ledger_ref_id = NULL`, and `wh06_reconciliation_ref_id = NULL` for WH-06 to own.

WH-06 will serve as the **single authoritative system of record for inventory balances, stock states, immutable ledger movements, cycle counts, and inventory adjustments/reconciliations**.

---

## 2. Repository Files & Existing Entities Inspected

| Area | Files Inspected |
|---|---|
| Architecture & Conventions | `docs/architecture/overview.md`, `docs/architecture/api-conventions.md`, `docs/roadmap/phase-status-and-roadmap.md`, `docs/research/warehouse-operations-deep-dive-workbook.md` |
| Roles & Auth | `packages/contracts/src/common/roles.ts`, `backend/src/db/migrations/0005_auth_users_sessions.sql`, `backend/src/db/seed.ts` |
| WH-01 (Warehouse & Location) | `backend/src/db/migrations/0001_wh01_warehouse_location_setup.sql` |
| WH-02 (Client & Contract) | `backend/src/db/migrations/0003_wh02_client_contract_setup.sql` |
| WH-03 (Product & Master Data) | `backend/src/db/migrations/0006_wh03_product_master.sql` |
| WH-04 (Inbound & Receiving) | `backend/src/db/migrations/0007_wh04_inbound_receiving.sql`, `0008_wh04_inbound_closed_short_status.sql` |
| WH-05 (Putaway & Storage) | `backend/src/db/migrations/0009_wh05_putaway_storage.sql`, `packages/contracts/src/wh05/putaway.contract.ts`, `backend/src/modules/wh05/wh05.repository.ts`, `wh05.service.ts` |

---

## 3. Existing-State Inventory Architecture

A codebase-wide search for `wh06`, `inventory_ledger`, `inventory_balance`, `stock_movement`, `cycle_count`, and `inventory_controller` confirmed:

1. **No inventory tables exist** in migrations `0001`–`0009`.
2. **Existing supporting infrastructure:**
   - `audit_logs` (`0001`, updated in `0003`): immutable audit trail recording `entity_type`, `entity_id`, `warehouse_id`, `action`, `actor_id`, `actor_role`, `source_system`, `request_id`, `previous_value`, `new_value`, `reason`.
   - `inventory_controller` role (`0005` & `roles.ts`): already defined in `RoleSchema` and seeded in `seed.ts`.
   - `locations` (`0001`): defines `location_type` (including `storage`, `quarantine`, `receiving`, `dock`, `dispatch`, `yard`), `is_leaf_storable`, `is_picking_eligible`, `is_replenishment_eligible`, `capacity_enforcement`, and `client_allocation_override`.
   - `client_warehouse_allocations` (`0003`): enforces `(client_id, warehouse_id)` ownership (`dedicated_only` vs `shared_allowed`).
3. **Existing WH-06 integration hooks in WH-05 (`0009`):**
   - `putaway_placements` has `wh06_posting_status ('pending' | 'posted')`, `wh06_posted_at`, `wh06_ledger_ref_id`, and partial index `idx_putaway_placements_wh06_pending`.
   - `trg_putaway_placements_immutable` explicitly permits **only** the one-way transition `wh06_posting_status: 'pending' -> 'posted'` when `wh06_posted_at` and `wh06_ledger_ref_id` are provided and immutable placement fields (`task_id`, `actual_location_id`, `placed_base_qty`) are unchanged.
   - `putaway_tasks` has `adjustment_pending_qty_base`, `reconciled_qty_base`, and `wh06_reconciliation_ref_id`.
   - `putaway_exceptions` has `resolution_status = 'escalated_to_wh06'` and `wh06_reconciliation_ref_id`.

---

## 4. Upstream WH-04 and WH-05 Integration Findings

- **WH-04 (`receipts`, `receipt_lines`, `receipt_line_tracking`):**
  - Completed GRNs are immutable via `trg_receipts_completed_immutable`.
  - Accepted receiving quantities remain non-pickable (`putaway_handoff_status = 'awaiting_putaway'`) until WH-05 puts them away.
  - WH-04 does **not** post directly to WH-06; WH-05 is the physical bridge from receiving dock/staging to storage/quarantine bins.
- **WH-05 (`putaway_tasks`, `putaway_placements`, `putaway_placement_tracking`, `putaway_exceptions`):**
  - Physical placement is recorded in `putaway_placements` with `placed_base_qty` and `actual_location_id` (authoritative), plus `putaway_placement_tracking` (`batch_number`, `serial_number`, `expiry_date`, `qty_base`).
  - Shortfalls/damage escalated by supervisors (`escalated_to_wh06`) populate `putaway_tasks.adjustment_pending_qty_base`, leaving `reconciled_qty_base = 0` until WH-06 executes reconciliation.
  - Terminal `putaway_tasks` (`completed`, `cancelled`) are locked by `trg_putaway_tasks_terminal_immutable` — **important finding**: if WH-06 later needs to update `wh06_reconciliation_ref_id` or `reconciled_qty_base` on a `completed`/`cancelled` task, either WH-06 holds its own reconciliation record referencing `putaway_task_id`/`putaway_exception_id`, or `prevent_terminal_putaway_task_mutation()` must be carefully considered in M06-C01 without weakening task immutability.

---

## 5. Inventory Identity and Ownership Model

Based on `0001`, `0003`, `0006`, and `0009`, inventory in this WMS is uniquely scoped by:

- **Ownership:** `warehouse_id` + `client_id`, constrained by `client_warehouse_allocations(client_id, warehouse_id)`. Cross-client or cross-warehouse inventory sharing is prohibited.
- **Product:** `product_id` (with composite FK `(product_id, client_id)` referencing `products(id, client_id)`).
- **Location:** `location_id` (with composite FK `(location_id, warehouse_id)` referencing `locations(id, warehouse_id)`, where `is_leaf_storable = true`).
- **Tracking Dimensions (from WH-03 `products`):**
  - `batch_number` (when `track_batch = true`)
  - `serial_number` (when `track_serial = true`; `base_uom = 'unit'` and `qty_base = 1` enforced)
  - `expiry_date` (when `track_expiry = true`; `picking_rule = 'FEFO'` requires `track_expiry = true`)
- **Inventory Status / Bucket:** e.g., `available`, `quarantined`, `blocked`, `damaged` (and later `reserved`/`allocated` for WH-08/09).

---

## 6. Ledger / Event Research

- **Current state:** No ledger or movement table exists.
- **Recommended architecture (to be finalized in M06-B01/C01):**
  - **Append-only immutable ledger (`inventory_ledger_entries` / `stock_movements`):** Every stock change (putaway receipt posting, quarantine placement, adjustment, cycle-count variance, internal transfer, pick/dispatch, return, reversal) is an immutable signed or typed movement record with `idempotency_key`, `source_module`, `source_entity_type`, `source_entity_id`, actor, and timestamp.
  - **Materialized balance projection (`inventory_balances`):** Aggregated current on-hand / available / reserved / blocked quantities per `(warehouse_id, client_id, product_id, location_id, lot/serial/expiry, stock_status)` updated atomically in the same PostgreSQL transaction as the ledger entry, guarded by `CHECK (qty >= 0)` and row-level locking (`FOR UPDATE`).
  - **Source event consumption:** WH-06 consumes `putaway_placements` (`wh06_posting_status = 'pending'`) and transitions them to `'posted'` with `wh06_posted_at` and `wh06_ledger_ref_id` in the same DB transaction, guaranteeing exactly-once posting even across retries.

---

## 7. Stock State and Availability Research

| Stock / Handoff State | Owning Module | Pickable? | Notes |
|---|---|---|---|
| Accepted on GRN (`awaiting_putaway`) | WH-04 | No | Physical dock/receiving stock awaiting putaway |
| Putaway placement recorded (`wh06_posting_status = 'pending'`) | WH-05 | No | Physical bin placement recorded; ledger posting pending |
| Posted Available (`available`) | WH-06 | Yes | Eligible for allocation/picking (on `is_picking_eligible` locations) |
| Quarantined (`quarantined`) | WH-06 | No | Placed on `quarantine` locations or held from exceptions |
| Blocked / Damaged (`blocked` / `damaged`) | WH-06 | No | Frozen by inventory controller or damage workflow |
| Reserved / Allocated (`reserved`) | WH-08 / WH-09 (projected in WH-06) | No (committed) | Committed to outbound orders/waves; `available = on_hand - reserved - blocked` |

---

## 8. Reconciliation and Correction Research

- **Physical vs. System Reconciliation:** WH-06 must reconcile:
  1. **Unposted WH-05 placements** (`wh06_posting_status = 'pending'`) — recoverable via idempotent retry/reprocessing.
  2. **WH-05 escalated exceptions** (`resolution_status = 'escalated_to_wh06'`) — inventory controller posts an adjustment/write-off or discrepancy reconciliation referencing `putaway_exception_id` and `receipt_line_id`.
  3. **Cycle counts / stock counts** — scheduled or ad-hoc blind/guided counts by location/SKU/client, computing `variance = counted_qty - system_qty`.
- **Correction & Reversal Rules:**
  - Ledger entries must **never** be updated or deleted; corrections use compensating reversal or adjustment entries referencing `reverses_entry_id`.
  - Variance approvals and manual adjustments should enforce **non-self approval** (consistent with WH-02, WH-04, and WH-05).

---

## 9. Quantity & UOM Integrity Findings

- **Base UOM & Precision:** Established across WH-03, WH-04, and WH-05:
  - `base_uom IN ('unit', 'kg', 'litre')`
  - Quantities stored as `NUMERIC(14, 4)` and rounded to 4 decimal places (`roundQty`).
  - When `base_uom = 'unit'`, integer base quantities are enforced at the service layer.
- **UOM Conversion Ownership:** Owned by WH-03 `product_uoms` (`base_quantity_multiplier`). WH-05 snapshots `uom_multiplier_snapshot` and `placed_base_qty` on `putaway_placements`; WH-06 should operate canonically in `base_uom` (with optional UOM display/input conversion via WH-03).
- **Serial Constraints:** `track_serial = true` requires `base_uom = 'unit'` and `qty_base = 1` per serial number.
- **Negative Stock & Concurrency:** Preventing negative balances requires `FOR UPDATE` locking on the target balance row (or deterministic lock ordering by `(warehouse_id, client_id, product_id, location_id)` to prevent deadlocks) plus `CHECK` constraints on `inventory_balances`.

---

## 10. Module Boundary Map

*(Note: `docs/research/warehouse-operations-deep-dive-workbook.md` uses an older WH-06..WH-20 numbering from early discovery; the active implementation roadmap follows WH-01..WH-12 below.)*

| Module | Enters WH-06 | WH-06 Owns | WH-06 Must Not Own | Consumes WH-06 Output |
|---|---|---|---|---|
| **WH-04 Receiving** | Indirectly via WH-05 (`receipt_line_id` traceability) | — | GRN lifecycle, receiving counts | — |
| **WH-05 Putaway** | `putaway_placements` (`pending` → `posted`), `putaway_exceptions` (`escalated_to_wh06`) | Ledger posting, balance updates, exception reconciliation | Putaway task queue, operator claim, bin placement | WH-05 reads `wh06PostingStatus`, `wh06LedgerRefId`, `wh06ReconciliationRefId` |
| **WH-06 Inventory Control** | Putaway evidence, count sheets, adjustment requests | Immutable ledger, stock balances, stock states, cycle counts, adjustments, reservations API/primitives | Order picking waves, billing invoices | WH-07, WH-08, WH-09, WH-10, WH-12 |
| **WH-07 Replenishment & Internal Movement** | Internal bin-to-bin transfer / replenishment execution events | Ledger debit/credit movements & balance transfers | Replenishment rules, task scheduling | Queries WH-06 available & bin balances |
| **WH-08 Order & Fulfillment** | Stock reservation / release requests | Reservation/allocation ledger & `available` vs `reserved` calculation | Sales order lifecycle, customer SLA | Queries WH-06 `available` stock |
| **WH-09 Picking, Packing & Dispatch** | Pick confirmation, short-pick, dispatch deduction events | Ledger deduction & short-pick variance records | Pick wave execution, packing, carrier dispatch | Consumes WH-06 reserved stock |
| **WH-10 Returns & Reverse Logistics** | Return inspection disposition (restock vs quarantine/scrap) | Ledger restock/quarantine posting | RMA workflow, carrier return tracking | Queries/posts to WH-06 |
| **WH-12 Billing & Warehouse Finance** | — | Daily/periodic stock snapshots & movement event history | Rate cards, invoicing, tax calculation | Consumes WH-06 storage occupancy & movement events |

---

## 11. Confirmed Facts vs. Assumptions

- **Confirmed Facts (from repository inspection):**
  - Zero inventory/ledger/balance tables exist in `0001`–`0009`.
  - `putaway_placements` has `wh06_posting_status`, `wh06_posted_at`, `wh06_ledger_ref_id`, and an immutability trigger allowing `'pending' -> 'posted'`.
  - `putaway_tasks` has `trg_putaway_tasks_terminal_immutable` blocking `UPDATE` once `status IN ('completed', 'cancelled')`.
  - `inventory_controller` role already exists in `0005` and `roles.ts`.
  - All quantities use `NUMERIC(14, 4)` in `base_uom` (`unit`, `kg`, `litre`).
- **Assumptions (to confirm in M06-B01):**
  - WH-06 will use an append-only ledger + transactionally maintained balance projection rather than summing the full ledger on every read.
  - WH-06 will support both automatic posting of WH-05 placements (or controlled batch/on-demand posting) and manual recovery for failed/pending postings.

---

## 12. Domain Gaps and Risks

1. **Terminal Task Immutability vs. `wh06_reconciliation_ref_id`:** `trg_putaway_tasks_terminal_immutable` blocks updating `putaway_tasks` once `completed` or `cancelled`. If WH-06 needs to stamp `wh06_reconciliation_ref_id` on a terminal task, either WH-06 stores the link on its own reconciliation table or a narrow trigger exception (like `putaway_placements`) is required.
2. **Picking Rule Enforcement (`FIFO` / `FEFO` / `LIFO`):** WH-03 stores `picking_rule` on `products`, so WH-06 balances must preserve `received_at` / `lot` / `expiry_date` aging metadata for WH-08/WH-09 allocation.
3. **Concurrent Balance Contention:** High-frequency placements and future picks on popular SKUs/bins require deterministic row lock ordering to avoid PostgreSQL deadlocks.

---

## 13. Open Questions Requiring Product Owner Decisions

- **OQ-WH06-01 (Placement Posting Mode):** Should WH-05 placement posting into WH-06 happen automatically (synchronously or via outbox/worker) upon placement creation, or via an explicit/controlled WH-06 posting endpoint with retry?
- **OQ-WH06-02 (Negative Inventory Policy):** Should negative available or on-hand balances be strictly forbidden (`CHECK >= 0`) across all operations? (Recommended: strictly forbidden.)
- **OQ-WH06-03 (Variance & Adjustment Approval):** Should all manual inventory adjustments and cycle-count variances require non-self supervisor/controller approval, or allow auto-posting below a configurable threshold?
- **OQ-WH06-04 (Stock States in Phase 1):** Which stock statuses should WH-06 launch with (`available`, `quarantined`, `blocked`, `damaged`)?
- **OQ-WH06-05 (Cycle Count Scope):** Should M06 include full cycle-count workflows (count plans, blind counts, recount, variance approval) in Phase 1 or stage them?
- **OQ-WH06-06 (Reservation Ownership):** Should stock reservation/soft-allocation primitives live in WH-06 (exposed to WH-08/WH-09) or wait until WH-08?
- **OQ-WH06-07 (Reconciliation Link Ownership):** Should WH-06 reconciliation references live on WH-06's reconciliation table (referencing `putaway_exception_id`) without mutating terminal `putaway_tasks`?

---

## 14. Recommended Direction with Rationale

1. **Dual Ledger + Balance Model:** Maintain an immutable `inventory_ledger_entries` table as the financial-grade audit log and an `inventory_balances` table updated atomically in the same transaction for fast O(1) availability queries.
2. **Idempotent WH-05 Consumption:** Consume `putaway_placements` where `wh06_posting_status = 'pending'`, creating a ledger entry and updating `wh06_posting_status = 'posted'` atomically, with a recovery/retry path for any unposted placements.
3. **Strict Non-Negative & Non-Self Approval:** Enforce `qty >= 0` at the DB level and non-self approval on adjustments/cycle-count variances.
4. **Preserve Terminal Task Immutability:** Keep `putaway_tasks` immutable once terminal; link WH-06 reconciliations via `putaway_exception_id` / `putaway_task_id` on WH-06 tables.

---

## 15. Explicit Out-of-Scope Items for M06-A01

- Database schema DDL or migrations (`0010+`)
- Zod contracts in `packages/contracts/`
- Backend services, repositories, or REST endpoints
- Frontend screens or navigation changes
- Any modifications to closed modules WH-01 through WH-05
- M06-B01 workflow and business-rule sign-off

---

# Part II — M06-B01: Inventory Domain Workflows & Business Rules

**Checkpoint:** M06-B01 (Workflows & Business Rules — Proposed / Pending PO Decision Lock)  
**Next Checkpoint:** M06-B02 — Product Owner Decision Lock & Workflow Approval  
**Distinction:** Confirmed repository facts and approved upstream WH-01–WH-05 behavior are stated as established; all WH-06 rules and architecture choices below are **proposed** and subject to `OQ-WH06-01`–`07` Product Owner sign-off.

---

## 16. Workflow Overview

WH-06 converts immutable upstream physical execution evidence (primarily WH-05 `putaway_placements` and `escalated_to_wh06` exceptions) and internal inventory control actions (stock state transitions, cycle counts, adjustments, and reconciliations) into an **auditable, idempotent inventory ledger** and **queryable balance projection**.

```text
WH-05 Putaway Placement (wh06_posting_status = 'pending')
   │
   ▼  [Workflow A: Placement Posting]
WH-06 Ledger Entry + Balance Projection (+on_hand)
   │  └─ Location type = storage    ──► stock_state = 'available' (or 'quarantined' if quarantine bin)
   │  └─ Location type = quarantine ──► stock_state = 'quarantined'
   │
   ├──► [Workflow C: Stock State Transitions] (available ↔ quarantined ↔ blocked ↔ damaged)
   ├──► [Workflow D: Inventory Adjustment & Variance] (non-self approved +/- ledger entry)
   ├──► [Workflow E: Cycle Count] (blind/guided count → variance → approval → adjustment)
   └──► [Workflow H: Reconciliation & Recovery] (pending/failed posting, WH-05 shortfalls)
```

---

## 17. Actors & Role Matrix (Proposed)

Uses the 9 canonical roles in `packages/contracts/src/common/roles.ts` (no new roles introduced):

| Role | Read Balances & Ledger | Post WH-05 Placements | State Transitions | Initiate / Capture Cycle Count | Request Adjustment | Approve Adjustment / Variance / Reconcile |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| `warehouse_admin` | Yes | Yes | Yes | Yes | Yes | Yes (non-self) |
| `warehouse_manager` | Yes | Yes | Yes | Yes | Yes | Yes (non-self) |
| `inventory_controller` | Yes | Yes | Yes | Yes | Yes | Yes (non-self) |
| `operations_supervisor` | Yes | Yes | Yes | Yes | Yes | Yes (non-self) |
| `warehouse_owner` | Yes | No | No | No | No | Read-only / Escalation |
| `finance_manager` | Yes | No | No | No | No | Read-only (audit/value) |
| `receiving_operator` | Yes (scoped) | No (or via controlled trigger if `OQ-WH06-01` auto) | No | Capture only (if assigned) | No | No |
| `picking_operator` | Yes (scoped) | No | No | Capture only (if assigned) | No | No |
| `viewer` | Yes | No | No | No | No | No |

---

## 18. Detailed Workflow Specifications (A–H)

### Workflow A — WH-05 Placement Posting

- **Purpose and Trigger:** Consume immutable WH-05 `putaway_placements` where `wh06_posting_status = 'pending'` and post them into the WH-06 inventory ledger and balance projection. Triggered either automatically after placement creation or via controlled on-demand/batch posting (`OQ-WH06-01`).
- **Actor and Required Role:** System posting service (if automatic) or `inventory_controller` / `warehouse_manager` / `warehouse_admin` / `operations_supervisor` (if controlled/retry).
- **Preconditions:** Placement exists with `wh06_posting_status = 'pending'`; target `actual_location_id` is active and storable (`is_leaf_storable = true`); product is active; `(client_id, warehouse_id)` allocation is active.
- **Source Records:** `putaway_placements`, `putaway_placement_tracking`, `putaway_tasks`, `locations` (WH-01), `products` (WH-03).
- **Business Rules:**
  1. Select placements with `wh06_posting_status = 'pending'`, locking the placement row `FOR UPDATE`.
  2. Determine initial `stock_state` from destination `locations.location_type`: `quarantine` → `'quarantined'`; `storage` → `'available'` (subject to `OQ-WH06-04`).
  3. Create immutable ledger entry (`movement_type = 'putaway_receipt'`, `source_entity_type = 'putaway_placement'`, `source_entity_id = placement.id`) and upsert/increment `inventory_balances`.
  4. Update `putaway_placements`: set `wh06_posting_status = 'posted'`, `wh06_posted_at = NOW()`, `wh06_ledger_ref_id = ledgerEntry.id` — permitted by `trg_putaway_placements_immutable` without modifying placement quantities or bin.
- **State Transitions:** `putaway_placements.wh06_posting_status`: `pending → posted`.
- **Quantity Effects:** `+placed_base_qty` to `on_hand_qty_base` and `+placed_base_qty` to `available_qty_base` (if `available`) or `quarantined_qty_base` (if `quarantined`).
- **Idempotency & Concurrency:** Unique constraint on `(source_entity_type, source_entity_id)` for `'putaway_receipt'` + `FOR UPDATE` on the placement row prevents duplicate posting on concurrent retries.
- **Authorization & Warehouse Scope:** Scoped to `placement.warehouse_id`; cross-warehouse/cross-client posting rejected.
- **Audit Evidence:** Immutable ledger entry + `audit_logs` entry (`entity_type = 'inventory_ledger_entry'`).
- **Failure & Recovery:** If transaction fails before commit, `putaway_placements.wh06_posting_status` remains `'pending'` and is safely retried by the recovery workflow (Workflow H).
- **Downstream Effects:** Makes stock visible and `available` (when in picking-eligible storage) for WH-07/WH-08/WH-09.
- **Acceptance Criteria:** Re-posting an already-posted placement returns the existing ledger reference idempotently with zero balance change.

---

### Workflow B — Inventory Ledger and Balance Projection (Proposed Architecture)

- **Purpose and Trigger:** Maintain a financial-grade, append-only ledger (`inventory_ledger_entries`) paired with a transactionally synchronized balance projection (`inventory_balances`) for fast operational queries.
- **Actor and Required Role:** Internal WH-06 posting engine invoked by authorized WH-06 workflows (A, C, D, E, H).
- **Preconditions:** Validated source event with deterministic `idempotency_key` and non-zero base quantity delta (or state transfer).
- **Source Records:** Upstream WH-05 placements/exceptions, WH-06 adjustments, cycle-count variances, state transitions.
- **Business Rules:**
  1. **Why ledger:** Provides an immutable, tamper-evident audit trail (`INSERT`-only, DB trigger blocking `UPDATE`/`DELETE`) answering *how* and *why* stock reached its current state.
  2. **Why balance projection:** Avoids expensive `SUM()` scans across millions of ledger rows during picking, allocation, and UI lookups, while enabling `FOR UPDATE` row locking and `CHECK (qty >= 0)`.
  3. **Atomic coupling:** Every ledger `INSERT` and `inventory_balances` `UPSERT`/`UPDATE` executes inside a single PostgreSQL `SERIALIZABLE`/`READ COMMITTED` transaction with `FOR UPDATE` balance locking.
  4. **Reversals:** Errors are corrected only via compensating reversal entries (`reverses_ledger_entry_id`), never by mutating or deleting existing ledger rows.
- **State Transitions:** Ledger rows are terminal on creation; balance rows update `on_hand`, `available`, `quarantined`, `blocked`, `damaged` (and later `reserved`).
- **Quantity Effects:** Every signed `qty_delta_base` in the ledger equals the exact net change applied to the corresponding balance row.
- **Idempotency & Concurrency:** Unique `(warehouse_id, idempotency_key)` on ledger entries; deterministic lock ordering `(warehouse_id, client_id, product_id, location_id)` prevents deadlocks.
- **Authorization & Warehouse Scope:** No direct external mutation endpoint; only governed workflows can append ledger entries.
- **Audit Evidence:** Ledger row itself + `audit_logs` for administrative actions.
- **Failure & Recovery:** Transaction rollback leaves both ledger and balance untouched; projection rebuild/reconciliation compares `SUM(ledger)` vs `inventory_balances`.
- **Downstream Effects:** Authoritative source for all stock queries and WH-12 storage/handling billing events.
- **Acceptance Criteria:** `SUM(ledger deltas)` for any `(warehouse, client, product, location, tracking, state)` equals `inventory_balances` at all times.

---

### Workflow C — Stock State and Availability

- **Purpose and Trigger:** Transition posted stock between `available`, `quarantined`, `blocked`, and `damaged` (`OQ-WH06-04`) to reflect physical condition or operational hold without losing total on-hand traceability.
- **Actor and Required Role:** `inventory_controller`, `warehouse_manager`, `warehouse_admin`, `operations_supervisor`.
- **Preconditions:** Source balance exists in the origin state with `qty >= transition_qty`; no active reservation (`reserved_qty`) is violated.
- **Source Records:** `inventory_balances`, `locations`, `products`.
- **Business Rules:**
  1. `available`: Physically sound, posted stock eligible for future WH-08/09 allocation (when on `is_picking_eligible = true` location).
  2. `quarantined`: Held for QA/inspection, expiry review, or WH-05 exception quarantine; non-pickable.
  3. `blocked`: Administratively frozen (recall, client hold, cycle-count freeze); non-pickable.
  4. `damaged`: Physically damaged stock awaiting write-off/return; non-pickable.
  5. State transitions record paired ledger movement (`state_transfer`: `-qty` from old state, `+qty` to new state) — total `on_hand` is unchanged; `available` changes accordingly.
  6. Optional supervisor approval if transitioning out of `quarantined` or `damaged` back to `available` (configurable/recommended).
- **State Transitions:** `available ↔ quarantined`, `available ↔ blocked`, `available → damaged`, `quarantined → blocked | damaged | available`, `blocked → available | quarantined | damaged`.
- **Quantity Effects:** Net `on_hand_qty_base` change = `0`; origin state bucket `-qty`, target state bucket `+qty`.
- **Idempotency & Concurrency:** `idempotency_key` + `FOR UPDATE` on origin and target balance rows; rejects if origin bucket `< qty`.
- **Authorization & Warehouse Scope:** `WH06_MANAGE_ROLES` / `inventory_controller` scoped to `warehouse_id`.
- **Audit Evidence:** Paired ledger entries + `audit_logs` with mandatory `reason`.
- **Failure & Recovery:** Rollback on insufficient origin quantity or lock conflict (`409 CONFLICT`).
- **Downstream Effects:** Immediately updates `available` stock visible to WH-08/WH-09.
- **Acceptance Criteria:** Transitioning `5` units from `available` to `quarantined` preserves `on_hand` and reduces `available` by `5`.

---

### Workflow D — Inventory Adjustment and Variance

- **Purpose and Trigger:** Apply controlled positive (`+`) or negative (`-`) stock corrections resulting from cycle-count variances, WH-05 escalated shortfalls, or physical discoveries.
- **Actor and Required Role:** Requestor: `inventory_controller`, `operations_supervisor`, `warehouse_manager`, `warehouse_admin`. Approver: distinct user with `WH06_APPROVE_ROLES` (`OQ-WH06-03`).
- **Preconditions:** Reason code provided; supporting evidence/reference (`cycle_count_id`, `putaway_exception_id`, or `reason` text); target balance exists (for negative adjustment).
- **Source Records:** Adjustment request, optional `putaway_exceptions` or `cycle_count_lines`, `inventory_balances`.
- **Business Rules:**
  1. Physical count evidence alone does **not** mutate inventory balances; it creates a pending adjustment/variance record.
  2. **Non-self approval:** `approved_by <> requested_by` (consistent with WH-02, WH-04, WH-05; threshold alternatives evaluated in `OQ-WH06-03`).
  3. **Negative inventory check (`OQ-WH06-02`):** A negative adjustment that would reduce `balance < 0` or violate `reserved_qty` is rejected (`409 CONFLICT`).
  4. Upon approval, WH-06 posts an immutable `adjustment` ledger entry and updates `inventory_balances`.
  5. Silent balance edits (`UPDATE inventory_balances` without a ledger entry) are prohibited.
- **State Transitions:** Adjustment request: `draft/pending_approval → approved (posted) | rejected | cancelled`.
- **Quantity Effects:** `+qty` or `-qty` on `on_hand_qty_base` and the targeted `stock_state` bucket.
- **Idempotency & Concurrency:** Approval is idempotent; `FOR UPDATE` on balance row during approval posting.
- **Authorization & Warehouse Scope:** Warehouse-scoped; non-self approval enforced in DB constraint + service.
- **Audit Evidence:** Adjustment record, immutable ledger entry, `audit_logs` with `reason_code`, `requested_by`, `approved_by`.
- **Failure & Recovery:** If stock changed between request and approval causing negative balance, approval fails cleanly with `409 CONFLICT` and remains unposted.
- **Downstream Effects:** Updates available/on-hand stock; if linked to a WH-05 escalated exception, marks WH-06 reconciliation complete.
- **Acceptance Criteria:** Self-approval is rejected (`403`/`409`); negative-resulting adjustments are blocked; approved adjustments create traceable ledger entries.

---

### Workflow E — Cycle Count (Phase 1 vs. Deferred)

- **Purpose and Trigger:** Verify physical bin quantities against system `inventory_balances` via scheduled or ad-hoc counts.
- **Actor and Required Role:** Initiator/Reviewer: `inventory_controller`, `operations_supervisor`, `warehouse_manager`, `warehouse_admin`. Counter: `receiving_operator`, `picking_operator`, `inventory_controller`.
- **Preconditions:** Target warehouse, locations, and/or SKUs are active.
- **Business Rules:**
  1. **Phase 1 Scope (`OQ-WH06-05`):** Ad-hoc / targeted cycle-count sheets by warehouse + location(s) or SKU(s); blind counting by default (system `expected_qty_base` hidden from counter during capture, matching WH-04 blind-receiving pattern); variance calculation (`counted_qty - system_qty_snapshot`); recount option; non-self supervisor approval that generates Workflow D adjustment postings.
  2. **Deferred Scope:** Automated ABC velocity scheduling, RF/mobile wave routing, dynamic location freeze policies.
- **State Transitions:** `draft → in_progress → pending_review → completed | cancelled` (with optional `recount_requested`).
- **Quantity Effects:** Zero balance change during `draft`/`in_progress`/`pending_review`; balance changes occur **only** when variances are approved and posted via Workflow D.
- **Idempotency & Concurrency:** Count submission uses `version` / `idempotency_key`; approval locks target balance rows `FOR UPDATE`.
- **Authorization & Warehouse Scope:** Warehouse-scoped; blind count visibility controlled by role (`WH06_BLIND_OVERRIDE_ROLES`).
- **Audit Evidence:** Immutable count lines (`system_qty_snapshot`, `counted_qty_base`, `variance_qty_base`), approver, and linked adjustment ledger entries.
- **Failure & Recovery:** Unapproved counts can be recounted or cancelled without affecting ledger balances.
- **Downstream Effects:** Produces approved adjustments and accuracy metrics.
- **Acceptance Criteria:** Blind counter cannot see `system_qty_snapshot`; zero-variance lines close without ledger entries; non-zero variances require non-self approval before posting.

---

### Workflow F — Inventory Identity and Traceability

- **Mandatory Dimensions:** `warehouse_id`, `client_id`, `product_id`, `location_id` (`is_leaf_storable = true`), `base_uom` (`unit | kg | litre`), `stock_state` (`available | quarantined | blocked | damaged`).
- **Conditional Dimensions (driven by WH-03 `products` flags):**
  - `batch_number`: Mandatory if `track_batch = true`; `NULL` otherwise.
  - `serial_number`: Mandatory if `track_serial = true` (and `base_uom = 'unit'`, `qty_base = 1`); `NULL` otherwise.
  - `expiry_date`: Mandatory if `track_expiry = true`; `NULL` otherwise.
- **Preserved WH-03 Rules:** `base_uom` and `product_uoms.base_quantity_multiplier` remain owned by WH-03; all WH-06 ledger and balance quantities are stored in `base_uom` at `NUMERIC(14, 4)`.

---

### Workflow G — Reservation and Availability Boundary (WH-06 vs. WH-08)

- **Proposed Boundary (`OQ-WH06-06`):**
  - **WH-06 owns:** `on_hand_qty_base`, `stock_state` buckets (`available`, `quarantined`, `blocked`, `damaged`), and the availability query contract (`available_qty_base = available_bucket - reserved_qty_base`).
  - **WH-08 (Order & Fulfillment) owns:** Sales orders, allocation rules (`FIFO`/`FEFO`/`LIFO`), and when reservations are created/released.
  - **WH-09 (Picking & Dispatch) owns:** Pick execution and dispatch deduction.
  - **Phase 1 Recommendation:** WH-06 includes `reserved_qty_base` (default `0`, `CHECK >= 0`, `reserved_qty_base <= available_bucket`) on `inventory_balances` as a clean integration seam, while **deferring** reservation/allocation endpoints and workflows to WH-08.

---

### Workflow H — Reconciliation and Recovery

- **Scenarios Covered:**
  1. **Pending / Failed WH-05 Placement Posting:** Query `putaway_placements WHERE wh06_posting_status = 'pending'` and execute Workflow A idempotently.
  2. **Missing / Duplicate Source References:** Unique index on `(source_entity_type, source_entity_id)` rejects duplicate posting and returns existing ledger reference.
  3. **Ledger vs. Balance Projection Mismatch:** Diagnostic reconciliation check comparing `SUM(ledger)` against `inventory_balances` per `(warehouse, client, product, location, tracking, state)`.
  4. **WH-05 Escalated Shortfalls (`escalated_to_wh06`):** Inventory controller reviews `putaway_exceptions` with `resolution_status = 'escalated_to_wh06'` and posts a WH-06 reconciliation record (`wh06_reconciliations`) referencing `putaway_exception_id` and `putaway_task_id` — **never mutating terminal `putaway_tasks`** (`OQ-WH06-07`), and **never** marking a shortfall reconciled before the WH-06 reconciliation/adjustment event is approved and posted.

---

## 19. State-Transition & Quantity-Effect Matrices

### Stock State Transitions
| From | To | Trigger | Approval | Ledger Effect |
|---|---|---|---|---|
| *(WH-05 Placement)* | `available` | Placement in `storage` bin | No (placement evidence) | `+qty` on-hand & `available` |
| *(WH-05 Placement)* | `quarantined` | Placement in `quarantine` bin | No (placement evidence) | `+qty` on-hand & `quarantined` |
| `available` | `quarantined` / `blocked` / `damaged` | Controller state change | No | `-qty` `available`, `+qty` target |
| `quarantined` / `blocked` | `available` | QA / supervisor release | Recommended (non-self if from quarantine) | `-qty` source, `+qty` `available` |
| Any non-reserved | `+/-` adjustment | Approved Workflow D / E | Yes (non-self) | `+/-qty` on-hand & target state |

---

## 20. Idempotency, Concurrency, Authorization & Audit Rules

- **Idempotency:** All posting, state-transition, adjustment, and reconciliation mutations require or support `idempotency_key` scoped by `warehouse_id`, plus source-entity uniqueness (`source_entity_type`, `source_entity_id`) for WH-05 placement consumption.
- **Concurrency:** Balance updates lock rows `FOR UPDATE` in deterministic key order; optimistic `version` checks guard mutable workflow headers (cycle counts, adjustment requests).
- **Authorization & Warehouse Scope:** Every endpoint enforces `requireRole(...)` + server-side `assertWarehouseScope(principal, warehouseId)` and composite `(client_id, warehouse_id)` / `(product_id, client_id)` / `(location_id, warehouse_id)` checks.
- **Audit:** Immutable ledger entries + `audit_logs` for all state changes, counts, approvals, and reconciliations.

---

## 21. Domain Invariants (Proposed)

1. **No Silent Balance Edits:** `inventory_balances` may only change atomically alongside an immutable `inventory_ledger_entries` row.
2. **Traceable & Idempotent Sources:** Every ledger entry references a source transaction/action and enforces idempotency.
3. **No Duplicate Stock:** Duplicate consumption of the same `putaway_placement_id` is impossible.
4. **Ledger-Balance Parity:** `inventory_balances` must equal the sum of `inventory_ledger_entries` for every identity tuple.
5. **WH-05 Separation:** WH-05 physical placement does not create available stock until WH-06 posts it.
6. **WH-03 Tracking Parity:** Serial items always have `base_uom = 'unit'` and `qty_base = 1`; batch/expiry items require their respective attributes.
7. **Strict Ownership Isolation:** Warehouse and client boundaries cannot be crossed.
8. **Authoritative RBAC:** Unauthorized roles cannot post, transition, or approve inventory.
9. **Non-Negative Stock *(pending `OQ-WH06-02`)*:** `on_hand`, `available`, and state buckets cannot go below `0`.
10. **Non-Self Approval *(pending `OQ-WH06-03`)*:** Requestor/counter cannot approve their own adjustment or variance.
11. **Upstream Immutability *(pending `OQ-WH06-07`)*:** WH-06 reconciliations must not mutate terminal `putaway_tasks` or completed WH-04 `receipts`.

---

## 22. Product Owner Decision Register (`OQ-WH06-01` – `OQ-WH06-07`)

| ID | Decision Question | Options | Recommended Option & Rationale | Consequences & Audit/Safety | Module Dependencies | Status |
|---|---|---|---|---|---|---|
| **OQ-WH06-01** | **Placement Posting Mode:** How should WH-05 placements post to WH-06? | **A:** Automatic synchronous/transactional posting on placement + WH-06 retry/recovery.<br>**B:** Explicit controlled/on-demand posting in WH-06 only. | **Option A (Automatic + Recovery):** Eliminates manual double-handling for normal putaway while preserving `pending → posted` recovery if downstream fails. *(Alt: Option B if PO wants manual controller gate.)* | **A:** Immediate stock availability after putaway; keeps `wh06_posting_status` audit boundary.<br>**B:** Adds operational step before stock is pickable. | WH-05, WH-07, WH-08 | `approved` |
| **OQ-WH06-02** | **Negative Inventory Policy:** Should negative balances be strictly forbidden? | **A:** Strictly forbidden (`CHECK >= 0`) across all operations.<br>**B:** Allow temporary negative balances with backorder reconciliation. | **Option A (Strictly Forbidden):** Prevents phantom stock, enforces physical-truth integrity, and avoids silent ledger corruption. | Guarantees `on_hand >= 0` and `available >= 0` at DB level; blocks bad negative adjustments early. | WH-08, WH-09 | `approved` |
| **OQ-WH06-03** | **Adjustment & Variance Approval:** Non-self approval vs. thresholds? | **A:** All adjustments/variances require non-self approval.<br>**B:** Auto-post below threshold, non-self approval above threshold. | **Option A (Strict Non-Self Approval in Phase 1):** Simpler, zero fraud/error loophole, consistent with WH-02/04/05. | Every manual stock change has two-person accountability in `audit_logs`. | WH-12 (Billing/Audit) | `approved` |
| **OQ-WH06-04** | **Phase 1 Stock States:** Which stock states are included? | **A:** `available`, `quarantined`, `blocked`, `damaged`.<br>**B:** `available` and `blocked` only. | **Option A (4 Core States):** Directly matches WH-01 `quarantine` locations and WH-05 `damaged_in_staging` / quarantine flows. | Clear separation of physical condition (`damaged`) vs operational hold (`quarantined`, `blocked`). | WH-07, WH-08, WH-10 | `approved` |
| **OQ-WH06-05** | **Cycle Count Scope in Phase 1:** | **A:** Targeted/ad-hoc blind cycle counts + recount + variance approval.<br>**B:** Defer all cycle counting to a later phase. | **Option A (Targeted Phase 1 Cycle Counts):** Essential for an Inventory Control module; automated ABC scheduling deferred. | Enables physical-vs-system audit immediately without overbuilding scheduling. | WH-07, WH-09 | `approved` |
| **OQ-WH06-06** | **Reservation Ownership (WH-06 vs. WH-08):** | **A:** Keep `reserved_qty_base` column/invariant in WH-06 (`0` in Phase 1), defer reservation APIs to WH-08.<br>**B:** Build full reservation APIs inside WH-06 now. | **Option A (Schema Seam Only, Defer APIs to WH-08):** Keeps WH-06 focused on ledger/balances/counts without inventing WH-08 order semantics prematurely. | Clean `available = available_bucket - reserved` formula ready for WH-08. | WH-08, WH-09 | `approved` |
| **OQ-WH06-07** | **WH-05 Reconciliation Reference Ownership:** | **A:** Store reconciliation records in WH-06 (`wh06_reconciliations` referencing `putaway_exception_id`) without mutating terminal `putaway_tasks`.<br>**B:** Relax `trg_putaway_tasks_terminal_immutable` to stamp `wh06_reconciliation_ref_id`. | **Option A (WH-06 Owned Reconciliation):** Preserves closed WH-05 terminal task immutability while providing full bidirectional traceability. | Zero risk of weakening WH-05 immutability triggers. | WH-05 (closed) | `approved` |

---

## 23. Recommended Phase 1 Scope vs. Deferred Scope

- **Recommended Phase 1 Scope:**
  - Immutable `inventory_ledger_entries` + synchronized `inventory_balances` (`available`, `quarantined`, `blocked`, `damaged` + `reserved_qty_base = 0` seam)
  - WH-05 placement posting & pending/failed placement recovery
  - Stock state transitions (`available ↔ quarantined ↔ blocked ↔ damaged`)
  - Manual inventory adjustments with non-self approval
  - Targeted blind cycle counts with recount & variance approval
  - WH-05 escalated shortfall reconciliation (`wh06_reconciliations`)
  - Operational queries: stock by warehouse/client/product/location, batch/serial/expiry stock, ledger movement history, pending WH-05 postings & discrepancies
- **Deferred Scope:**
  - Order reservations/allocations & wave picking (`WH-08` / `WH-09`)
  - Automated replenishment triggers & bin-to-bin moves (`WH-07`)
  - Automated ABC cycle-count scheduling & RF wave optimization
  - Financial valuation/costing & storage/handling invoicing (`WH-12`)

---

## 24. Acceptance Criteria for Next Schema Phase (`M06-C01`)

1. All `OQ-WH06-01`–`07` decisions are locked by the Product Owner in `M06-B02`.
2. Schema design (`M06-C01`) maps every approved workflow (A–H) to normalized PostgreSQL tables, composite FKs to WH-01/02/03/05, `CHECK` constraints, partial/unique idempotency indexes, and immutability triggers without modifying closed WH-04/WH-05 behavior.

---

# Part III — M06-B02: Product Owner Decision-Lock Gate (Approved `2026-11-26`)

**Checkpoint:** M06-B02 — Product Owner Decision Lock & Workflow Approval (`approved` via explicit PO direction `"approve all"` on `2026-11-26`)  
**M06-C01 Unblocked?** **Yes** — All seven decisions (`OQ-WH06-01`–`07`) and Workflows A–H are locked and approved as the baseline for `M06-C01`.

## 25. Locked Product Owner Determinations (`2026-11-26`)

1. **`OQ-WH06-01` — Placement Posting Mode (`approved` — Option A):** Automatic synchronous/transactional posting on placement + WH-06 `pending → posted` retry/recovery.
2. **`OQ-WH06-02` — Strict Non-Negative Inventory Policy (`approved` — Option A):** Negative inventory is strictly forbidden (`CHECK >= 0`); zero overrides permitted.
3. **`OQ-WH06-03` — Adjustment & Variance Approval (`approved` — Option A):** Strict non-self approval (`approved_by <> requested_by`) for all Phase 1 adjustments and cycle-count variances; no threshold auto-posting.
4. **`OQ-WH06-04` — Phase 1 Stock States (`approved` — Option A):** `{ available, quarantined, blocked, damaged }`.
5. **`OQ-WH06-05` — Cycle Count Scope in Phase 1 (`approved` — Option A):** Targeted blind cycle counts with recount and non-self variance approval in Phase 1; ABC scheduling and RF-wave counting deferred.
6. **`OQ-WH06-06` — Reservation Ownership with WH-08 (`approved` — Option A):** Retain `reserved_qty_base = 0` schema seam in WH-06; defer reservation/allocation APIs and workflows to WH-08.
7. **`OQ-WH06-07` — Reconciliation Reference Ownership (`approved` — Option A):** WH-06-owned reconciliation records (`wh06_reconciliations` referencing `putaway_exception_id` / `putaway_task_id`); terminal `putaway_tasks` remain immutable.

## 26. Workflow & Proposal Approval Status

- **Workflows A–H:** **Approved** and consistent with `OQ-WH06-01`–`07`.
- **Dual Ledger + Balance Projection Architecture:** **Approved** as the baseline for `M06-C01`.
- **WH-04 & WH-05 Immutability Boundaries:** Confirmed intact.

---

# Part IV — M06-C01: Inventory Schema & Data Model Design

**Checkpoint:** M06-C01 — Inventory Schema & Data Model Design (Ready for Review)  
**Next Checkpoint:** M06-C02 — Constraints, Indexes & Integrity Rules  
**Scope:** Migration-ready PostgreSQL 16+ schema design only. No SQL migrations, backend code, contracts, or frontend code are implemented in this step.

---

## 27. Table Inventory & Ownership

All 7 tables below are owned by **WH-06 (`0010_wh06_inventory_control.sql` target)**:

| # | Table | Role | Mutability |
|---|---|---|---|
| 1 | `inventory_balances` | Transactional stock balance projection by identity & `stock_state` | Mutable only atomically with `inventory_ledger_entries` (`FOR UPDATE` locked) |
| 2 | `inventory_ledger_entries` | Append-only immutable movement & stock-state ledger | Strictly immutable (`INSERT`-only; trigger blocks `UPDATE`/`DELETE`) |
| 3 | `wh06_reconciliations` | WH-06-owned reconciliation records for WH-05 placements & escalated exceptions | Terminal once `status = 'posted'` |
| 4 | `inventory_adjustments` | Adjustment requests, non-self approvals, and links to posted ledger entries | Terminal once `approved`/`rejected`/`cancelled` |
| 5 | `cycle_count_sessions` | Targeted blind cycle-count headers | Terminal once `completed`/`cancelled` |
| 6 | `cycle_count_lines` | System snapshot, blind/recount captures, variance, and adjustment link | Terminal once session `completed`/`cancelled` |
| 7 | `wh06_posting_failures` | Recoverable error log for failed WH-05 placement postings (`OQ-WH06-01`) | Mutable retry state until `'resolved'` |

---

## 28. Detailed Table-by-Table Schema

### 28.1 `inventory_balances`
- `id UUID PRIMARY KEY`
- `warehouse_id UUID NOT NULL`
- `client_id UUID NOT NULL`
- `product_id UUID NOT NULL`
- `location_id UUID NOT NULL`
- `base_uom VARCHAR(16) NOT NULL` (`CHECK IN ('unit', 'kg', 'litre')`)
- `stock_state VARCHAR(16) NOT NULL` (`CHECK IN ('available', 'quarantined', 'blocked', 'damaged')` — `OQ-WH06-04`)
- `batch_number VARCHAR(100)` (nullable)
- `serial_number VARCHAR(128)` (nullable)
- `expiry_date DATE` (nullable)
- `on_hand_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0` (`CHECK (on_hand_qty_base >= 0)` — `OQ-WH06-02`)
- `reserved_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0` (`CHECK (reserved_qty_base >= 0 AND reserved_qty_base <= on_hand_qty_base)` — `OQ-WH06-06`)
- `first_received_at TIMESTAMPTZ` (preserved for `FIFO`/`FEFO`/`LIFO` aging)
- `last_movement_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `version INTEGER NOT NULL DEFAULT 1`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- **FKs:** `(client_id, warehouse_id) → client_warehouse_allocations`, `(product_id, client_id) → products`, `(location_id, warehouse_id) → locations`.
- **Checks:** `chk_inv_bal_serial_qty`: `serial_number IS NULL OR on_hand_qty_base IN (0, 1)`.
- **Uniqueness:** Unique index `uq_inv_balance_identity` on `(warehouse_id, client_id, product_id, location_id, stock_state, COALESCE(batch_number, ''), COALESCE(serial_number, ''), COALESCE(expiry_date, DATE '9999-12-31'))`.

### 28.2 `inventory_ledger_entries`
- `id UUID PRIMARY KEY`
- `entry_number VARCHAR(48) NOT NULL` (`UNIQUE (warehouse_id, entry_number)`)
- `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `location_id UUID NOT NULL`
- `balance_id UUID NOT NULL REFERENCES inventory_balances(id) ON DELETE RESTRICT`
- `base_uom VARCHAR(16) NOT NULL`, `stock_state VARCHAR(16) NOT NULL`
- `batch_number VARCHAR(100)`, `serial_number VARCHAR(128)`, `expiry_date DATE`
- `movement_type VARCHAR(32) NOT NULL` (`'putaway_receipt' | 'state_transfer_out' | 'state_transfer_in' | 'adjustment_in' | 'adjustment_out' | 'cycle_count_variance_in' | 'cycle_count_variance_out' | 'reconciliation_adjustment' | 'reversal'`)
- `qty_delta_base NUMERIC(14, 4) NOT NULL` (`CHECK (qty_delta_base <> 0)`)
- `balance_after_base NUMERIC(14, 4) NOT NULL` (`CHECK (balance_after_base >= 0)`)
- `source_module VARCHAR(16) NOT NULL`, `source_entity_type VARCHAR(48) NOT NULL`, `source_entity_id UUID NOT NULL`
- `reverses_entry_id UUID REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT`
- `transfer_group_id UUID` (links paired `state_transfer_out` + `state_transfer_in`)
- `reason_code VARCHAR(48)`, `reason_notes TEXT`
- `idempotency_key VARCHAR(128)`
- `actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `actor_role VARCHAR(48) NOT NULL`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- **Immutability:** Trigger `trg_inv_ledger_immutable` blocks `UPDATE` and `DELETE`.

### 28.3 `wh06_reconciliations`
- `id UUID PRIMARY KEY`
- `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`
- `putaway_task_id UUID REFERENCES putaway_tasks(id) ON DELETE RESTRICT`
- `putaway_exception_id UUID REFERENCES putaway_exceptions(id) ON DELETE RESTRICT`
- `putaway_placement_id UUID REFERENCES putaway_placements(id) ON DELETE RESTRICT`
- `receipt_line_id UUID REFERENCES receipt_lines(id) ON DELETE RESTRICT`
- `reconciliation_type VARCHAR(32) NOT NULL` (`'shortfall_writeoff' | 'damaged_writeoff' | 'placement_recovery' | 'manual_reconciliation'`)
- `status VARCHAR(24) NOT NULL DEFAULT 'pending'` (`'pending' | 'posted' | 'failed'`)
- `affected_qty_base NUMERIC(14, 4) NOT NULL` (`CHECK (affected_qty_base > 0)`)
- `ledger_entry_id UUID REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT`
- `resolution_notes TEXT NOT NULL`
- `idempotency_key VARCHAR(128)`
- `reconciled_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
- `reconciled_at TIMESTAMPTZ`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`

### 28.4 `inventory_adjustments`
- `id UUID PRIMARY KEY`, `adjustment_number VARCHAR(48) NOT NULL` (`UNIQUE (warehouse_id, adjustment_number)`)
- `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `location_id UUID NOT NULL`
- `stock_state VARCHAR(16) NOT NULL` (`'available' | 'quarantined' | 'blocked' | 'damaged'`)
- `batch_number VARCHAR(100)`, `serial_number VARCHAR(128)`, `expiry_date DATE`
- `direction VARCHAR(16) NOT NULL` (`'increase' | 'decrease'`)
- `qty_base NUMERIC(14, 4) NOT NULL` (`CHECK (qty_base > 0)`)
- `reason_code VARCHAR(48) NOT NULL`, `reason_notes TEXT NOT NULL`
- `source_cycle_count_line_id UUID` (FK added after `cycle_count_lines`), `source_putaway_exception_id UUID REFERENCES putaway_exceptions(id) ON DELETE RESTRICT`
- `status VARCHAR(24) NOT NULL DEFAULT 'pending_approval'` (`'pending_approval' | 'approved' | 'rejected' | 'cancelled'`)
- `ledger_entry_id UUID REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT`
- `requested_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `requested_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `approved_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `approved_at TIMESTAMPTZ`, `rejection_reason TEXT`
- `idempotency_key VARCHAR(128)`, `version INTEGER NOT NULL DEFAULT 1`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`
- **Checks:** `approved_by IS NULL OR approved_by <> requested_by` (`OQ-WH06-03`); `status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND ledger_entry_id IS NOT NULL)`.

### 28.5 `cycle_count_sessions` & 28.6 `cycle_count_lines`
- `cycle_count_sessions`: `id`, `count_number`, `warehouse_id`, `client_id` (nullable), `scope_type` (`'location' | 'product' | 'mixed'`), `is_blind BOOLEAN NOT NULL DEFAULT true`, `status` (`'draft' | 'in_progress' | 'pending_review' | 'completed' | 'cancelled'`), `assigned_to UUID REFERENCES users(id)`, `created_by UUID NOT NULL REFERENCES users(id)`, `approved_by UUID REFERENCES users(id)`, `approved_at TIMESTAMPTZ`, `cancel_reason TEXT`, `version INTEGER NOT NULL DEFAULT 1`, `created_at`, `updated_at`.
- `cycle_count_lines`: `id`, `session_id UUID NOT NULL REFERENCES cycle_count_sessions(id) ON DELETE CASCADE`, `warehouse_id`, `client_id`, `product_id`, `location_id`, `stock_state`, `batch_number`, `serial_number`, `expiry_date`, `system_qty_snapshot NUMERIC(14,4) NOT NULL`, `counted_qty_base NUMERIC(14,4)`, `recount_qty_base NUMERIC(14,4)`, `final_counted_qty_base NUMERIC(14,4)`, `variance_qty_base NUMERIC(14,4)`, `line_status` (`'pending' | 'counted' | 'recount_requested' | 'approved' | 'rejected'`), `adjustment_id UUID REFERENCES inventory_adjustments(id) ON DELETE RESTRICT`, `counted_by UUID REFERENCES users(id)`, `counted_at TIMESTAMPTZ`, `reviewed_by UUID REFERENCES users(id)`, `reviewed_at TIMESTAMPTZ`.

### 28.7 `wh06_posting_failures`
- `id UUID PRIMARY KEY`, `placement_id UUID NOT NULL UNIQUE REFERENCES putaway_placements(id) ON DELETE RESTRICT`, `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`, `attempt_count INTEGER NOT NULL DEFAULT 1`, `last_error TEXT NOT NULL`, `status VARCHAR(24) NOT NULL DEFAULT 'pending_retry'` (`'pending_retry' | 'resolved'`), `last_attempt_at TIMESTAMPTZ NOT NULL`, `resolved_at TIMESTAMPTZ`.

---

## 29. Entity Relationship Diagram

```mermaid
erDiagram
    inventory_balances ||--o{ inventory_ledger_entries : "balance_id"
    inventory_ledger_entries ||--o| inventory_ledger_entries : "reverses_entry_id"
    putaway_placements ||--o| inventory_ledger_entries : "wh06_ledger_ref_id"
    putaway_placements ||--o| wh06_posting_failures : "placement_id"
    putaway_exceptions ||--o{ wh06_reconciliations : "putaway_exception_id"
    inventory_adjustments ||--o| inventory_ledger_entries : "ledger_entry_id"
    cycle_count_sessions ||--|{ cycle_count_lines : "session_id"
    cycle_count_lines ||--o| inventory_adjustments : "adjustment_id"
```

---

## 30. Transaction Model, Indexes & Migration Ordering

1. **Ledger-to-Balance Atomicity:** Every movement acquires `FOR UPDATE` on `inventory_balances` (ordered deterministically by `(warehouse_id, client_id, product_id, location_id, stock_state)`), verifies `on_hand_qty_base + delta >= reserved_qty_base` and `>= 0`, inserts into `inventory_ledger_entries`, and updates `inventory_balances` in the same transaction.
2. **WH-05 Posting & Recovery:** Placement posting locks `putaway_placements` `FOR UPDATE`, inserts the `'putaway_receipt'` ledger entry (guarded by `uq_inv_ledger_source_putaway`), updates `inventory_balances`, and stamps `wh06_posting_status = 'posted'`, `wh06_posted_at`, `wh06_ledger_ref_id`. Any failure logs into `wh06_posting_failures` without blocking physical placement evidence if handled via recovery.
3. **Key Indexes:** `uq_inv_balance_identity`, `idx_inv_bal_wh_client_sku (warehouse_id, client_id, product_id)`, `idx_inv_bal_location (warehouse_id, location_id)`, `idx_inv_bal_expiry (warehouse_id, expiry_date) WHERE expiry_date IS NOT NULL`, `uq_inv_ledger_source_putaway`, `uq_inv_ledger_idempotency`, `idx_inv_ledger_wh_created (warehouse_id, created_at DESC)`, `idx_wh06_recon_exception (putaway_exception_id)`, `idx_inv_adj_wh_status (warehouse_id, status)`, `idx_cc_sessions_wh_status (warehouse_id, status)`.
4. **Migration Ordering (`0010_wh06_inventory_control.sql`):**
   1. `inventory_balances` → 2. `inventory_ledger_entries` → 3. `wh06_reconciliations` → 4. `cycle_count_sessions` → 5. `inventory_adjustments` → 6. `cycle_count_lines` (+ circular FK from `inventory_adjustments.source_cycle_count_line_id` via `ALTER TABLE`) → 7. `wh06_posting_failures` → 8. Indexes & immutability triggers.
5. **Open Technical Question (for `M06-C02`):** Confirm whether `serial_number` uniqueness across active on-hand balances (`WHERE serial_number IS NOT NULL AND on_hand_qty_base > 0`) should be enforced via a partial unique index `(client_id, product_id, serial_number)` to prevent the same serial existing in two bins simultaneously. *(Recommended: Yes.)*
6. **OQ Compliance Confirmation:** All seven approved decisions (`OQ-WH06-01`–`07`) remain strictly satisfied without mutating closed WH-04/WH-05 records or adding WH-08 reservation workflows.

---

# Part V — M06-C02: Constraints, Indexes & Integrity Rules

**Checkpoint:** M06-C02 — Constraints, Indexes & Integrity Rules (Ready for Review)  
**Next Checkpoint:** M06-C03 — Schema Consolidation & Migration Approval Readiness  
**Scope:** Database integrity specification only. No migrations or application code are implemented in this step.

---

## 31. Constraint Register

### PostgreSQL-Enforced Constraints (`0010_wh06_inventory_control.sql`)

| Table | Constraint / Trigger | Type | Definition / Rule |
|---|---|---|---|
| `inventory_balances` | `fk_inv_bal_allocation` | `FOREIGN KEY` | `(client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT` |
| `inventory_balances` | `fk_inv_bal_product` | `FOREIGN KEY` | `(product_id, client_id) REFERENCES products(id, client_id) ON DELETE RESTRICT` |
| `inventory_balances` | `fk_inv_bal_location` | `FOREIGN KEY` | `(location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT` |
| `inventory_balances` | `chk_inv_bal_uom` | `CHECK` | `base_uom IN ('unit', 'kg', 'litre')` |
| `inventory_balances` | `chk_inv_bal_state` | `CHECK` | `stock_state IN ('available', 'quarantined', 'blocked', 'damaged')` |
| `inventory_balances` | `chk_inv_bal_non_neg` | `CHECK` | `on_hand_qty_base >= 0 AND reserved_qty_base >= 0 AND reserved_qty_base <= on_hand_qty_base` (`OQ-WH06-02`, `OQ-WH06-06`) |
| `inventory_balances` | `chk_inv_bal_serial_qty` | `CHECK` | `serial_number IS NULL OR on_hand_qty_base IN (0, 1)` |
| `inventory_ledger_entries` | `uq_inv_ledger_wh_num` | `UNIQUE` | `(warehouse_id, entry_number)` |
| `inventory_ledger_entries` | `fk_inv_ledger_balance` | `FOREIGN KEY` | `balance_id REFERENCES inventory_balances(id) ON DELETE RESTRICT` |
| `inventory_ledger_entries` | `chk_inv_ledger_qty` | `CHECK` | `qty_delta_base <> 0 AND balance_after_base >= 0` |
| `inventory_ledger_entries` | `chk_inv_ledger_type` | `CHECK` | `movement_type IN ('putaway_receipt','state_transfer_out','state_transfer_in','adjustment_in','adjustment_out','cycle_count_variance_in','cycle_count_variance_out','reconciliation_adjustment','reversal')` |
| `inventory_ledger_entries` | `trg_inv_ledger_immutable` | `TRIGGER` | `BEFORE UPDATE OR DELETE` raises exception (strictly `INSERT`-only) |
| `wh06_reconciliations` | `chk_wh06_recon_qty_status` | `CHECK` | `affected_qty_base > 0 AND status IN ('pending', 'posted', 'failed')` |
| `wh06_reconciliations` | `chk_wh06_recon_posted` | `CHECK` | `status <> 'posted' OR (ledger_entry_id IS NOT NULL AND reconciled_at IS NOT NULL)` |
| `inventory_adjustments` | `uq_inv_adj_wh_num` | `UNIQUE` | `(warehouse_id, adjustment_number)` |
| `inventory_adjustments` | `fk_inv_adj_*` | `FOREIGN KEY` | Composite FKs to `client_warehouse_allocations`, `products`, `locations` (`ON DELETE RESTRICT`) |
| `inventory_adjustments` | `chk_inv_adj_non_self` | `CHECK` | `approved_by IS NULL OR approved_by <> requested_by` (`OQ-WH06-03`) |
| `inventory_adjustments` | `chk_inv_adj_approved` | `CHECK` | `status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND ledger_entry_id IS NOT NULL)` |
| `inventory_adjustments` | `trg_inv_adj_terminal_immutable` | `TRIGGER` | `BEFORE UPDATE OR DELETE` blocks changes when `OLD.status IN ('approved', 'rejected', 'cancelled')` |
| `cycle_count_sessions` | `uq_cc_session_wh_num` | `UNIQUE` | `(warehouse_id, count_number)` |
| `cycle_count_sessions` | `chk_cc_non_self` | `CHECK` | `approved_by IS NULL OR approved_by <> assigned_to` |
| `cycle_count_lines` | `chk_cc_line_qtys` | `CHECK` | `system_qty_snapshot >= 0 AND (counted_qty_base IS NULL OR counted_qty_base >= 0) AND (recount_qty_base IS NULL OR recount_qty_base >= 0)` |
| `wh06_posting_failures` | `uq_wh06_pf_placement` | `UNIQUE` | `(placement_id)` (`REFERENCES putaway_placements(id) ON DELETE RESTRICT`) |

### Service / Transaction-Enforced Rules (Cannot Be Cross-Table `CHECK` in PostgreSQL)
1. **WH-03 Tracking Flags:** Service validates `products.track_batch`, `track_serial`, `track_expiry`, and `base_uom = 'unit'` (integer quantities for `'unit'`).
2. **WH-01 Location Storability:** Service validates `locations.is_leaf_storable = true`, `locations.status = 'active'`, and maps `quarantine` locations to `stock_state = 'quarantined'`.
3. **Blind Count Visibility:** Service strips `system_qty_snapshot` and `variance_qty_base` for counters lacking `WH06_BLIND_OVERRIDE_ROLES` while `is_blind = true`.

---

## 32. Index Register

| Table | Index Name | Columns & Predicate | Unique? | Query / Workflow & Rationale |
|---|---|---|---|---|
| `inventory_balances` | `uq_inv_balance_identity` | `(warehouse_id, client_id, product_id, location_id, stock_state, COALESCE(batch_number,''), COALESCE(serial_number,''), COALESCE(expiry_date, DATE '9999-12-31'))` | Yes | Canonical balance lookup & `ON CONFLICT` / `FOR UPDATE` locking |
| `inventory_balances` | `uq_inv_balance_active_serial` | `(client_id, product_id, serial_number) WHERE serial_number IS NOT NULL AND on_hand_qty_base > 0` | Yes | Enforces single active location/state per serial unit |
| `inventory_balances` | `idx_inv_bal_wh_client_sku` | `(warehouse_id, client_id, product_id) WHERE on_hand_qty_base > 0` | No | Stock-by-warehouse/client/SKU operational queries |
| `inventory_balances` | `idx_inv_bal_location` | `(warehouse_id, location_id) WHERE on_hand_qty_base > 0` | No | Bin occupancy & cycle-count scope lookup |
| `inventory_balances` | `idx_inv_bal_expiry` | `(warehouse_id, expiry_date) WHERE expiry_date IS NOT NULL AND on_hand_qty_base > 0` | No | FEFO & expiry-monitoring queries |
| `inventory_ledger_entries` | `uq_inv_ledger_source_putaway` | `(source_entity_type, source_entity_id) WHERE movement_type = 'putaway_receipt'` | Yes | Guarantees exactly-once WH-05 placement posting |
| `inventory_ledger_entries` | `uq_inv_ledger_idempotency` | `(warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL` | Yes | Retry-safe API idempotency |
| `inventory_ledger_entries` | `uq_inv_ledger_reverses_once` | `(reverses_entry_id) WHERE reverses_entry_id IS NOT NULL` | Yes | Prevents double-reversal of a single ledger entry |
| `inventory_ledger_entries` | `idx_inv_ledger_wh_created` | `(warehouse_id, created_at DESC)` | No | Movement history pagination |
| `inventory_ledger_entries` | `idx_inv_ledger_balance` | `(balance_id, created_at ASC)` | No | Balance-to-ledger parity verification & drill-down |
| `wh06_reconciliations` | `uq_wh06_recon_exception_posted` | `(putaway_exception_id) WHERE putaway_exception_id IS NOT NULL AND status = 'posted'` | Yes | Prevents duplicate reconciliation of one WH-05 exception |
| `inventory_adjustments` | `idx_inv_adj_wh_status` | `(warehouse_id, status, created_at DESC)` | No | Pending adjustment approval queue |
| `inventory_adjustments` | `uq_inv_adj_idempotency` | `(warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL` | Yes | Retry-safe adjustment creation |
| `cycle_count_sessions` | `idx_cc_sessions_wh_status` | `(warehouse_id, status, created_at DESC)` | No | Cycle-count queue |
| `cycle_count_lines` | `uq_cc_line_adjustment` | `(adjustment_id) WHERE adjustment_id IS NOT NULL` | Yes | Prevents duplicate adjustment links |

*(No redundant indexes: `uq_inv_balance_identity` is 8 columns wide, whereas `idx_inv_bal_wh_client_sku` is a filtered partial index `WHERE on_hand_qty_base > 0` for active stock queries.)*

---

## 33. Serial & Batch Tracking Decision & Rationale

- **Decision:** Enforce partial uniqueness `uq_inv_balance_active_serial` on `(client_id, product_id, serial_number) WHERE serial_number IS NOT NULL AND on_hand_qty_base > 0`, paired with `chk_inv_bal_serial_qty` (`on_hand_qty_base IN (0, 1)`).
- **Rationale:** Matches WH-03 client-scoped SKU ownership and `track_serial => base_uom = 'unit'`. A single serial unit cannot physically exist in two bins or two warehouses simultaneously.
- **Transfer / State-Change Safety:** For any state transfer (`available → quarantined`) or future bin transfer (WH-07), the transaction **must decrement** the source `inventory_balances` row to `on_hand_qty_base = 0` **before** incrementing the destination row to `on_hand_qty_base = 1`, preventing transient `uq_inv_balance_active_serial` violations.
- **Batch & Expiry:** `batch_number` and `expiry_date` are part of the balance identity tuple (`uq_inv_balance_identity`) so distinct lots/expiries never merge silently.

---

## 34. Durable Posting Recovery & Concurrency Model

- **Why `wh06_posting_failures` Must Be Written Outside the Rolled-Back Transaction:** If a synchronous posting transaction fails and rolls back, any `INSERT` into `wh06_posting_failures` inside that same transaction also rolls back.
- **Durable Design:**
  1. `putaway_placements.wh06_posting_status = 'pending'` (already committed by WH-05 and indexed by `idx_putaway_placements_wh06_pending`) is the **authoritative durable queue** of unposted placements.
  2. When automatic WH-06 posting fails and rolls back, the service catches the error and writes/upserts `wh06_posting_failures` in an **independent post-rollback transaction** (best-effort diagnostic record).
  3. Recovery (manual or scheduled retry) queries `putaway_placements WHERE wh06_posting_status = 'pending'`, locks the placement `FOR UPDATE`, executes the atomic ledger + balance + `'posted'` update (guarded by `uq_inv_ledger_source_putaway`), and marks any matching `wh06_posting_failures` row `'resolved'` in the same commit.
- **Concurrency:** Balance updates lock rows `FOR UPDATE` in deterministic `(warehouse_id, client_id, product_id, location_id, stock_state, id)` order to prevent deadlocks.

---

## 35. Approval, Cycle-Count & WH-05 Boundary Integrity

- **Non-Self Approval:** Enforced at DB level (`chk_inv_adj_non_self`, `chk_cc_non_self`) and service level.
- **Snapshot Immutability:** `cycle_count_lines.system_qty_snapshot` is set at session start and never altered during count/recount capture.
- **WH-05 Boundary:** `putaway_placements` transitions `'pending' → 'posted'` strictly within `trg_putaway_placements_immutable`; terminal `putaway_tasks` are never modified; `wh06_reconciliations` owns all reconciliation state.

---

## 36. Remaining Technical Questions & `OQ-WH06-01`–`07` Confirmation

- **Remaining Technical Questions:** None blocking `M06-C03` (note: partial/expression indexes will be verified directly on live PostgreSQL 16+ in `M06-D01`, while `pg-mem` unit tests will handle DDL compatibility consistently with `wh05.test.ts`).
- **OQ Confirmation:** `OQ-WH06-01` through `OQ-WH06-07` remain 100% satisfied without modification.

---

# Part VI — M06-C03: Schema Consolidation & Migration Approval Readiness

**Checkpoint:** M06-C03 — Schema Consolidation & Migration Approval Readiness (Ready for Review)  
**Next Checkpoint:** `M06-D01` — Migration `0010_wh06_inventory_control.sql`, Zod Contracts & Core WH-06 Backend API *(awaiting explicit authorization)*  
**Scope:** Consolidated specification & readiness gate only. No migration files or application code are created or modified.

---

## 37. Discrepancy Resolution (`M06-C01` → `M06-C02`)

1. **Serial Uniqueness:** Resolved `M06-C01` open question via `uq_inv_balance_active_serial` (`(client_id, product_id, serial_number) WHERE serial_number IS NOT NULL AND on_hand_qty_base > 0`) plus sequential decrement-before-increment on transfers.
2. **Durable Posting Failures:** Clarified `putaway_placements.wh06_posting_status = 'pending'` is the authoritative durable queue; `wh06_posting_failures` is written in an independent post-rollback transaction.
3. **Additional Uniqueness Guards Added in `M06-C02`:** `uq_inv_ledger_reverses_once`, `uq_wh06_recon_exception_posted`, `uq_inv_adj_idempotency`, and `uq_cc_line_adjustment` are all included in the canonical specification below.

---

## 38. Canonical Seven-Table Schema Summary (`0010_wh06_inventory_control.sql`)

| # | Table | PK & Key Columns | FKs (`ON DELETE RESTRICT` unless noted) | Unique / Check / Triggers |
|---|---|---|---|---|
| 1 | `inventory_balances` | `id UUID PK`, `warehouse_id`, `client_id`, `product_id`, `location_id`, `base_uom`, `stock_state`, `batch_number`, `serial_number`, `expiry_date`, `on_hand_qty_base`, `reserved_qty_base`, `first_received_at`, `last_movement_at`, `version`, `created_at`, `updated_at` | `client_warehouse_allocations(client_id, warehouse_id)`, `products(id, client_id)`, `locations(id, warehouse_id)` | `uq_inv_balance_identity`, `uq_inv_balance_active_serial`, `chk_inv_bal_uom`, `chk_inv_bal_state`, `chk_inv_bal_non_neg`, `chk_inv_bal_serial_qty` |
| 2 | `inventory_ledger_entries` | `id UUID PK`, `entry_number`, `warehouse_id`, `client_id`, `product_id`, `location_id`, `balance_id`, `base_uom`, `stock_state`, `batch_number`, `serial_number`, `expiry_date`, `movement_type`, `qty_delta_base`, `balance_after_base`, `source_module`, `source_entity_type`, `source_entity_id`, `reverses_entry_id`, `transfer_group_id`, `reason_code`, `reason_notes`, `idempotency_key`, `actor_id`, `actor_role`, `created_at` | `inventory_balances(id)`, `inventory_ledger_entries(id)`, `users(id)` | `uq_inv_ledger_wh_num`, `uq_inv_ledger_source_putaway`, `uq_inv_ledger_idempotency`, `uq_inv_ledger_reverses_once`, `chk_inv_ledger_qty`, `chk_inv_ledger_type`, **`trg_inv_ledger_immutable`** |
| 3 | `wh06_reconciliations` | `id UUID PK`, `warehouse_id`, `putaway_task_id`, `putaway_exception_id`, `putaway_placement_id`, `receipt_line_id`, `reconciliation_type`, `status`, `affected_qty_base`, `ledger_entry_id`, `resolution_notes`, `idempotency_key`, `reconciled_by`, `reconciled_at`, `created_at` | `warehouses(id)`, `putaway_tasks(id)`, `putaway_exceptions(id)`, `putaway_placements(id)`, `receipt_lines(id)`, `inventory_ledger_entries(id)`, `users(id)` | `uq_wh06_recon_exception_posted`, `chk_wh06_recon_qty_status`, `chk_wh06_recon_posted` |
| 4 | `inventory_adjustments` | `id UUID PK`, `adjustment_number`, `warehouse_id`, `client_id`, `product_id`, `location_id`, `stock_state`, `batch_number`, `serial_number`, `expiry_date`, `direction`, `qty_base`, `reason_code`, `reason_notes`, `source_cycle_count_line_id`, `source_putaway_exception_id`, `status`, `ledger_entry_id`, `requested_by`, `requested_at`, `approved_by`, `approved_at`, `rejection_reason`, `idempotency_key`, `version`, `created_at`, `updated_at` | `client_warehouse_allocations`, `products`, `locations`, `putaway_exceptions(id)`, `inventory_ledger_entries(id)`, `cycle_count_lines(id)` (via `ALTER TABLE`), `users(id)` | `uq_inv_adj_wh_num`, `uq_inv_adj_idempotency`, `chk_inv_adj_non_self`, `chk_inv_adj_approved`, **`trg_inv_adj_terminal_immutable`** |
| 5 | `cycle_count_sessions` | `id UUID PK`, `count_number`, `warehouse_id`, `client_id`, `scope_type`, `is_blind`, `status`, `assigned_to`, `created_by`, `approved_by`, `approved_at`, `cancel_reason`, `version`, `created_at`, `updated_at` | `warehouses(id)`, `clients(id)`, `users(id)` | `uq_cc_session_wh_num`, `chk_cc_non_self` |
| 6 | `cycle_count_lines` | `id UUID PK`, `session_id`, `warehouse_id`, `client_id`, `product_id`, `location_id`, `stock_state`, `batch_number`, `serial_number`, `expiry_date`, `system_qty_snapshot`, `counted_qty_base`, `recount_qty_base`, `final_counted_qty_base`, `variance_qty_base`, `line_status`, `adjustment_id`, `counted_by`, `counted_at`, `reviewed_by`, `reviewed_at` | `cycle_count_sessions(id) ON DELETE CASCADE`, `inventory_adjustments(id)`, `users(id)` | `uq_cc_line_adjustment`, `chk_cc_line_qtys` |
| 7 | `wh06_posting_failures` | `id UUID PK`, `placement_id`, `warehouse_id`, `attempt_count`, `last_error`, `status`, `last_attempt_at`, `resolved_at` | `putaway_placements(id)`, `warehouses(id)` | `uq_wh06_pf_placement`, `chk_wh06_pf_status` |

---

## 39. Migration Dependency & Ordering Plan (`0010_wh06_inventory_control.sql`)

- **Prerequisite Verified Objects (`0001`–`0009`):** `warehouses(id)`, `locations(id, warehouse_id)` (`uq_locations_id_wh` in `0007`), `clients(id)`, `client_warehouse_allocations(client_id, warehouse_id)` (`uq_client_wh_allocation` in `0003`), `products(id, client_id)` (`uq_products_id_client` in `0006`), `users(id)` (`0005`), `receipt_lines(id)` (`0007`), `putaway_tasks(id)`, `putaway_placements(id)`, `putaway_exceptions(id)` (`0009`).
- **Creation Order:**
  1. `inventory_balances`
  2. `inventory_ledger_entries`
  3. `wh06_reconciliations`
  4. `cycle_count_sessions`
  5. `inventory_adjustments` (without `source_cycle_count_line_id` FK yet)
  6. `cycle_count_lines`
  7. `ALTER TABLE inventory_adjustments ADD CONSTRAINT fk_inv_adj_cc_line FOREIGN KEY (source_cycle_count_line_id) REFERENCES cycle_count_lines(id) ON DELETE RESTRICT;`
  8. `wh06_posting_failures`
  9. All 15 indexes (Part V Section 32)
  10. Immutability triggers (`trg_inv_ledger_immutable`, `trg_inv_adj_terminal_immutable`)
- **Additive & Non-Destructive:** `0010_wh06_inventory_control.sql` is 100% additive; it does not alter `0001`–`0009` tables or triggers. Safe rollback in non-production is `DROP TABLE` in reverse dependency order only if zero WH-06 data exists; in production, forward-only corrective migrations apply.

---

## 40. Atomic Posting, Concurrent First-Time Creation & Recovery

1. Lock `putaway_placements` row `FOR UPDATE` and verify `wh06_posting_status = 'pending'`.
2. Determine target `stock_state` (`'quarantined'` for `quarantine` locations, `'available'` for `storage` locations).
3. **Concurrent First-Time Balance Creation:** Execute `INSERT INTO inventory_balances (...) VALUES (..., 0, 0, ...) ON CONFLICT DO NOTHING`, then `SELECT * FROM inventory_balances WHERE ... FOR UPDATE` in deterministic lock order. This eliminates `23505` race errors when two concurrent transactions create the same balance tuple simultaneously.
4. Insert into `inventory_ledger_entries` (`movement_type = 'putaway_receipt'`, `qty_delta_base = placed_base_qty`, `balance_after_base = current + placed_base_qty`), guarded by `uq_inv_ledger_source_putaway`.
5. Update `inventory_balances` (`on_hand_qty_base = balance_after_base`, `last_movement_at = NOW()`, `version = version + 1`).
6. Update `putaway_placements` (`wh06_posting_status = 'posted'`, `wh06_posted_at = NOW()`, `wh06_ledger_ref_id = ledger.id`), permitted by `trg_putaway_placements_immutable`.
7. Mark any matching `wh06_posting_failures` row `'resolved'` and commit atomically.
8. **Failure Recovery:** If steps 1–6 roll back, `putaway_placements.wh06_posting_status` stays `'pending'`; post-rollback independent transaction upserts `wh06_posting_failures`, and recovery retries pending placements idempotently.

---

## 41. Tracking Identity & Boundary Verification

- **Serials:** `(client_id, product_id, serial_number) WHERE serial_number IS NOT NULL AND on_hand_qty_base > 0` (`uq_inv_balance_active_serial`) + `on_hand_qty_base IN (0, 1)`; transfers decrement source to `0` before incrementing destination to `1`.
- **Batch & Expiry:** Preserved as identity columns (`batch_number`, `expiry_date`) matching WH-03 `track_batch` and `track_expiry`.
- **Boundaries:** Strict non-negative stock (`OQ-WH06-02`), `reserved_qty_base = 0` seam (`OQ-WH06-06`), append-only ledger + compensating reversals, non-self approvals (`OQ-WH06-03`), blind cycle-count visibility (`OQ-WH06-05`), WH-06-owned reconciliation without mutating terminal `putaway_tasks` (`OQ-WH06-07`), and no inventory creation before WH-06 posting.

---

## 42. Migration Readiness Checklist

- [x] Schema completeness across all 7 tables (`M06-C01`)
- [x] Composite FK & tenant/warehouse isolation (`0001`–`0009` verified)
- [x] Constraint & 15-index consistency (`M06-C02`)
- [x] Immutability triggers specified (`trg_inv_ledger_immutable`, `trg_inv_adj_terminal_immutable`)
- [x] Transaction & concurrent first-time balance creation safety specified
- [x] Durable post-rollback posting recovery specified
- [x] Auditability (`inventory_ledger_entries` + `audit_logs`) specified
- [x] Live PostgreSQL 16+ & `pg-mem` test scope defined for `M06-D01` (immutability triggers, partial unique indexes, concurrent first-time balance creation, negative-stock rejection, non-self approval, WH-05 pending→posted recovery)
- **Remaining Blockers:** **None.**
- **Recommendation:** **Ready for migration implementation (`M06-D01`)** upon explicit Product Owner / engineering authorization.
