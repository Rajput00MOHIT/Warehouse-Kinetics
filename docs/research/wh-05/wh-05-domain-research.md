# Module 05 · Putaway & Storage (WH-05) — Domain Research & Existing-State Audit

**Module / Process ID:** Module 05 / WH-05  
**Process Name:** Putaway & Storage  
**Current Phase / Step:** Phase C · Step 03 (`M05-C03`) — Schema Consolidation & PO Decision Lock  
**Status:** Phase A–C Approved (`OQ-WH05-01`–`07` Product Owner Approved on 2026-11-25; Ready for `M05-D01` Implementation)  
**Linked Documents:**
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
- [wh-01-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-01/wh-01-domain-research.md)
- [wh-02-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-02/wh-02-domain-research.md)
- [wh-03-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-03/wh-03-domain-research.md)
- [wh-04-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-04/wh-04-domain-research.md)
- [wh-04-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-04/wh-04-schema-and-migration-plan.md)
- [ux-master-instructions.md](file:///Users/webkorps/Desktop/new%20product/docs/design/ux-master-instructions.md)
- [api-conventions.md](file:///Users/webkorps/Desktop/new%20product/docs/architecture/api-conventions.md)

---

## 1. Existing-State Audit (Verified Implementation)

Repository inspection confirms **no WH-05 implementation files exist yet**:
- No `backend/src/modules/wh05/`, `packages/contracts/src/wh05/`, `frontend/src/features/putaway/`, or WH-05 database tables/migrations exist.
- Only **upstream integration hooks** are implemented in earlier modules:
  - **WH-01 (`0001_wh01_warehouse_location_setup.sql`, `location.contract.ts`):** `locations.is_putaway_eligible`, `is_leaf_storable`, `is_picking_eligible`, `location_type`, `capacity_enforcement` (`strict | advisory | none`), `max_weight`, `max_volume`, `max_units`, dimensions, and `effective_client_mode` / `effective_client_id`.
  - **WH-04 (`0007_wh04_inbound_receiving.sql`, `inbound.contract.ts`):** `receipt_lines.putaway_handoff_status IN ('none', 'awaiting_putaway', 'putaway_completed')` and partial index `idx_receipt_lines_putaway WHERE putaway_handoff_status = 'awaiting_putaway'`. On GRN completion, `Wh04Service.completeReceipt` sets `putaway_handoff_status = 'awaiting_putaway'` on lines with `accepted_base_qty > 0`.

---

## 2. WH-01 / WH-02 / WH-03 / WH-04 Dependencies

- **WH-01 (Warehouse & Location):** Putaway destinations must belong to the same `warehouse_id` as the source receipt, have `status = 'active'`, `zone.status = 'active'`, `is_leaf_storable = true`, and `is_putaway_eligible = true`. Zone `environment_type` (`ambient | chilled | frozen | climate_controlled`) and `hazard_class` (`non_hazardous | flammable | corrosive | fragile | high_value`) must be compatible with the product. Location `capacity_enforcement` (`strict | advisory | none`) governs weight/volume/unit limits.
- **WH-02 (Client & Contract):** Putaway must preserve `client_id` ownership, verify active `(client_id, warehouse_id)` allocation (`client_warehouse_allocations.is_active = true`), and respect `ownership_rule` (`dedicated_only | shared_allowed`) alongside location `effective_client_mode` (`shared | dedicated`) and `effective_client_id`.
- **WH-03 (Product & Master Data):** Uses `products.status`, `base_uom`, `environment_type`, `hazard_class`, `track_batch`, `track_serial`, `track_expiry`, `weight_kg`, `length_cm/width_cm/height_cm`, `product_uoms`, and `product_barcodes`. No new product master attributes are invented here.
- **WH-04 (Inbound & Receiving):** Consumes completed GRNs (`receipts.status = 'completed'`) and `receipt_lines` with `putaway_handoff_status = 'awaiting_putaway'`, source location `receipts.receiving_location_id`, and `receipt_line_tracking` (lot/serial/expiry). WH-05 **must never** re-receive goods, mutate completed GRNs, treat `rejected_base_qty` as storable stock, ignore `quarantine_location_id` for `damaged_base_qty`, or mark stock pickable before putaway/inventory rules allow it.

---

## 3. Putaway Domain Overview

Putaway bridges dock receiving (`WH-04`) and authoritative storage/inventory (`WH-06`). Accepted goods physically sit in a `receiving` dock/staging bay (`awaiting_putaway`) and must be moved into eligible `storage` or `picking` locations with full lot/serial/expiry traceability, client isolation, and capacity/environment safety.

---

## 4. Proposed Operational Lifecycle (Unapproved Proposal)

*Proposed putaway task lifecycle:*
`pending → assigned → in_progress → completed` (or `cancelled` before completion; `blocked` / exception hold if supervisor intervention is required).

- **Task-to-Receipt Handoff:** When all accepted quantity for a `receipt_line` has completed putaway, `receipt_lines.putaway_handoff_status` transitions atomically from `'awaiting_putaway'` → `'putaway_completed'`.
- **Partial Movement:** If a single `receipt_line` (e.g., 100 cartons) must be split across two bins (60 in Bin A, 40 in Bin B), either multiple tasks or multiple putaway execution lines per task are needed (see Open Question `OQ-WH05-02`).

---

## 5. Actors and Responsibilities (Canonical Roles)

Inspecting `packages/contracts/src/common/roles.ts` confirms 9 canonical roles: `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, `viewer`.

| Responsibility | Candidate Canonical Roles | Notes / Gap |
|---|---|---|
| View putaway queue & tasks | `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, `viewer` | Warehouse-scoped |
| Create / assign / reassign / cancel tasks | `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller` | Needs `OQ-WH05-03` confirmation |
| Execute physical putaway | `receiving_operator` and/or `picking_operator` (plus supervisors/controllers) | **Gap:** No `putaway_operator` role exists (`OQ-WH05-04`) |
| Approve destination/capacity overrides & exceptions | `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller` | Non-self approval recommended |

---

## 6. Task Creation and Assignment Options

- **Auto-Creation vs. Manual Trigger:**
  - *Option A (Automatic on GRN Completion):* Completing a GRN in WH-04 (or an async/transactional hook) immediately creates `pending` putaway tasks for `awaiting_putaway` lines. Eliminates forgotten dock stock.
  - *Option B (Controlled Supervisor/Operator Generation):* Supervisors generate putaway tasks from the `awaiting_putaway` queue, allowing batching/consolidation.
  - *Duplicate Prevention:* Regardless of option, cumulative planned/completed putaway quantity per `receipt_line_id` must never exceed `receipt_lines.accepted_base_qty` (enforced transactionally with `SELECT ... FOR UPDATE` on `receipt_lines`).
- **Assignment (Phase 1 vs. Deferred):**
  - *Phase 1:* Supervisor manual assignment, operator self-claim from warehouse queue, reassignment, and simple priority (`normal | urgent`).
  - *Deferred:* Automated wave/interleaving optimization, travel-path sequencing, and MHE/forklift fleet dispatch.

---

## 7. Destination-Selection Rules

Destination validation must check (using existing WH-01/02/03 data):
1. **Location Eligibility:** Same `warehouse_id`, `status = 'active'`, `zone.status = 'active'`, `is_leaf_storable = true`, `is_putaway_eligible = true`.
2. **Environment & Hazard Match:** Product `environment_type` and `hazard_class` must be permitted in the destination zone (unless an explicit exception/policy is approved — `OQ-WH05-05`).
3. **Client Ownership:** If client `ownership_rule = 'dedicated_only'` or location `effective_client_mode = 'dedicated'`, `effective_client_id` must match `client_id`.
4. **Capacity:** Evaluate `location.capacity_enforcement`:
   - `'strict'`: block putaway if weight/volume/units would exceed configured limits.
   - `'advisory'`: warn operator and allow confirmation.
   - `'none'`: skip capacity check.
5. **Quarantine:** `damaged_base_qty` stays in `quarantine_location_id` (not mixed into regular `awaiting_putaway` stock).

*Deferred:* Automated AI/slotting-engine bin recommendation. Phase 1 should support manual selection + deterministic eligibility filtering (with optional simple suggestions).

---

## 8. Operator Execution Workflow (Proposed)

1. Operator claims or opens an `assigned` / `pending` putaway task.
2. Confirms source (`receiving_location_id`, SKU/barcode, batch/serial/expiry from `receipt_line_tracking`).
3. Travels to planned destination (or selects an alternate eligible bin if planned bin is full).
4. Scans/confirms actual destination location (`barcode_value` / `qr_payload` from WH-01) and confirms quantity moved.
5. Submits completion (full or partial). System records `planned_location_id` vs. `actual_location_id`, updates remaining quantity, and transitions `receipt_lines.putaway_handoff_status` to `'putaway_completed'` when 100% of `accepted_base_qty` is placed.

---

## 9. Exception and Correction Scenarios

| Exception | Operational Consequence | Decision / Handling Required |
|---|---|---|
| **Destination Full** | Planned bin cannot fit full quantity | Split/partial putaway or redirect to alternate eligible bin; if `strict` capacity, block (`OQ-WH05-05`) |
| **Destination Ineligible / Blocked** | Location inactive, blocked, or wrong client/zone | Block movement (`409` / `422`); require alternate eligible location |
| **Source Quantity Mismatch** | Physical dock qty differs from `accepted_base_qty` | Block completion; escalate to supervisor / `WH-06` adjustment (`OQ-WH05-06`) |
| **Missing / Mismatched Serial or Lot** | Scanned serial/lot does not match `receipt_line_tracking` | Block movement; require correct lot/serial or supervisor investigation |
| **Damaged During Putaway** | Goods damaged between dock and rack | Split damaged qty to `quarantine` location; log exception & audit |
| **Concurrent Putaway / Double Claim** | Two operators claim or move same `receipt_line` | `SELECT ... FOR UPDATE` + optimistic `version` prevents double-claim and over-putaway |
| **Post-Completion Correction** | Wrong bin recorded after task completed | Completed tasks are immutable; corrections require a controlled move/adjustment (`WH-06` or explicit reversal) |

---

## 10. Inventory / Ledger Boundary (`WH-05` vs. `WH-06`)

- **WH-05 Owns:** Putaway work queue, task assignment, source-to-destination movement execution, planned vs. actual destination tracking, exceptions, and transitioning `receipt_lines.putaway_handoff_status` (`awaiting_putaway → putaway_completed`).
- **WH-06 Owns:** Authoritative `inventory_balances` / `inventory_ledger` per `(warehouse_id, location_id, client_id, product_id, batch/serial/expiry)`, stock availability (`available` vs. `reserved` vs. `quarantined`), cycle counts, and adjustments.
- **Critical Boundary:** Completing a WH-05 putaway task records the **completed physical placement event** for WH-06 consumption; WH-05 must **not** invent a standalone stock-availability ledger or bypass WH-06's inventory control rules.

---

## 11. Audit and Traceability Requirements

Every meaningful putaway state change (`putaway.create`, `putaway.assign`, `putaway.start`, `putaway.complete`, `putaway.partial`, `putaway.exception`, `putaway.cancel`) must write to immutable `audit_logs` (`warehouse_id NOT NULL`, `actorId`, `actorRole`, `requestId`, `previousValue`, `newValue`, `reason`) and preserve: source `receipt_line_id`, `task_id`, `assigned_to`, `planned_location_id`, `actual_location_id`, `qty_base`, tracking IDs, and `completed_at`. Completed putaway records must be immutable.

---

## 12. Phase 1 Scope Recommendation

- Putaway work queue sourced from `receipt_lines` with `putaway_handoff_status = 'awaiting_putaway'`.
- Controlled task creation + manual/supervisor assignment + operator self-claim.
- Deterministic destination eligibility filtering (warehouse, active, `is_putaway_eligible`, client ownership, environment/hazard, capacity enforcement).
- Full and partial putaway execution with lot/serial/expiry preservation and planned vs. actual destination capture.
- Exception logging, audit trail, and atomic `putaway_completed` handoff.

---

## 13. Deferred Functionality

- Automated slotting / ABC velocity optimization.
- Task interleaving (combining putaway with picking/replenishment).
- Cross-docking (bypassing storage directly from receiving to dispatch).
- Directed MHE/forklift routing and RF/voice-directed hardware protocols.

---

## 14. Product-Owner Decision Register (`OQ-WH05-01`–`07`)

> **Approval Handling:** No explicit Product-Owner sign-off has been recorded in the repository yet. All Phase 1 recommendations below are marked **`proposed`** with clear defaults ready for PO confirmation.

| ID | Exact Question | Available Options | Recommended Option | Status | PO Approval Evidence |
|---|---|---|---|---|---|
| **`OQ-WH05-01`** | How should putaway tasks be created from `awaiting_putaway` receipt lines? | **A.** Controlled queue materialization only<br>**B.** Auto-enqueue on WH-04 GRN completion<br>**C.** Hybrid (controlled queue authoritative + optional auto-enqueue) | **A (Controlled Queue)** for Phase 1; auto-enqueue deferred/optional | `proposed` | Pending PO sign-off |
| **`OQ-WH05-02`** | How should multi-bin and partial placements be modeled? | **A.** Multiple tasks per `receipt_line` up front<br>**B.** 1 `putaway_task` per `receipt_line` with 1:N `putaway_placements` | **B (1 Task : N Placements)** | `proposed` | Pending PO sign-off |
| **`OQ-WH05-03`** | Should tasks be supervisor-assigned only or allow operator self-claim? | **A.** Supervisor assignment only<br>**B.** Hybrid (supervisor assign/reassign + operator self-claim) | **B (Hybrid)** | `proposed` | Pending PO sign-off |
| **`OQ-WH05-04`** | Which canonical roles may execute putaway? | **A.** `receiving_operator` only (+ supervisors)<br>**B.** `receiving_operator` + `picking_operator` (+ supervisors)<br>**C.** Add new `putaway_operator` role | **B (`receiving_operator` + `picking_operator`)**; no new role | `proposed` | Pending PO sign-off |
| **`OQ-WH05-05`** | Which destination incompatibilities are hard blocks vs. overridable? | **A.** All hard-blocked<br>**B.** Safety/ownership/eligibility hard-blocked; `advisory` capacity warnable | **B (Hard-block safety/env/hazard/eligibility/ownership; honor WH-01 capacity)** | `proposed` | Pending PO sign-off |
| **`OQ-WH05-06`** | How are physical shortfalls discovered at putaway owned and resolved? | **A.** Edit WH-04 GRN<br>**B.** Freeze in `exception_hold`; never edit GRN; escalate missing qty to WH-06 | **B (`exception_hold` + WH-06 escalation)** | `proposed` | Pending PO sign-off |
| **`OQ-WH05-07`** | How do physical completion, WH-04 handoff, and WH-06 posting relate? | **A.** Putaway makes stock pickable<br>**B.** Strict 3-way separation (`putaway_placements` → `putaway_completed` → WH-06 ledger) | **B (Strict 3-Way Separation)** | `proposed` | Pending PO sign-off |

### Decision Rationales, Dependencies & Risks
- **`OQ-WH05-01` (Task Creation):** Controlled idempotent queue materialization keeps closed `WH-04` untouched, prevents duplicate tasks via row-locking on `receipt_lines`, and surfaces every `awaiting_putaway` line immediately. Auto-enqueue on GRN completion is deferred as an optional convenience hook that must never bypass queue reconciliation.
- **`OQ-WH05-02` (Multi-Bin Splits):** Operators cannot always predict exact bin splits before reaching an aisle; 1:N `putaway_placements` under one task lets them place partial quantities across multiple bins without pre-splitting tasks.
- **`OQ-WH05-03` (Assignment):** Hybrid assignment supports both supervisor-directed priority work and fast self-claim from the dock queue, guarded by atomic claim locking (`FOR UPDATE` + `version`).
- **`OQ-WH05-04` (Execution Roles):** Reuses the existing 9 canonical roles without schema churn. Including `picking_operator` alongside `receiving_operator` supports cross-trained warehouse floor staff while keeping `viewer`, `finance_manager`, and `warehouse_owner` read-only.
- **`OQ-WH05-05` (Safety vs. Capacity):**
  - **Absolute Hard Blocks (Zero Override):** Wrong warehouse, inactive warehouse/zone/location, `is_leaf_storable = false`, `is_putaway_eligible = false`, non-storage location types (`receiving`, `dock`, `dispatch`, `yard`, `quarantine` for regular accepted stock), client ownership mismatch (`dedicated_only` / `dedicated`), and **`environment_type` or `hazard_class` incompatibilities** (e.g., frozen goods in ambient, flammable goods in non-flammable zones).
  - **Capacity (`WH-01` `capacity_enforcement`):** `strict` blocks over-capacity; `advisory` warns the operator and allows confirmation (distinct from safety hard blocks); `none` skips capacity checks. *Dependency:* Live bin occupancy belongs to `WH-06`; Phase 1 validates incoming placement dimensions/weight/units against `locations.max_*`.
- **`OQ-WH05-06` & `OQ-WH05-07` (Shortfall & WH-06 Boundary):** Approving a shortfall exception does **not** prove physical placement; `WH-06` owns inventory adjustments, balances, and pickable availability.

---

## 15. Exact Canonical Role Matrix, Exception-Hold & Reconciliation Rules

### 15.1 Exact Canonical Role Matrix (All 9 Roles)
All permissions enforce `assertWarehouseScope` (default-deny when unassigned) and active `(client_id, warehouse_id)` allocation. Approval/reconciliation actions enforce **non-self-approval** (`approver_id !== actor_id`).

| Canonical Role | Read | Execute (Claim & Place) | Assign / Reassign | Approve Exceptions / Overrides | Cancel | Reconcile |
|---|---|---|---|---|---|---|
| `warehouse_admin` | Yes | Yes | Yes | Yes (non-self) | Yes | Yes (non-self) |
| `warehouse_manager` | Yes | Yes | Yes | Yes (non-self) | Yes | Yes (non-self) |
| `operations_supervisor` | Yes | Yes | Yes | Yes (non-self) | Yes | Yes (non-self) |
| `inventory_controller` | Yes | Yes | Yes | Yes (non-self) | Yes | Yes (non-self) |
| `receiving_operator` | Yes | Yes | No | No | No | No |
| `picking_operator` | Yes | Yes (proposed `OQ-WH05-04`) | No | No | No | No |
| `warehouse_owner` | Yes | No | No | No | No | No |
| `finance_manager` | Yes | No | No | No | No | No |
| `viewer` | Yes | No | No | No | No | No |

### 15.2 Exception-Hold Lifecycle (`exception_hold`)
`exception_hold` is a **task status** paired with an attached **`putaway_exception` record** (`exception_type`, `affected_qty_base`, `reason`, `reported_by`, `resolution_status`, `resolved_by`, `resolution_notes`):
- **Entry:** Operator or supervisor reports `shortfall`, `damaged_in_staging`, or `tracking_mismatch` (`in_progress → exception_hold`).
- **Existing Placements Preserved:** Any `putaway_placements` already recorded before the hold remain **immutable** and are never silently deleted or reversed.
- **Resolution:** Only non-self `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, or `inventory_controller` may resolve (`resolved_by !== reported_by`):
  - *Stock Found / Reopened:* Transitions `exception_hold → assigned` (if still assigned) or `in_progress` to resume placement.
  - *Damaged / Quarantine:* Routes damaged qty to `quarantine_location_id` and resumes/closes remaining qty.
  - *Confirmed Unexplained Shortfall:* Escalates `adjustment_pending_base_qty` to `WH-06` inventory control.
- **Cancellation While on Hold:** Allowed only for the **unplaced remaining quantity** (`exception_hold → cancelled` if zero placements exist, or `exception_hold → completed` only after remaining qty is placed or formally reconciled by `WH-06`). Every transition and resolution writes to `audit_logs`.

### 15.3 Shortfall & WH-04 Handoff Reconciliation Rules
For every `receipt_line`, five quantities are tracked distinctly:
1. **`accepted_base_qty`:** Immutable accepted quantity from completed WH-04 GRN.
2. **`placed_base_qty`:** Sum of immutable `putaway_placements` physically confirmed in eligible storage locations.
3. **`outstanding_base_qty`:** `accepted_base_qty - placed_base_qty - adjustment_pending_base_qty - reconciled_base_qty` (physically awaiting placement).
4. **`adjustment_pending_base_qty`:** Missing/shortfall quantity confirmed by a non-self supervisor and queued for `WH-06` inventory adjustment.
5. **`reconciled_base_qty`:** Quantity formally adjusted/closed by `WH-06` Inventory Control.

- **Critical Handoff Rule:** A supervisor's approval of a shortfall exception moves quantity into `adjustment_pending_base_qty` — it does **not** mark `receipt_lines.putaway_handoff_status = 'putaway_completed'`.
- `putaway_handoff_status` transitions `awaiting_putaway → putaway_completed` **only when**:
  - `placed_base_qty === accepted_base_qty`, **OR**
  - `placed_base_qty + reconciled_base_qty === accepted_base_qty` (after `WH-06` completes the adjustment).

### 15.4 WH-05 → WH-06 Boundary & Reliability
- **WH-05 → WH-06 Handoff Contract:** WH-05 produces immutable `putaway_placements` (`placement_id`, `task_id`, `receipt_id`, `receipt_line_id`, `warehouse_id`, `client_id`, `product_id`, `source_location_id`, `actual_location_id`, `placed_base_qty`, tracking references, `placed_by`, `placed_at`). `WH-06` consumes each `placement_id` idempotently (unique posting key) to update stock balances and availability.
- **WH-05 Must Never:** Create pickable stock, own inventory balances/availability, or mutate completed `WH-04` GRNs.
- **UX & Audit:** Phase 1 screens (`/putaway`, `/putaway/:taskId`) and audit events (`putaway.create`, `putaway.assign`, `putaway.claim`, `putaway.start`, `putaway.place`, `putaway.complete`, `putaway.exception`, `putaway.resolve`, `putaway.cancel`) enforce atomic locking (`FOR UPDATE` + `version`) and idempotency keys.

---

## 16. Risks and Dependencies

- **Concurrency Risk:** Multiple operators claiming or placing against the same `receipt_line` simultaneously; mitigated by row-level locking and `version` checks.
- **Capacity Calculation Dependency:** Full live-occupancy checks depend on `WH-06` inventory balances; Phase 1 validates incoming placement limits against `locations.max_*`.
- **WH-04 Immutability:** WH-05 updates only `receipt_lines.putaway_handoff_status` and never mutates `receipts`.

---

## 17. Proposed Schema Design & Entity Relationship Review (`M05-C01`)

> **Provisional Notice:** This schema design is **documentation only** (no SQL migrations created) and is derived from the provisional `OQ-WH05-01`–`07` recommendations in Section 14. All `OQ-WH05` decisions remain `proposed` pending Product-Owner approval.

### 17.1 Proposed Entities & Ownership

| Entity | Purpose | Ownership & Mutability |
|---|---|---|
| **`putaway_tasks`** | Operational work unit for moving accepted stock from a WH-04 `receipt_line` into storage. | Owned by WH-05. Mutable through lifecycle (`pending → assigned → in_progress → exception_hold → completed \| cancelled`); terminal states immutable. |
| **`putaway_placements`** | Immutable evidence of a physical placement into a specific destination bin (`actual_location_id`). | Owned by WH-05. **Append-only / immutable** once recorded; consumed idempotently by WH-06. |
| **`putaway_placement_tracking`** | 1:N lot, serial (`qty_base = 1`), and expiry breakdown per `putaway_placement`, preserving WH-04 traceability. | Owned by WH-05. **Append-only / immutable** with parent placement. |
| **`putaway_exceptions`** | Tracks shortfalls, post-receiving damage, or tracking mismatches attached to a task in `exception_hold`. | Owned by WH-05. Mutable until resolved (`pending → approved \| rejected \| escalated_to_wh06`), with non-self resolution. |

### 17.2 Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    CLIENT_WAREHOUSE_ALLOCATIONS ||--o{ PUTAWAY_TASKS : "authorizes (client_id, warehouse_id)"
    RECEIPTS ||--o{ PUTAWAY_TASKS : "sources (receipt_id)"
    RECEIPT_LINES ||--o{ PUTAWAY_TASKS : "materializes (receipt_line_id)"
    LOCATIONS ||--o{ PUTAWAY_TASKS : "source / planned_location"
    USERS ||--o{ PUTAWAY_TASKS : "assigned_to / created_by"
    PUTAWAY_TASKS ||--o{ PUTAWAY_PLACEMENTS : "records 1:N"
    RECEIPT_LINES ||--o{ PUTAWAY_PLACEMENTS : "places accepted qty"
    LOCATIONS ||--o{ PUTAWAY_PLACEMENTS : "actual_location_id"
    PRODUCTS ||--o{ PUTAWAY_PLACEMENTS : "references (product_id, client_id)"
    PUTAWAY_PLACEMENTS ||--o{ PUTAWAY_PLACEMENT_TRACKING : "preserves lot/serial/expiry"
    RECEIPT_LINE_TRACKING ||--o{ PUTAWAY_PLACEMENT_TRACKING : "traces optional source tracking"
    PUTAWAY_TASKS ||--o{ PUTAWAY_EXCEPTIONS : "holds on exception"
    PUTAWAY_PLACEMENTS ||--o| WH06_INVENTORY_LEDGER : "future idempotent consumer (placement_id)"
```

### 17.3 Relationship & Foreign-Key Specification

| Parent | Child | Cardinality | Foreign Key & Scope | Required | On Delete / Update |
|---|---|---|---|---|---|
| `client_warehouse_allocations` | `putaway_tasks` | `1 : N` | `(client_id, warehouse_id)` → `(client_id, warehouse_id)` | Yes | `ON DELETE RESTRICT` |
| `receipts` | `putaway_tasks` | `1 : N` | `receipt_id` → `receipts(id)` | Yes | `ON DELETE RESTRICT` |
| `receipt_lines` | `putaway_tasks` | `1 : N` | `receipt_line_id` → `receipt_lines(id)` | Yes | `ON DELETE RESTRICT` |
| `locations` | `putaway_tasks` | `1 : N` | `(source_location_id, warehouse_id)` & `(planned_location_id, warehouse_id)` → `locations(id, warehouse_id)` (`uq_locations_id_wh`) | Source: Yes; Planned: No | `ON DELETE RESTRICT` |
| `users` | `putaway_tasks` | `1 : N` | `created_by`, `assigned_to`, `cancelled_by` → `users(id)` | `created_by`: Yes | `ON DELETE RESTRICT` |
| `putaway_tasks` | `putaway_placements` | `1 : N` | `task_id` → `putaway_tasks(id)` | Yes | `ON DELETE RESTRICT` |
| `receipt_lines` | `putaway_placements` | `1 : N` | `receipt_line_id` → `receipt_lines(id)` | Yes | `ON DELETE RESTRICT` |
| `products` | `putaway_placements` | `1 : N` | `(product_id, client_id)` → `products(id, client_id)` (`uq_products_id_client`) | Yes | `ON DELETE RESTRICT` |
| `locations` | `putaway_placements` | `1 : N` | `(actual_location_id, warehouse_id)` → `locations(id, warehouse_id)` | Yes | `ON DELETE RESTRICT` |
| `putaway_placements` | `putaway_placement_tracking` | `1 : N` | `placement_id` → `putaway_placements(id)` | Yes | `ON DELETE CASCADE` (immutable once committed) |
| `receipt_line_tracking` | `putaway_placement_tracking` | `1 : N` | `source_tracking_id` → `receipt_line_tracking(id)` | No | `ON DELETE RESTRICT` |
| `putaway_tasks` | `putaway_exceptions` | `1 : N` | `task_id` → `putaway_tasks(id)` | Yes | `ON DELETE RESTRICT` |

### 17.4 Field-Level Data Dictionary

#### A. `putaway_tasks`
| Column | Type | Nullability / Default | Notes & Constraints |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `task_number` | `VARCHAR(48)` | `NOT NULL` | `UNIQUE (warehouse_id, task_number)` (e.g., `PUT-YYYYMMDD-XXXX`) |
| `warehouse_id` | `UUID` | `NOT NULL` | Warehouse scope; FK via `(client_id, warehouse_id)` |
| `client_id` | `UUID` | `NOT NULL` | Client ownership; FK to `client_warehouse_allocations` |
| `receipt_id` | `UUID` | `NOT NULL` | FK to `receipts(id)` (must be `status = 'completed'`) |
| `receipt_line_id` | `UUID` | `NOT NULL` | FK to `receipt_lines(id)` |
| `source_location_id` | `UUID` | `NOT NULL` | Snapshot of `receipts.receiving_location_id`; FK to `locations(id, warehouse_id)` |
| `planned_location_id` | `UUID` | `NULL` | Optional suggested destination; FK to `locations(id, warehouse_id)` |
| `status` | `VARCHAR(24)` | `NOT NULL DEFAULT 'pending'` | `pending \| assigned \| in_progress \| exception_hold \| completed \| cancelled` |
| `priority` | `VARCHAR(16)` | `NOT NULL DEFAULT 'normal'` | `normal \| high \| urgent` |
| `target_qty_base` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (target_qty_base > 0)`; capped by unallocated `receipt_lines.accepted_base_qty` |
| `placed_qty_base` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | `CHECK (placed_qty_base >= 0 AND placed_qty_base <= target_qty_base)` |
| `adjustment_pending_qty_base` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | `CHECK (adjustment_pending_qty_base >= 0)`; shortfall escalated to WH-06 |
| `reconciled_qty_base` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | `CHECK (reconciled_qty_base >= 0)`; updated only on WH-06 reconciliation |
| `assigned_to` | `UUID` | `NULL` | FK to `users(id)` |
| `assigned_at` | `TIMESTAMPTZ` | `NULL` | |
| `started_at` | `TIMESTAMPTZ` | `NULL` | |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | |
| `cancelled_at` | `TIMESTAMPTZ` | `NULL` | |
| `cancel_reason` | `TEXT` | `NULL` | Required when `status = 'cancelled'` |
| `idempotency_key` | `VARCHAR(128)` | `NULL` | Prevents duplicate task materialization |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1` | Optimistic concurrency counter |
| `created_by` | `UUID` | `NOT NULL` | FK to `users(id)` |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

#### B. `putaway_placements` (Immutable Physical Placement Evidence)
| Column | Type | Nullability / Default | Notes & Constraints |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` — **Stable idempotency key for WH-06 ledger posting** |
| `task_id` | `UUID` | `NOT NULL` | FK to `putaway_tasks(id)` |
| `receipt_line_id` | `UUID` | `NOT NULL` | FK to `receipt_lines(id)` |
| `warehouse_id` | `UUID` | `NOT NULL` | |
| `client_id` | `UUID` | `NOT NULL` | |
| `product_id` | `UUID` | `NOT NULL` | Composite FK `(product_id, client_id)` → `products(id, client_id)` |
| `source_location_id` | `UUID` | `NOT NULL` | Composite FK `(source_location_id, warehouse_id)` → `locations(id, warehouse_id)` |
| `planned_location_id` | `UUID` | `NULL` | Composite FK `(planned_location_id, warehouse_id)` → `locations(id, warehouse_id)` |
| `actual_location_id` | `UUID` | `NOT NULL` | Composite FK `(actual_location_id, warehouse_id)` → `locations(id, warehouse_id)` |
| `placed_uom_code` | `VARCHAR(24)` | `NOT NULL` | Composite FK `(product_id, placed_uom_code)` → `product_uoms(product_id, uom_code)` |
| `uom_multiplier_snapshot` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (uom_multiplier_snapshot > 0)` |
| `placed_qty` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (placed_qty > 0)` |
| `placed_base_qty` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (placed_base_qty > 0)` |
| `capacity_override_advisory` | `BOOLEAN` | `NOT NULL DEFAULT false` | True if operator confirmed an `advisory` capacity warning |
| `idempotency_key` | `VARCHAR(128)` | `NULL` | Prevents duplicate placement submission |
| `placed_by` | `UUID` | `NOT NULL` | FK to `users(id)` |
| `placed_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

#### C. `putaway_placement_tracking`
| Column | Type | Nullability / Default | Notes & Constraints |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `placement_id` | `UUID` | `NOT NULL` | FK to `putaway_placements(id) ON DELETE CASCADE` |
| `source_tracking_id` | `UUID` | `NULL` | Optional FK to `receipt_line_tracking(id)` |
| `product_id` | `UUID` | `NOT NULL` | FK to `products(id)` |
| `batch_number` | `VARCHAR(100)` | `NULL` | |
| `serial_number` | `VARCHAR(128)` | `NULL` | `CHECK (serial_number IS NULL OR qty_base = 1)` |
| `expiry_date` | `DATE` | `NULL` | |
| `qty_base` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (qty_base > 0)` |

#### D. `putaway_exceptions`
| Column | Type | Nullability / Default | Notes & Constraints |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `task_id` | `UUID` | `NOT NULL` | FK to `putaway_tasks(id)` |
| `warehouse_id` | `UUID` | `NOT NULL` | |
| `exception_type` | `VARCHAR(32)` | `NOT NULL` | `shortfall \| damaged_in_staging \| tracking_mismatch \| destination_blocked` |
| `affected_qty_base` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (affected_qty_base > 0)` |
| `quarantine_location_id` | `UUID` | `NULL` | Used when `damaged_in_staging` routes stock to quarantine |
| `reason` | `TEXT` | `NOT NULL` | |
| `resolution_status` | `VARCHAR(32)` | `NOT NULL DEFAULT 'pending'` | `pending \| reopened \| quarantined \| escalated_to_wh06 \| rejected` |
| `reported_by` | `UUID` | `NOT NULL` | FK to `users(id)` |
| `resolved_by` | `UUID` | `NULL` | FK to `users(id)`; `CHECK (resolved_by IS NULL OR resolved_by <> reported_by)` |
| `resolved_at` | `TIMESTAMPTZ` | `NULL` | |
| `resolution_notes` | `TEXT` | `NULL` | |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

### 17.5 Quantity & Reconciliation Model
- **Authoritative Source (`WH-04`):** `receipt_lines.accepted_base_qty` (never mutated by WH-05).
- **Task Target (`WH-05`):** `putaway_tasks.target_qty_base` (sum across non-cancelled tasks for a `receipt_line_id` ≤ `accepted_base_qty`).
- **Physically Placed (`WH-05`):** `putaway_tasks.placed_qty_base` = sum of immutable `putaway_placements.placed_base_qty`.
- **Outstanding (Derived):** `target_qty_base - placed_qty_base - adjustment_pending_qty_base - reconciled_qty_base`.
- **Adjustment-Pending & Reconciled (`WH-05` → `WH-06`):** Supervisor shortfall escalation populates `adjustment_pending_qty_base`; only `WH-06` inventory-control completion moves it to `reconciled_qty_base`. `receipt_lines.putaway_handoff_status` transitions to `'putaway_completed'` **only** when `placed_qty_base + reconciled_qty_base === accepted_base_qty`.

### 17.6 Provisional Assumptions & Impact if Rejected
- **If `OQ-WH05-01` changes to auto-enqueue:** A post-GRN hook would create `putaway_tasks` automatically on `receipts.status = 'completed'`, using the same `receipt_line_id` uniqueness/locking guard.
- **If `OQ-WH05-02` changes to 1 task per bin:** `putaway_tasks` would carry `actual_location_id` directly and `putaway_placements` would collapse into `putaway_tasks`.
- **If `OQ-WH05-05` allows supervisor environment/hazard overrides:** `putaway_placements` would require `safety_override_by` + `safety_override_reason` + non-self `CHECK`.

### 17.7 Open Schema Decisions for `M05-C02`
- Resolved in Section 18 below.

---

## 18. Constraints, Indexes & Integrity Rules (`M05-C02`)

> **Scope Notice:** Documentation-only specification. All upstream key references are verified against `0001`, `0003`, `0006`, and `0007`. No upstream tables are modified and no migrations are created in this task.

### 18.1 Constraint Matrix by Entity

| Entity | Primary Key | Foreign Keys (Verified Upstream Keys) | Check Constraints | Unique Constraints / Partial Unique Indexes |
|---|---|---|---|---|
| **`putaway_tasks`** | `id` | `(client_id, warehouse_id)` → `client_warehouse_allocations(client_id, warehouse_id)` (`uq_client_wh_allocation`); `receipt_id` → `receipts(id)`; `receipt_line_id` → `receipt_lines(id)`; `(source_location_id, warehouse_id)` & `(planned_location_id, warehouse_id)` → `locations(id, warehouse_id)` (`uq_locations_id_wh`); `created_by`, `assigned_to`, `cancelled_by` → `users(id)` | `status IN ('pending','assigned','in_progress','exception_hold','completed','cancelled')`; `priority IN ('normal','high','urgent')`; `target_qty_base > 0`; `placed_qty_base >= 0`; `adjustment_pending_qty_base >= 0`; `reconciled_qty_base >= 0`; `placed_qty_base + adjustment_pending_qty_base + reconciled_qty_base <= target_qty_base`; `status <> 'assigned' OR assigned_to IS NOT NULL`; `status <> 'cancelled' OR cancel_reason IS NOT NULL`; `status <> 'completed' OR completed_at IS NOT NULL` | `uq_putaway_tasks_wh_number UNIQUE (warehouse_id, task_number)`; `uq_putaway_tasks_idempotency` on `(warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL`; `uq_putaway_tasks_active_line` on `(receipt_line_id) WHERE status NOT IN ('completed', 'cancelled')` (1 active task per receipt line) |
| **`putaway_placements`** | `id` | `task_id` → `putaway_tasks(id)`; `receipt_line_id` → `receipt_lines(id)`; `(client_id, warehouse_id)` → `client_warehouse_allocations(client_id, warehouse_id)`; `(product_id, client_id)` → `products(id, client_id)` (`uq_products_id_client`); `(product_id, placed_uom_code)` → `product_uoms(product_id, uom_code)` (`uq_product_uoms_product_code`); `(source_location_id, warehouse_id)`, `(planned_location_id, warehouse_id)`, `(actual_location_id, warehouse_id)` → `locations(id, warehouse_id)`; `placed_by` → `users(id)` | `uom_multiplier_snapshot > 0`; `placed_qty > 0`; `placed_base_qty > 0`; `wh06_posting_status IN ('pending', 'posted')`; `wh06_posting_status <> 'posted' OR (wh06_posted_at IS NOT NULL AND wh06_ledger_ref_id IS NOT NULL)` | `uq_putaway_placements_idempotency` on `(task_id, idempotency_key) WHERE idempotency_key IS NOT NULL` |
| **`putaway_placement_tracking`** | `id` | `placement_id` → `putaway_placements(id) ON DELETE CASCADE`; `source_tracking_id` → `receipt_line_tracking(id)`; `product_id` → `products(id)` | `qty_base > 0`; `serial_number IS NULL OR qty_base = 1` | `uq_putaway_placement_serial` on `(placement_id, serial_number) WHERE serial_number IS NOT NULL` |
| **`putaway_exceptions`** | `id` | `task_id` → `putaway_tasks(id)`; `(quarantine_location_id, warehouse_id)` → `locations(id, warehouse_id)`; `reported_by` & `resolved_by` → `users(id)` | `exception_type IN ('shortfall','damaged_in_staging','tracking_mismatch','destination_blocked')`; `affected_qty_base > 0`; `resolution_status IN ('pending','reopened','quarantined','escalated_to_wh06','rejected')`; `resolved_by IS NULL OR resolved_by <> reported_by`; `resolution_status = 'pending' OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL)` | — |

### 18.2 Database vs. Transactional Service Enforcement
Because `receipts(id)` and `receipt_lines(id)` expose single-column primary keys in `0007` (and `0007` is not modified), cross-table ownership invariants are enforced via **combination of DB FKs + Transactional Service Logic**:
- **DB-Enforced:** Warehouse/client allocation (`(client_id, warehouse_id)`), warehouse-consistent locations (`(loc_id, warehouse_id)`), client-consistent product (`(product_id, client_id)`), valid product UOM (`(product_id, placed_uom_code)`), non-self exception resolution (`resolved_by <> reported_by`), serial `qty_base = 1`, and quantity non-negativity/bounds within each row.
- **Transactional Service-Enforced (inside `withTransaction` + `FOR UPDATE`):**
  1. `receipt_line.receipt_id === task.receipt_id` and `receipt.warehouse_id === task.warehouse_id` and `receipt.client_id === task.client_id`.
  2. `receipt.status === 'completed'` and `receipt_line.putaway_handoff_status === 'awaiting_putaway'`.
  3. `placement.product_id === receipt_line.product_id`, `placement.receipt_line_id === task.receipt_line_id`, and `tracking.product_id === placement.product_id`.
  4. Active status & eligibility checks (`warehouses.status = 'active'`, `zones.status = 'active'`, `locations.status = 'active'`, `is_leaf_storable = true`, `is_putaway_eligible = true`, `products.status = 'active'`, `client_warehouse_allocations.is_active = true`).
  5. Environment/hazard compatibility & `capacity_enforcement` (`strict | advisory | none`).

### 18.3 Quantity Integrity Matrix

| Rule | Enforcement Layer | Mechanism |
|---|---|---|
| Positive task & placement quantities | **DB `CHECK`** | `target_qty_base > 0`, `placed_qty > 0`, `placed_base_qty > 0` |
| Base-UOM precision & conversion | **Service / Zod + DB FK** | `placed_base_qty = placed_qty * uom_multiplier_snapshot`; integer enforcement when `products.base_uom = 'unit'` |
| Serial-tracked quantity = 1 | **DB `CHECK` + Service** | `serial_number IS NULL OR qty_base = 1` + service checks `SUM(tracking.qty_base) === placed_base_qty` |
| Placements never exceed `accepted_base_qty` | **Transactional Service** | `SELECT ... FOR UPDATE` on `receipt_lines` & `putaway_tasks`; reject if `SUM(placed_base_qty) + new > accepted_base_qty` |
| Partial / multi-bin totals & outstanding qty | **DB `CHECK` + Derived** | `placed_qty_base + adjustment_pending_qty_base + reconciled_qty_base <= target_qty_base`; `outstanding = target - placed - adjustment_pending - reconciled` |
| Duplicate or inflated reconciliation | **Transactional Service + WH-06 Ref** | `reconciled_qty_base` only incremented via `WH-06` reconciliation reference (`wh06_reconciliation_ref_id`) |

### 18.4 Lifecycle & Immutability Rules
- **Valid Task Transitions:** `pending → assigned | cancelled`; `assigned → in_progress | pending (unassign) | cancelled`; `in_progress → exception_hold | completed | cancelled (only if placed_qty_base = 0)`; `exception_hold → assigned | in_progress | completed (only after WH-06 reconciliation) | cancelled (only if placed_qty_base = 0)`.
- **Immutability Convention (matching `0002` & `0007`):**
  - PostgreSQL `BEFORE UPDATE OR DELETE` trigger on `putaway_placements` and `putaway_placement_tracking`: rejects all `DELETE`s and rejects `UPDATE`s except controlled `wh06_posting_status` (`pending → posted`) + `wh06_posted_at` + `wh06_ledger_ref_id` transition by `WH-06`.
  - PostgreSQL `BEFORE UPDATE OR DELETE` trigger on `putaway_tasks`: rejects mutations when `OLD.status IN ('completed', 'cancelled')`.
  - Completed WH-04 `receipts` remain untouched (`trg_receipts_completed_immutable`); WH-05 updates only `receipt_lines.putaway_handoff_status` (`awaiting_putaway → putaway_completed`) when `placed_qty_base + reconciled_qty_base === accepted_base_qty`.

### 18.5 Concurrency & Idempotency Strategy
- **Duplicate Task Materialization:** `uq_putaway_tasks_active_line` (`WHERE status NOT IN ('completed', 'cancelled')`) + `uq_putaway_tasks_idempotency` + `SELECT ... FOR UPDATE` on `receipt_lines`.
- **Concurrent Task Claims:** `SELECT ... FOR UPDATE` on `putaway_tasks` + optimistic `version = expectedVersion` (`409 CONFLICT` if already claimed).
- **Concurrent Placement / Repeated Completion:** `SELECT ... FOR UPDATE` on `putaway_tasks` + `receipt_lines`, `uq_putaway_placements_idempotency` (replays identical payload, `409` on payload mismatch), and `version` check.
- **WH-06 Deduplication:** `putaway_placements.id` + `wh06_posting_status = 'pending' → 'posted'` atomic check.

### 18.6 Index Specification

| Index Name | Table | Columns & Order | Unique | Partial Predicate | Query Supported & Trade-off |
|---|---|---|---|---|---|
| `idx_putaway_tasks_wh_queue` | `putaway_tasks` | `(warehouse_id, status, priority, created_at)` | No | — | Warehouse putaway queue sorted by priority/age; low write overhead. |
| `idx_putaway_tasks_assignee` | `putaway_tasks` | `(assigned_to, status)` | No | `WHERE assigned_to IS NOT NULL` | Operator "My Tasks" queue; partial keeps index small. |
| `idx_putaway_tasks_receipt_line` | `putaway_tasks` | `(receipt_line_id)` | No | — | Task history & reconciliation per `receipt_line`. |
| `uq_putaway_tasks_active_line` | `putaway_tasks` | `(receipt_line_id)` | **Yes** | `WHERE status NOT IN ('completed', 'cancelled')` | Prevents duplicate active tasks per receipt line. |
| `uq_putaway_tasks_idempotency` | `putaway_tasks` | `(warehouse_id, idempotency_key)` | **Yes** | `WHERE idempotency_key IS NOT NULL` | Idempotent task creation replay/mismatch detection. |
| `idx_putaway_placements_task` | `putaway_placements` | `(task_id, placed_at)` | No | — | Placement history on Task Execution screen. |
| `idx_putaway_placements_line` | `putaway_placements` | `(receipt_line_id)` | No | — | Sum of placed quantities per receipt line. |
| `idx_putaway_placements_wh06_pending` | `putaway_placements` | `(warehouse_id, placed_at)` | No | `WHERE wh06_posting_status = 'pending'` | Future WH-06 ingestion queue; shrinks to 0 as posted. |
| `uq_putaway_placements_idempotency` | `putaway_placements` | `(task_id, idempotency_key)` | **Yes** | `WHERE idempotency_key IS NOT NULL` | Idempotent placement submission. |
| `uq_putaway_placement_serial` | `putaway_placement_tracking` | `(placement_id, serial_number)` | **Yes** | `WHERE serial_number IS NOT NULL` | Prevents duplicate serials on one placement. |
| `idx_putaway_tracking_lot_exp` | `putaway_placement_tracking` | `(product_id, batch_number, expiry_date)` | No | — | Lot/expiry traceability lookups. |
| `idx_putaway_exceptions_wh_status` | `putaway_exceptions` | `(warehouse_id, resolution_status, created_at)` | No | — | Supervisor exception-hold review queue. |

### 18.7 Planned Destination vs. Actual Placement Decision
- `putaway_tasks.planned_location_id` is an **optional initial target / suggestion** (nullable) and may be updated by a supervisor while the task is open.
- `putaway_placements.actual_location_id` is the **authoritative, immutable physical placement destination**.
- `putaway_placements.planned_location_id` stores a **point-in-time snapshot** of `putaway_tasks.planned_location_id` when the placement is recorded, ensuring later task-level updates never contradict historical placement evidence.

### 18.8 WH-06 Reconciliation Evidence Requirements
- `putaway_placements` includes `wh06_posting_status` (`pending | posted`), `wh06_posted_at`, and `wh06_ledger_ref_id` (`UUID` nullable).
- `putaway_exceptions` (when `resolution_status = 'escalated_to_wh06'`) and `putaway_tasks` store `wh06_reconciliation_ref_id` (`UUID` nullable) populated only when `WH-06` completes the authoritative adjustment.
- A WH-05 supervisor approval alone sets `adjustment_pending_qty_base`, **never** `reconciled_qty_base` or `putaway_completed`. Failed downstream WH-06 postings remain `wh06_posting_status = 'pending'` for safe idempotent retry via `putaway_placements.id`.

---

## 19. Consolidated Schema & Approval Readiness (`M05-C03`)

> **Approval Status:** **Approved** — Product Owner formally approved `OQ-WH05-01`–`07` and all Quantity Safety Conditions on `2026-11-25`. Migration `0009_wh05_putaway_storage.sql` and `M05-D01` backend implementation are now authorized.

### 19.1 Reconciled & Consolidated Entity Summary (Resolving Section 17 & 18 Deltas)
- **`putaway_tasks`:** Consolidated to include `cancelled_by` (`UUID NULL REFERENCES users(id) ON DELETE RESTRICT`, resolving Section 17.3/17.4 mismatch) and `wh06_reconciliation_ref_id` (`UUID NULL`, proposed integration field from Section 18.8).
- **`putaway_placements`:** Immutable physical placement evidence; includes `planned_location_id` (point-in-time snapshot), `actual_location_id`, `wh06_posting_status` (`pending | posted`), `wh06_posted_at`, and `wh06_ledger_ref_id`.
- **`putaway_placement_tracking`:** Immutable 1:N lot, serial (`qty_base = 1`), and expiry breakdown per placement.
- **`putaway_exceptions`:** Exception-hold records attached to `putaway_tasks`, including `quarantine_location_id`, non-self `resolved_by <> reported_by`, and `wh06_reconciliation_ref_id`.

### 19.2 Product-Owner Decision Matrix (`OQ-WH05-01`–`07`)

| ID | Exact Decision Summary | Current Status | Approval Evidence | Schema Impact if Changed / Rejected |
|---|---|---|---|---|
| **`OQ-WH05-01`** | Controlled `awaiting_putaway` queue authoritative; auto-enqueue deferred | `approved` | PO Decision Lock (`2026-11-25`) | If auto-enqueue required later, add post-GRN hook (no table change). |
| **`OQ-WH05-02`** | 1 `putaway_task` per `receipt_line` with 1:N `putaway_placements` | `approved` | PO Decision Lock (`2026-11-25`) | Locked for `0009_wh05_putaway_storage.sql`. |
| **`OQ-WH05-03`** | Hybrid supervisor assign + operator self-claim | `approved` | PO Decision Lock (`2026-11-25`) | Locked for `M05-D01` API/service. |
| **`OQ-WH05-04`** | `receiving_operator` + `picking_operator` execute; no new role | `approved` | PO Decision Lock (`2026-11-25`) | Locked in canonical `WH05_*_ROLES`. |
| **`OQ-WH05-05`** | Environment/hazard/ownership hard-blocked (zero override); WH-01 capacity honored | `approved` | PO Decision Lock (`2026-11-25`) | Locked; no safety override columns needed. |
| **`OQ-WH05-06`** | Shortfalls use `exception_hold` + WH-06 escalation; GRN immutable | `approved` | PO Decision Lock (`2026-11-25`) | Locked for `putaway_exceptions` & WH-06 boundary. |
| **`OQ-WH05-07`** | Strict 3-way separation (`placements` → `putaway_completed` → WH-06) | `approved` | PO Decision Lock (`2026-11-25`) | Locked; placement & handoff idempotent. |

### 19.3 Consolidated Quantity Accounting & Completion Condition
- `accepted_base_qty` (WH-04 authoritative) ≥ `SUM(target_qty_base)` across non-cancelled tasks.
- `outstanding_qty_base = target_qty_base - placed_qty_base - adjustment_pending_qty_base - reconciled_qty_base` (derived, ≥ 0).
- **Task Completion:** `putaway_tasks.status = 'completed'` iff `placed_qty_base + reconciled_qty_base === target_qty_base`.
- **WH-04 Handoff Completion:** `receipt_lines.putaway_handoff_status = 'putaway_completed'` iff `SUM(placed_qty_base + reconciled_qty_base) === receipt_lines.accepted_base_qty`.

### 19.4 WH-06 Reference Classification (No WH-06 Tables/FKs Invented)
- `wh06_posting_status`, `wh06_posted_at`, `wh06_ledger_ref_id` (`putaway_placements`), and `wh06_reconciliation_ref_id` (`putaway_tasks`, `putaway_exceptions`) are **Proposed integration fields** (`UUID`/`VARCHAR`/`TIMESTAMPTZ` without FK targets until `WH-06` is designed).

### 19.5 Planned Destination (`planned_location_id`) Final Rule
- **Advisory / optional initial target** on `putaway_tasks` (`NULL` allowed). May be updated by `WH05_MANAGE_ROLES` (`warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`) with `audit_logs` attribution.
- `putaway_placements.actual_location_id` is always authoritative; `putaway_placements.planned_location_id` snapshots the task's planned location at placement time. Task completion never requires `actual_location_id === planned_location_id`.

### 19.6 Migration-Readiness Checklist (Target: `0009_wh05_putaway_storage.sql`)
- [x] **Confirmed:** Upstream keys verified (`0001`, `0003`, `0006`, `0007`), no cross-table `CHECK` constraints, 12-index plan, DB vs. service enforcement boundary, and immutability trigger convention (`pg-mem` exclusion needed in non-WH05 tests, live Postgres trigger tests required).
- [ ] **Blocking Migration `0009`:** Explicit Product-Owner sign-off on `OQ-WH05-01`–`07` (especially `OQ-WH05-02` table cardinality and `OQ-WH05-05` override columns).
- **Required Phase D Tests:** Migration `0009` idempotency, immutability triggers, concurrent claim/placement locking (`FOR UPDATE` + `version`), idempotency key replay/mismatch (`409`), non-self exception resolution, `putaway_completed` reconciliation gate, and WH-01/02/03 eligibility checks.
