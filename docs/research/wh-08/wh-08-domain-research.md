# WH-08 · Order & Fulfillment
## M08-A01 — Domain Research & Existing-State Audit

**Status:** `M08-A01` Complete (Domain Research & Existing-State Audit)  
**Next Checkpoint:** `M08-B01` — Order & Fulfillment Workflows & Business Rules *(not started; awaiting review and explicit authorization)*  
**Scope:** Research and documentation only. No code, Zod contracts, routes, UI, migrations, or `reserved_qty_base` mutations are authorized in this checkpoint.

---

## 1. Executive Summary

An audit of the repository (`0001`–`0011` migrations, `@ops/contracts`, `@ops/api`, `@ops/web`, and `docs/`) confirms that **no outbound order, reservation, allocation, or fulfillment tables, contracts, APIs, or UI screens exist yet**. However, closed modules **WH-01 through WH-07** explicitly prepared key architectural seams for WH-08:

- **WH-06 (`0010_wh06_inventory_control.sql`):** Defines `inventory_balances.reserved_qty_base NUMERIC(14,4) NOT NULL DEFAULT 0` and `chk_inv_bal_non_neg (reserved_qty_base >= 0 AND reserved_qty_base <= on_hand_qty_base)`. Currently `reserved_qty_base = 0` everywhere; WH-08 is the designated owner of inventory reservations.
- **WH-01 (`0001_wh01_warehouse_location_setup.sql`):** Defines `locations.is_picking_eligible` and `locations.is_dispatch_eligible` (auto-enabled for `'dispatch'` and `'staging'` location types in `wh01.service.ts`).
- **WH-03 (`0006_wh03_product_master.sql`):** Defines `products.picking_rule` (`'FIFO' | 'FEFO' | 'LIFO'`), `min_remaining_shelf_life_days`, `track_batch`, `track_serial`, `track_expiry`, and `product_uoms`.
- **WH-07 (`0011_wh07_replenishment_internal_movement.sql`):** Keeps forward-pick bins stocked and reads `available_qty_base = on_hand_qty_base - reserved_qty_base` so internal movements never touch reserved stock.

WH-08 will own **outbound order intake, inventory reservation/allocation (`reserved_qty_base`), backorder/shortage handling, release-to-picking handoff, and fulfillment status tracking**, handing off released pick work to **WH-09 (Picking, Packing & Dispatch)**.

---

## 2. Existing-State Repository Audit *(Confirmed Repository Facts)*

| Area | Files Inspected | Confirmed State |
|---|---|---|
| Migrations | `backend/src/db/migrations/0001`–`0011` | Zero outbound order, reservation, or shipment tables exist. `0010` defines `inventory_balances.reserved_qty_base` (currently always `0`). |
| WH-01 Locations | `0001_wh01_warehouse_location_setup.sql`, `wh01.service.ts` | `is_picking_eligible`, `is_dispatch_eligible`, `location_type` (`storage`, `dispatch`, `staging`, etc.). |
| WH-02 Clients | `0003_wh02_client_contract_setup.sql` | `clients(status)` and `client_warehouse_allocations(client_id, warehouse_id, is_active)`. |
| WH-03 Products | `0006_wh03_product_master.sql` | `base_uom`, `picking_rule` (`FIFO \| FEFO \| LIFO`), `min_remaining_shelf_life_days`, tracking flags, `product_uoms`. |
| WH-06 Inventory | `0010_wh06_inventory_control.sql`, `wh06.repository.ts`, `wh06.service.ts` | `availableQtyBase = on_hand_qty_base - reserved_qty_base`; `stock_state IN ('available', 'quarantined', 'blocked', 'damaged')`; `chk_inv_bal_non_neg` prevents `reserved > on_hand`. |
| WH-07 Movements | `0011_wh07_replenishment_internal_movement.sql`, `wh07.repository.ts` | Reads `on_hand_qty_base - reserved_qty_base` for all transfers and replenishment; never mutates `reserved_qty_base`. |
| Discovery Workbook | `docs/research/warehouse-operations-deep-dive-workbook.md` | Early discovery notes (legacy `WH-13` / `WH-17` numbering) covering order intake, duplicate detection, partial allocation, backorders, and cancellation risks. |
| Pending Register | `docs/governance/RBAC_MATRIX.md`, `phase-status-and-roadmap.md` | Cross-module RBAC API read/execute overlaps (`WH03/05/06/07_READ_ROLES`, `wh06.routes.ts:219`) and unconfigured browser E2E runner remain preserved. |

---

## 3. Domain Research Findings *(Industry Practices vs. Existing Implementation)*

### 3.1 Order Intake & Validation *(Research — Not Implemented)*
- **Order Types:** Standard customer/sales orders, outbound transfer orders, or return-to-vendor orders, scoped strictly to one `(warehouse_id, client_id)` pair (`client_warehouse_allocations`).
- **Duplicate Prevention:** External `order_reference` / `idempotency_key` uniqueness per `(warehouse_id, client_id)` prevents duplicate order creation on API retries.
- **Line Integrity:** Order lines specify `product_id`, ordered `uom_code` + `qty` (converted to `ordered_qty_base` via WH-03 `product_uoms`), optional requested batch/serial/min-shelf-life, and ship-to / carrier metadata.

### 3.2 Reservation & Allocation Model *(Research — Seam Exists in WH-06)*
- **Two-Level Reservation Practice:**
  1. **Soft Reservation (Order/SKU-level)** vs. **Hard Allocation (Bin/Lot/Serial-level on `inventory_balances`):** Hard allocation locks specific `inventory_balances` rows (`is_picking_eligible = true`, `stock_state = 'available'`, respecting `products.picking_rule` `FEFO`/`FIFO`/`LIFO` and `min_remaining_shelf_life_days`) by incrementing `inventory_balances.reserved_qty_base` inside a `FOR UPDATE` transaction.
  2. **WH-06 / WH-07 Protection:** Because `0010` enforces `reserved_qty_base <= on_hand_qty_base`, incrementing `reserved_qty_base` immediately reduces `availableQtyBase` for WH-06 adjustments/state transitions and WH-07 transfers.
- **Partial Allocation & Backorders:** When `availableQtyBase < ordered_qty_base`, orders may either (a) fail allocation (`all_or_nothing`), (b) partially allocate available stock and mark the remainder `backordered`, or (c) allocate at release time.

### 3.3 Release-to-Picking Handoff (`WH-08 → WH-09`) & Status Tracking *(Research)*
- Typical outbound lifecycle: `draft → confirmed → allocated (or partially_allocated / backordered) → released_to_picking → picking_in_progress → packed → dispatched (shipped) | cancelled`.
- WH-08 owns up to `released_to_picking` (and tracks downstream `picking_in_progress → dispatched` status updates from WH-09), while **WH-09** owns pick waves/lists, packing, and carrier dispatch (`on_hand_qty_base` & `reserved_qty_base` deduction on pick/dispatch).
- **Cancellation & Unreservation:** Cancelling an allocated (not yet picked) order must atomically decrement `inventory_balances.reserved_qty_base` and record immutable reservation-release audit/ledger events.

---

## 4. Dependencies & Operational Constraints

| Module | Dependency / Constraint for WH-08 |
|---|---|
| **WH-01 (`0001`)** | Active `warehouse_id`; `is_picking_eligible = true` for allocatable bins; `is_dispatch_eligible` for staging/dispatch docks. |
| **WH-02 (`0003`)** | Active `client_id` and active `client_warehouse_allocations(client_id, warehouse_id)`. |
| **WH-03 (`0006`)** | Active `products`, `base_uom`, `product_uoms`, `picking_rule` (`FIFO`/`FEFO`/`LIFO`), `min_remaining_shelf_life_days`, batch/serial/expiry rules. |
| **WH-06 (`0010`)** | `inventory_balances.reserved_qty_base` (`CHECK reserved_qty_base <= on_hand_qty_base`); deterministic `FOR UPDATE` locking; any reservation/dispatch ledger `movement_type` extension must be additive. |
| **WH-07 (`0011`)** | Internal transfers/replenishment read `on_hand_qty_base - reserved_qty_base`; if pick-face stock is short during WH-08 allocation, WH-07 replenishment may be needed. |
| **WH-09 (Unstarted)** | Downstream consumer of released orders/allocations for picking, packing, and dispatch. |

---

## 5. Risks & Edge Cases

1. **Allocation vs. Pick-Face Replenishment Race:** Allocating directly from reserve bins vs. only `is_picking_eligible = true` bins affects whether WH-07 replenishment must run before allocation or whether WH-08 allocates across all `available` storage bins.
2. **Concurrent Allocation Contention:** Multiple orders allocating the same popular SKU simultaneously require deterministic `FOR UPDATE` balance locking to prevent over-reservation (`reserved_qty_base > on_hand_qty_base`).
3. **Order Cancellation / Modification After Release:** Modifying or cancelling an order once WH-09 picking has started creates physical/system divergence if not strictly gated.
4. **Expiry / Shelf-Life Violations:** `FEFO` / `min_remaining_shelf_life_days` must exclude expired or near-expiry stock from allocation.

---

## 6. Open Product Owner Questions (`OQ-WH08-01` – `OQ-WH08-08`)

1. **OQ-WH08-01 — Allocation Granularity:** Should WH-08 perform **hard bin/lot/serial allocation** directly on `inventory_balances.reserved_qty_base`, or SKU-level soft reservation first?
2. **OQ-WH08-02 — Partial Allocation & Backorder Policy:** When stock is insufficient, should WH-08 allow **partial allocation + backorder**, or enforce all-or-nothing per order / per line?
3. **OQ-WH08-03 — Allocatable Location Scope:** Should WH-08 allocate only from `is_picking_eligible = true` bins, or from any `available` storage bin (falling back to reserve)?
4. **OQ-WH08-04 — Picking Rule & Shelf-Life Enforcement:** Should allocation strictly enforce `products.picking_rule` (`FEFO`/`FIFO`/`LIFO`) and `min_remaining_shelf_life_days` (with or without supervisor override)?
5. **OQ-WH08-05 — Order Modification & Cancellation Rules:** Can orders be edited after `confirmed` / `allocated`, and how is cancellation handled once `released_to_picking`?
6. **OQ-WH08-06 — Ledger Tracking for Reservations:** Should reservations/releases write immutable reservation-event rows (or WH-06 ledger entries), while physical `on_hand_qty_base` deduction occurs only in WH-09 pick/dispatch?
7. **OQ-WH08-07 — Priority & Wave Grouping:** Does WH-08 Phase 1 include order priority (`normal | high | urgent`) and/or wave/batch release grouping, or single-order release first?
8. **OQ-WH08-08 — Role & Approval Matrix:** Which canonical roles in `roles.ts` may create/confirm orders, trigger allocation/release, override shelf-life, or cancel allocated orders?

---

## 7. Recommended Next Checkpoint

- **`M08-B01` — Order & Fulfillment Workflows & Business Rules** *(not started; awaiting review and explicit authorization)*.


---

# Part II — M08-B01: Order & Fulfillment Workflows & Business Rules

**Status:** `M08-B01` Complete (**Proposed / Pending PO Decision Lock `M08-B02`**)  
**Next Checkpoint:** `M08-B02` — Product Owner Decision Lock & Workflow Approval *(not started; awaiting review and explicit authorization)*  
**Evidence Rule:** All workflows and rules below are **proposed** based on WH-01–WH-07 boundaries and industry WMS practices. Recommendations are **not** approvals; `OQ-WH08-01`–`08` remain awaiting explicit PO sign-off.

---

## 8. Proposed Order & Line Lifecycles

- **Outbound Order Header Statuses:**
  `draft → confirmed → allocated | partially_allocated | backordered → released_to_picking → [WH-09 handoff: picking_in_progress → packed → dispatched] | cancelled`
- **Outbound Order Line Statuses:**
  `open → allocated | partially_allocated | backordered → released → fulfilled | cancelled`

---

## 9. Detailed Workflow Specifications (A – H)

### Workflow A — Order Creation, Validation & Idempotency *(Proposed)*
- **Actors:** `WH08_MANAGE_ROLES` (proposed: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`).
- **Preconditions:** Warehouse is `active`, client is `active`, `client_warehouse_allocations(client_id, warehouse_id)` is `active`, all line products are `active` for that `client_id`, and `ordered_qty > 0` in a configured `product_uoms` UOM.
- **State Transitions:** `→ draft` (or directly `confirmed` if auto-confirm flag set).
- **Validations:** `(warehouse_id, client_id, order_reference)` uniqueness; `idempotency_key` + `request_fingerprint` replay protection; `ordered_base_qty = roundQty(ordered_qty * uom_multiplier)` (integer for `unit` products); explicit tracking filter validation if batch/serial requested.
- **Failure Paths:** Duplicate `order_reference` or fingerprint mismatch → `409 CONFLICT`; inactive client/product/warehouse → `409 CONFLICT`; invalid UOM → `400 VALIDATION_ERROR`.
- **Audit & Downstream:** Immutable `audit_logs` (`order_created`); zero inventory (`reserved_qty_base`) impact in `draft`.

### Workflow B — Order Confirmation *(Proposed)*
- **Actors:** `WH08_MANAGE_ROLES`.
- **Preconditions:** Order is `draft` with ≥ 1 line.
- **State Transitions:** `draft → confirmed` (optimistic `version` check).
- **Validations:** Re-verifies warehouse, client allocation, and product active status.
- **Failure Paths:** Empty order or stale `version` → `409 CONFLICT`.
- **Audit & Downstream:** `audit_logs` (`order_confirmed`); makes order eligible for allocation (Workflow C).

### Workflow C — Inventory Allocation, Shortage Handling & Backorders *(Proposed)*
- **Actors:** `WH08_MANAGE_ROLES` (explicit on-demand `POST /api/v1/orders/:orderId/allocate`).
- **Preconditions:** Order is `confirmed`, `partially_allocated`, or `backordered`.
- **State Transitions:**
  - All lines 100% allocated → `allocated`
  - Some qty allocated, remainder short → `partially_allocated` (short lines `partially_allocated` or `backordered`)
  - Zero qty allocated → `backordered` (or `409` if `OQ-WH08-02` chooses all-or-nothing)
- **Validations:** Locks candidate `inventory_balances` rows `FOR UPDATE` in deterministic `(location_id, id)` order; filters `stock_state = 'available'`, `(on_hand_qty_base - reserved_qty_base) > 0`, active `locations`, and `OQ-WH08-03` location scope (`is_picking_eligible = true` or fallback reserve). Increments `inventory_balances.reserved_qty_base` (`reserved_qty_base <= on_hand_qty_base` enforced by `chk_inv_bal_non_neg`).
- **Failure Paths:** Concurrent depletion rolls back or allocates remaining available qty; `idempotency_key` prevents duplicate allocation.
- **Audit & Downstream:** Creates immutable `order_allocations` + `reservation_events` (`allocate`) + `audit_logs`. WH-06/WH-07 see reduced `availableQtyBase = on_hand_qty_base - reserved_qty_base` immediately.

### Workflow D — Picking-Rule (`FEFO`/`FIFO`/`LIFO`) & Shelf-Life Enforcement *(Proposed)*
- **Actors:** System allocation engine; `WH08_MANAGE_ROLES` for optional shelf-life override (`OQ-WH08-04`).
- **Preconditions:** Product defines `picking_rule` (`0006`) and optional `min_remaining_shelf_life_days`.
- **Validations:**
  - `FEFO`: orders `inventory_balances` by `expiry_date ASC NULLS LAST, first_received_at ASC`.
  - `FIFO`: `first_received_at ASC`.
  - `LIFO`: `first_received_at DESC`.
  - Excludes lots where `expiry_date < CURRENT_DATE + min_remaining_shelf_life_days` unless explicit override with `override_reason` is permitted (`OQ-WH08-04`).
- **Failure Paths:** No compliant lot available → line stays `backordered` / `short_shelf_life`.
- **Audit & Downstream:** Records `picking_rule` snapshot and any `shelf_life_override_reason` in `audit_logs`.

### Workflow E — WH-07 Replenishment Coordination *(Proposed)*
- **Actors:** `WH08_MANAGE_ROLES` / `WH07_MANAGE_ROLES`.
- **Preconditions:** Allocation finds insufficient `availableQtyBase` in `is_picking_eligible = true` pick faces while reserve storage holds `available` stock.
- **Behavior:** If `OQ-WH08-03` restricts allocation to `is_picking_eligible = true` bins, WH-08 flags `needs_replenishment` shortage metadata so supervisors can trigger WH-07 `POST /api/v1/replenishment/evaluate` before re-allocating. WH-08 never mutates WH-07 tasks directly.

### Workflow F — Order Modification, Unallocation & Cancellation *(Proposed)*
- **Actors:** `WH08_MANAGE_ROLES`.
- **Preconditions:** Modification permitted only in `draft` (or `confirmed` before allocation per `OQ-WH08-05`); cancellation permitted in `draft`, `confirmed`, `allocated`, `partially_allocated`, `backordered` (and blocked once `released_to_picking` or requires exception/return per `OQ-WH08-05`).
- **State Transitions:** `→ cancelled` (with mandatory `cancel_reason`), or `allocated → confirmed` (explicit unallocate).
- **Validations:** Locks allocated `inventory_balances` `FOR UPDATE` in deterministic order and decrements `reserved_qty_base` by exact allocated quantity (`>= 0`).
- **Audit & Downstream:** Writes `reservation_events` (`release`) + `audit_logs` (`order_cancelled` / `order_unallocated`); immediately restores `availableQtyBase` for WH-06/WH-07/other WH-08 orders.

### Workflow G — Release-to-Picking Handoff (`WH-08 → WH-09`) *(Proposed)*
- **Actors:** `WH08_MANAGE_ROLES`.
- **Preconditions:** Order is `allocated` (or `partially_allocated` if partial release is permitted).
- **State Transitions:** `allocated | partially_allocated → released_to_picking`; lines transition to `released`.
- **Validations:** Optimistic `version` check; verifies all released allocations still satisfy `reserved_qty_base <= on_hand_qty_base`.
- **Audit & Downstream:** `audit_logs` (`order_released_to_picking`); exposes `released` order + bin/lot/serial allocation lines as the immutable handoff boundary for future **WH-09** (Picking, Packing & Dispatch).

### Workflow H — Exception Handling, Approvals & Scope *(Proposed)*
- **Warehouse & Client Scope:** Every endpoint enforces `requireRole(...)` + `assertWarehouseScope(...)` / `getEffectiveWarehouseIds(...)`; cross-warehouse or cross-client allocation is strictly prohibited.
- **Exceptions:** `insufficient_stock`, `shelf_life_expired`, `allocation_conflict`, `post_release_cancel_blocked`. Any manual shelf-life override or cancellation requires `reason` and `audit_logs`.

---

## 10. Proposed Role & Permission Matrix (`roles.ts` Canonical 9 Roles)

| Role | Read Orders & Allocations (`WH08_READ_ROLES`) | Create / Confirm / Allocate / Release / Cancel (`WH08_MANAGE_ROLES`) | Shelf-Life Override |
|---|:---:|:---:|:---:|
| `warehouse_admin` | Yes | Yes | Yes |
| `warehouse_manager` | Yes | Yes | Yes |
| `operations_supervisor` | Yes | Yes | Yes |
| `inventory_controller` | Yes | Yes | Yes |
| `warehouse_owner` | Yes | No | No |
| `finance_manager` | Yes | No | No |
| `picking_operator` | Yes (scoped) | No | No |
| `receiving_operator` | No | No | No |
| `viewer` | Yes | No | No |

*(Note: Preserves existing cross-module RBAC pending register from `RBAC_MATRIX.md` without modifying closed `WH-01`–`WH-07` decisions.)*

---

## 11. Product Owner Decision Pack (`OQ-WH08-01` – `OQ-WH08-08`)

| ID | Options | Operational & Technical Implications | Recommended Option & Rationale | Dependencies & Risks | Status |
|---|---|---|---|---|---|
| **OQ-WH08-01** | **A:** Hard bin/lot/serial allocation on `inventory_balances.reserved_qty_base`<br>**B:** SKU-level soft reservation first | **A** integrates directly with `0010` `reserved_qty_base` and gives WH-09 exact bin/lot/serial pick instructions.<br>**B** requires a second allocation pass before WH-09. | **Option A** — Uses existing `0010` `reserved_qty_base` seam cleanly and prevents double-commitment at the bin level. | Requires deterministic `FOR UPDATE` balance locking. | `RECOMMENDED — AWAITING PO APPROVAL` |
| **OQ-WH08-02** | **A:** Partial allocation + `backordered` remainder<br>**B:** All-or-nothing per order | **A** keeps warehouse throughput moving when 1 of 5 lines is short.<br>**B** stalls entire orders on minor shortages. | **Option A** — Support partial allocation + `backordered` status (with optional `allowPartial` flag on order). | Partial release requires clear `partially_allocated` status. | `RECOMMENDED — AWAITING PO APPROVAL` |
| **OQ-WH08-03** | **A:** Allocate `is_picking_eligible = true` bins first, fallback to `available` storage bins (or pick-only)<br>**B:** Strict `is_picking_eligible = true` only | **A** prevents blocking urgent orders if WH-07 replenishment hasn't run yet.<br>**B** enforces strict pick-face-only picking and relies on WH-07 first. | **Option B (Strict `is_picking_eligible = true` first)** or **Option A with fallback flag** — Recommend **Strict `is_picking_eligible = true`** for Phase 1 so WH-07 replenishment remains authoritative, with shortage alert if reserve has stock. | Risk of allocation waiting on WH-07 replenishment if pick faces are empty. | `RECOMMENDED — AWAITING PO APPROVAL` |
| **OQ-WH08-04** | **A:** Enforce `picking_rule` + `min_remaining_shelf_life_days` with supervisor override<br>**B:** Hard block with zero override | **A** matches WH-04 shelf-life override pattern while keeping `FEFO`/`FIFO`/`LIFO` default.<br>**B** blocks shipping near-expiry stock even for clearance. | **Option A** — Enforce `picking_rule` & `min_remaining_shelf_life_days` by default; allow `WH08_MANAGE_ROLES` override with mandatory reason. | Audit log required on override. | `RECOMMENDED — AWAITING PO APPROVAL` |
| **OQ-WH08-05** | **A:** Editable in `draft`/`confirmed` (pre-allocation); cancellable up to `allocated` (atomic unreserve); blocked after `released_to_picking`<br>**B:** Allow cancel after `released_to_picking` | **A** prevents physical/system divergence once WH-09 picking begins.<br>**B** requires complex WH-09 pick-task recall. | **Option A** — Edit only pre-allocation; cancel permitted until `released_to_picking` (atomically releasing `reserved_qty_base`). | Post-release cancellation deferred to WH-09 exception/return. | `RECOMMENDED — AWAITING PO APPROVAL` |
| **OQ-WH08-06** | **A:** Immutable WH-08 `reservation_events` table (no WH-06 `on_hand` ledger entry until WH-09 pick/dispatch)<br>**B:** Write WH-06 ledger entries on reserve | **A** keeps `inventory_ledger_entries` strictly for physical `on_hand` changes (`qty_delta_base <> 0` in `0010`).<br>**B** violates `0010` `chk_inv_ledger_qty (qty_delta_base <> 0)` because reserving doesn't change `on_hand`. | **Option A** — Store immutable `reservation_events` in WH-08; WH-06 `inventory_ledger_entries` remains `on_hand` truth. | Preserves `0010` untouched. | `RECOMMENDED — AWAITING PO APPROVAL` |
| **OQ-WH08-07** | **A:** Order `priority` (`normal \| high \| urgent`) + single-order release in Phase 1 (wave grouping in WH-09)<br>**B:** Full wave planning in WH-08 | **A** keeps WH-08 focused on orders & reservations without absorbing WH-09 wave picking.<br>**B** expands scope into WH-09. | **Option A** — Priority on orders + single-order release to WH-09. | Wave grouping cleanly owned by WH-09. | `RECOMMENDED — AWAITING PO APPROVAL` |
| **OQ-WH08-08** | **A:** `WH08_READ_ROLES` (8 roles, excluding `receiving_operator`) & `WH08_MANAGE_ROLES` (`admin`, `manager`, `supervisor`, `controller`) | Separates inbound-only `receiving_operator` from outbound orders while keeping `owner`/`finance`/`viewer` read-only. | **Option A** — Matches `RBAC_MATRIX.md` separation principles. | Preserves existing closed-module RBAC pending register. | `RECOMMENDED — AWAITING PO APPROVAL` |


---

# Part III — M08-B02: Product Owner Decision Lock Pack (**Pending PO Approval**)

**Status:** `M08-B02` **Decision-Locked (`OQ-WH08-01`–`08` Approved by Product Owner on `2026-11-26`)**  
**Next Checkpoint:** `M08-C01` — Schema & Data Model Design *(authorized)*  

---

## 12. Critical Architectural & Concurrency Checks

1. **WH-07 Replenishment vs. WH-08 Reservation Concurrency & Lock Ownership:**
   - **Lock Ownership:** Both WH-07 (`wh07.service.ts`) and WH-08 lock `inventory_balances` rows `FOR UPDATE` in deterministic `(location_id, stock_state, id)` order inside `withTransaction(...)`.
   - **Column Ownership:** WH-07 mutates `on_hand_qty_base` (and reads `on_hand_qty_base - reserved_qty_base`); **WH-08 owns `reserved_qty_base` mutations** and never mutates `on_hand_qty_base`. PostgreSQL `chk_inv_bal_non_neg (reserved_qty_base >= 0 AND reserved_qty_base <= on_hand_qty_base)` enforces mutual safety under concurrency.
2. **Cancellation / Modification After WH-09 Handoff:**
   - Proposed (`OQ-WH08-05` Option A): Order lines are editable only pre-allocation (`draft` / `confirmed`), cancellable up to `allocated` (atomically decrementing `reserved_qty_base`), and **locked against WH-08 edit/cancel once `released_to_picking`** so WH-09 pick execution cannot diverge.
3. **Reservation Release vs. Physical Inventory Ledger Deduction:**
   - `0010_wh06_inventory_control.sql` enforces `chk_inv_ledger_qty (qty_delta_base <> 0)` on `inventory_ledger_entries` (physical `on_hand` movements). Therefore, WH-08 reservations/releases mutate `inventory_balances.reserved_qty_base` and write immutable WH-08 `reservation_events` (`allocate` / `release`), while physical `on_hand_qty_base` deduction + WH-06 ledger posting occur in **WH-09** pick/dispatch.
4. **Role Permissions (View / Manage / Execute / Approve & Scope):**
   - `WH08_READ_ROLES` (View): `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `picking_operator`, `viewer` (excludes `receiving_operator`).
   - `WH08_MANAGE_ROLES` (Create / Confirm / Allocate / Release / Cancel / Approve Shelf-Life Override): `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`.
   - **Scope:** Every endpoint enforces `requireRole(...)` + `assertWarehouseScope(...)` / `getEffectiveWarehouseIds(...)` and active `client_warehouse_allocations(client_id, warehouse_id)`.

---

## 13. `OQ-WH08-01` – `OQ-WH08-08` Decision Status

| ID | Selection / Revision | Rationale & Impact | Status |
|---|---|---|---|
| **OQ-WH08-01** | **Option A:** Hard bin/lot/serial allocation on `inventory_balances.reserved_qty_base` | Integrates directly with `0010` `reserved_qty_base` and provides exact bin/lot/serial pick targets for WH-09. | **Approved (`2026-11-26`)** |
| **OQ-WH08-02** | **Option A:** Partial allocation + `backordered` remainder (with optional `allowPartial` flag) | Prevents 1 short SKU from blocking entire multi-line orders. | **Approved (`2026-11-26`)** |
| **OQ-WH08-03** | **Option B:** Allocate strictly from `is_picking_eligible = true` bins (with WH-07 replenishment shortage signal) | Keeps WH-07 replenishment authoritative and avoids sending pickers into bulk reserve bays. | **Approved (`2026-11-26`)** |
| **OQ-WH08-04** | **Option A:** Enforce `products.picking_rule` (`FEFO`/`FIFO`/`LIFO`) + `min_remaining_shelf_life_days` with audited override | Prevents shipping expired stock while allowing controlled clearance overrides. | **Approved (`2026-11-26`)** |
| **OQ-WH08-05** | **Option A:** Editable pre-allocation; cancellable until `released_to_picking` (atomic unreserve); blocked post-release | Eliminates WH-08/WH-09 pick-task divergence. | **Approved (`2026-11-26`)** |
| **OQ-WH08-06** | **Option A:** Immutable WH-08 `reservation_events` table; WH-06 `inventory_ledger_entries` reserved for physical `on_hand` changes in WH-09 | Preserves `0010` `qty_delta_base <> 0` and closed WH-06 schema untouched. | **Approved (`2026-11-26`)** |
| **OQ-WH08-07** | **Option A:** Order `priority` (`normal \| high \| urgent`) + single-order release in Phase 1 (waves in WH-09) | Keeps WH-08 cleanly bounded before WH-09 wave planning. | **Approved (`2026-11-26`)** |
| **OQ-WH08-08** | **Approved Role Separation & Clarifications:**<br>1. `WH08_READ_ROLES`: `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `viewer` *(excludes `receiving_operator` and `picking_operator`)*<br>2. `WH08_MANAGE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller` *(order intake, confirmation, allocation, release-to-picking, pre-release cancellation)*<br>3. `WH08_APPROVE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor` *(shelf-life override approval)*<br>4. Shelf-life override requires mandatory reason, `audit_logs` record, and strict non-self approval (`approved_by <> requested_by`)<br>5. Post-`released_to_picking`, WH-08 blocks direct order cancellation/modification (controlled WH-09 handoff/cancellation required)<br>6. Warehouse & client scope enforced server-side | Enforces strict floor/order role separation, non-self shelf-life override approval, and post-release immutability. | **Approved (`2026-11-26`)** |
