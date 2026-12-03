# WH-08 · Order & Fulfillment
## M08-C01 — Schema & Data Model Design

**Status:** `M08-C01` Design Complete *(Ready for Review — Not Approved for DDL Execution Yet)*  
**Next Checkpoint:** `M08-C02` — Constraints, Indexes & Integrity Rules *(not started; awaiting review and explicit authorization)*  
**Scope:** Schema and data-model design only. No SQL migrations, DDL execution, contracts, backend code, frontend screens, or tests are authorized in this checkpoint.

---

## 1. Repository Evidence & Existing-Schema Map

| Migration | Existing Tables & Constraints Reused by WH-08 |
|---|---|
| `0001_wh01_warehouse_location_setup.sql` | `warehouses(id)`, `locations(id, warehouse_id, is_leaf_storable, is_picking_eligible, is_dispatch_eligible, status)`, `audit_logs` |
| `0002_wh01_audit_immutability_trigger.sql` | `trg_audit_logs_immutable` |
| `0003_wh02_client_contract_setup.sql` | `clients(id)`, `client_warehouse_allocations(client_id, warehouse_id)` (`uq_client_wh_allocation`, `is_active`) |
| `0005_auth_users_sessions.sql` | `users(id)` |
| `0006_wh03_product_master.sql` | `products(id, client_id)` (`uq_products_id_client`, `base_uom`, `picking_rule`, `min_remaining_shelf_life_days`, `track_batch`, `track_serial`, `track_expiry`), `product_uoms(product_id, uom_code)` |
| `0010_wh06_inventory_control.sql` | `inventory_balances(id, warehouse_id, client_id, product_id, location_id, stock_state, batch_number, serial_number, expiry_date, on_hand_qty_base, reserved_qty_base, first_received_at)` (`chk_inv_bal_non_neg`: `reserved_qty_base >= 0 AND reserved_qty_base <= on_hand_qty_base`) |
| `0011_wh07_replenishment_internal_movement.sql` | WH-07 internal transfers & replenishment read `on_hand_qty_base - reserved_qty_base` |

---

## 2. Approved Scope Summary (`OQ-WH08-01` – `OQ-WH08-08` Locked `2026-11-26`)

1. **`OQ-WH08-01`:** Hard bin/lot/serial allocation directly on `inventory_balances.reserved_qty_base`.
2. **`OQ-WH08-02`:** Partial allocation + `backordered` remainder (with `allow_partial_allocation` flag).
3. **`OQ-WH08-03`:** Allocate strictly from `is_picking_eligible = true`, `status = 'active'`, `stock_state = 'available'` bins (with WH-07 replenishment shortage signal).
4. **`OQ-WH08-04`:** Enforce `products.picking_rule` (`FEFO`/`FIFO`/`LIFO`) + `min_remaining_shelf_life_days`, with audited non-self `WH08_APPROVE_ROLES` override.
5. **`OQ-WH08-05`:** Editable pre-allocation; cancellable until `released_to_picking` (atomic unreserve); direct edit/cancel blocked once `released_to_picking`.
6. **`OQ-WH08-06`:** Immutable WH-08 `reservation_events` table; WH-06 `inventory_ledger_entries` remains strictly for physical `on_hand` changes (`WH-09`).
7. **`OQ-WH08-07`:** Order `priority` (`normal | high | urgent`) + single-order release in Phase 1 (wave grouping deferred to `WH-09`).
8. **`OQ-WH08-08`:** `WH08_READ_ROLES` (7 roles, excluding `receiving_operator` and `picking_operator`), `WH08_MANAGE_ROLES` (`admin`, `manager`, `supervisor`, `controller`), `WH08_APPROVE_ROLES` (`admin`, `manager`, `supervisor` with non-self shelf-life override approval), and server-side warehouse/client scope.

---

## 3. Textual Entity Relationship Diagram (ERD)

```text
WH-01 warehouses / locations(id, warehouse_id)
WH-02 client_warehouse_allocations(client_id, warehouse_id)
WH-03 products(id, client_id) ──< product_uoms(product_id, uom_code)
  │
  └──< outbound_orders (WH-08)
          │  status: 'draft' | 'confirmed' | 'allocated' | 'partially_allocated' | 'backordered' | 'released_to_picking' | 'cancelled'
          ▼
       outbound_order_lines (WH-08)
          │  [shelf-life override request/non-self approval columns]
          ▼
       order_allocations (WH-08) ──► inventory_balances (WH-06: reserved_qty_base += / -=)
          │
          ▼
       reservation_events (WH-08: strictly INSERT-only audit of reserve/release)
```

---

## 4. Table-by-Table Schema Specification (`0012_wh08_order_fulfillment.sql` Target)

### 4.1 `outbound_orders`
- **Columns:** `id UUID PK`, `order_number VARCHAR(48) NOT NULL`, `order_reference VARCHAR(64) NOT NULL`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `status VARCHAR(24) NOT NULL DEFAULT 'draft'`, `priority VARCHAR(16) NOT NULL DEFAULT 'normal'`, `allow_partial_allocation BOOLEAN NOT NULL DEFAULT true`, `shipping_notes TEXT`, `cancel_reason TEXT`, `cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `cancelled_at TIMESTAMPTZ`, `released_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `released_at TIMESTAMPTZ`, `idempotency_key VARCHAR(128)`, `request_fingerprint VARCHAR(64)`, `version INTEGER NOT NULL DEFAULT 1`, `created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- **Constraints & Immutability:** `uq_outbound_orders_wh_num (warehouse_id, order_number)`, `uq_outbound_orders_wh_client_ref (warehouse_id, client_id, order_reference)`, `uq_outbound_orders_idempotency (warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL`, composite FK `(client_id, warehouse_id) REFERENCES client_warehouse_allocations`, and `trg_outbound_orders_terminal_immutable` blocking WH-08 mutations once `OLD.status IN ('released_to_picking', 'cancelled')`.

### 4.2 `outbound_order_lines`
- **Columns:** `id UUID PK`, `order_id UUID NOT NULL REFERENCES outbound_orders(id) ON DELETE CASCADE`, `line_number INTEGER NOT NULL`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `ordered_uom_code VARCHAR(24) NOT NULL`, `uom_multiplier_snapshot NUMERIC(14,4) NOT NULL`, `ordered_qty NUMERIC(14,4) NOT NULL`, `ordered_base_qty NUMERIC(14,4) NOT NULL`, `allocated_base_qty NUMERIC(14,4) NOT NULL DEFAULT 0`, `requested_batch_number VARCHAR(100)`, `requested_serial_number VARCHAR(128)`, `line_status VARCHAR(24) NOT NULL DEFAULT 'open'`, `shelf_life_override_requested_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `shelf_life_override_requested_at TIMESTAMPTZ`, `shelf_life_override_approved_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `shelf_life_override_approved_at TIMESTAMPTZ`, `shelf_life_override_reason TEXT`, `version INTEGER NOT NULL DEFAULT 1`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- **Key Checks:** `uq_outbound_lines_order_num (order_id, line_number)`, `ordered_base_qty > 0`, `allocated_base_qty >= 0 AND allocated_base_qty <= ordered_base_qty`, `chk_outbound_line_non_self_override CHECK (shelf_life_override_approved_by IS NULL OR shelf_life_override_approved_by <> shelf_life_override_requested_by)`.

### 4.3 `order_allocations`
- **Columns:** `id UUID PK`, `order_id UUID NOT NULL REFERENCES outbound_orders(id) ON DELETE RESTRICT`, `order_line_id UUID NOT NULL REFERENCES outbound_order_lines(id) ON DELETE RESTRICT`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `location_id UUID NOT NULL`, `balance_id UUID NOT NULL REFERENCES inventory_balances(id) ON DELETE RESTRICT`, `stock_state VARCHAR(16) NOT NULL DEFAULT 'available'`, `batch_number VARCHAR(100)`, `serial_number VARCHAR(128)`, `expiry_date DATE`, `allocated_base_qty NUMERIC(14,4) NOT NULL`, `status VARCHAR(16) NOT NULL DEFAULT 'active'`, `allocated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `allocated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `released_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `released_at TIMESTAMPTZ`.
- **Key Checks:** `stock_state = 'available'`, `allocated_base_qty > 0`, `status IN ('active', 'released', 'picked')`.

### 4.4 `reservation_events` (Immutable Audit of `reserved_qty_base` Mutations)
- **Columns:** `id UUID PK`, `event_number VARCHAR(48) NOT NULL`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `location_id UUID NOT NULL`, `balance_id UUID NOT NULL REFERENCES inventory_balances(id) ON DELETE RESTRICT`, `order_id UUID NOT NULL REFERENCES outbound_orders(id) ON DELETE RESTRICT`, `order_line_id UUID NOT NULL REFERENCES outbound_order_lines(id) ON DELETE RESTRICT`, `allocation_id UUID NOT NULL REFERENCES order_allocations(id) ON DELETE RESTRICT`, `event_type VARCHAR(16) NOT NULL` (`'allocate' | 'release'`), `qty_delta_base NUMERIC(14,4) NOT NULL`, `reserved_after_base NUMERIC(14,4) NOT NULL`, `reason_notes TEXT`, `idempotency_key VARCHAR(128)`, `actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `actor_role VARCHAR(48) NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- **Immutability:** Strictly `INSERT`-only via `trg_reservation_events_immutable` (blocks `UPDATE` and `DELETE`).

---

## 5. Concurrency, `reserved_qty_base` & WH-06/WH-07/WH-09 Boundaries

1. **Deterministic Locking:** `allocate` and `unallocate`/`cancel` lock `outbound_orders` `FOR UPDATE` and candidate `inventory_balances` rows `FOR UPDATE` in deterministic `(location_id, stock_state, id)` order inside `withTransaction(...)`.
2. **WH-06 / WH-07 Boundary:** WH-08 mutates **only** `inventory_balances.reserved_qty_base` (and `version = version + 1`), never `on_hand_qty_base` and never `inventory_ledger_entries`. PostgreSQL `chk_inv_bal_non_neg` (`reserved_qty_base <= on_hand_qty_base`) guarantees mutual consistency with WH-06/WH-07.
3. **WH-09 Handoff Boundary:** Once `outbound_orders.status = 'released_to_picking'`, WH-08 blocks edits/cancellations via both service logic and `trg_outbound_orders_terminal_immutable`; future WH-09 consumes `order_allocations(status = 'active')`.

---

## 6. Exact Acceptance Criteria for `M08-C02`

`M08-C02` (Constraints, Indexes & Integrity Rules) must finalize:
1. Complete `CHECK`, `UNIQUE`, `FK`, and `TRIGGER` register for `0012_wh08_order_fulfillment.sql`.
2. Complete index register (including `idx_inv_bal` allocation lookup patterns and `order_allocations` active lookup).
3. Idempotency + `request_fingerprint` rules for order creation, allocation, and release.
4. Non-self shelf-life override DB enforcement and `0012` `pg-mem` vs. PostgreSQL 16+ compatibility.


---

# Part II — M08-C02: Constraints, Indexes & Integrity Rules

**Status:** `M08-C02` Complete *(Ready for Review — Not Approved for DDL Execution Yet)*  
**Next Checkpoint:** `M08-C03` — Schema Consolidation & Migration Approval Readiness *(not started; awaiting review and explicit authorization)*  
**Scope:** Integrity specification only. No SQL migration (`0012`) or application code is created or modified here.

---

## 7. Proposed Corrections to `M08-C01` *(Surfaced Without Silently Altering `M08-C01`)*

1. **`outbound_orders` Composite Tenant Integrity:** Add `uq_outbound_orders_id_wh_client UNIQUE (id, warehouse_id, client_id)` and `uq_outbound_lines_id_wh_client UNIQUE (id, warehouse_id, client_id)` so child tables enforce same-warehouse and same-client ownership via composite FKs.
2. **`order_allocations` Pick-Consumption Guard (`WH-09` Boundary):** Add `picked_base_qty NUMERIC(14,4) NOT NULL DEFAULT 0` (`CHECK (picked_base_qty >= 0 AND picked_base_qty <= allocated_base_qty)`) and `trg_order_allocations_terminal_immutable` (blocking mutation once `status IN ('released', 'picked')`) so duplicate pick consumption or post-release mutation is impossible.
3. **Shelf-Life Override Completeness:** Pair `chk_outbound_line_non_self_override` with `chk_outbound_line_override_complete` requiring `shelf_life_override_requested_by IS NOT NULL`, `shelf_life_override_approved_at IS NOT NULL`, and `LENGTH(TRIM(shelf_life_override_reason)) > 0` whenever `shelf_life_override_approved_by IS NOT NULL`.
4. **`reservation_events` Signed Delta & Idempotency:** Enforce `chk_res_events_signed_delta` (`(event_type = 'allocate' AND qty_delta_base > 0) OR (event_type = 'release' AND qty_delta_base < 0)`) and `uq_res_events_wh_idempotency`.

---

## 8. Final Constraint Matrix (`0012_wh08_order_fulfillment.sql` Target)

| Table | Constraint Name | Type | Definition / Rule |
|---|---|---|---|
| `outbound_orders` | `pk_outbound_orders` | `PRIMARY KEY` | `(id)` |
| `outbound_orders` | `uq_outbound_orders_wh_num` | `UNIQUE` | `(warehouse_id, order_number)` |
| `outbound_orders` | `uq_outbound_orders_wh_client_ref` | `UNIQUE` | `(warehouse_id, client_id, order_reference)` |
| `outbound_orders` | `uq_outbound_orders_id_wh_client` | `UNIQUE` | `(id, warehouse_id, client_id)` |
| `outbound_orders` | `fk_outbound_orders_allocation` | `FOREIGN KEY` | `(client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT` |
| `outbound_orders` | `chk_outbound_orders_status` | `CHECK` | `status IN ('draft', 'confirmed', 'allocated', 'partially_allocated', 'backordered', 'released_to_picking', 'cancelled')` |
| `outbound_orders` | `chk_outbound_orders_priority` | `CHECK` | `priority IN ('normal', 'high', 'urgent')` |
| `outbound_orders` | `chk_outbound_orders_cancel` | `CHECK` | `status <> 'cancelled' OR (cancel_reason IS NOT NULL AND LENGTH(TRIM(cancel_reason)) > 0 AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)` |
| `outbound_orders` | `chk_outbound_orders_released` | `CHECK` | `status <> 'released_to_picking' OR (released_by IS NOT NULL AND released_at IS NOT NULL)` |
| `outbound_orders` | `chk_outbound_orders_fingerprint` | `CHECK` | `idempotency_key IS NULL OR request_fingerprint IS NOT NULL` |
| `outbound_order_lines` | `pk_outbound_order_lines` | `PRIMARY KEY` | `(id)` |
| `outbound_order_lines` | `uq_outbound_lines_order_num` | `UNIQUE` | `(order_id, line_number)` |
| `outbound_order_lines` | `uq_outbound_lines_id_wh_client` | `UNIQUE` | `(id, warehouse_id, client_id)` |
| `outbound_order_lines` | `fk_outbound_lines_order_tenant` | `FOREIGN KEY` | `(order_id, warehouse_id, client_id) REFERENCES outbound_orders(id, warehouse_id, client_id) ON DELETE CASCADE` |
| `outbound_order_lines` | `fk_outbound_lines_product` | `FOREIGN KEY` | `(product_id, client_id) REFERENCES products(id, client_id) ON DELETE RESTRICT` |
| `outbound_order_lines` | `fk_outbound_lines_uom` | `FOREIGN KEY` | `(product_id, ordered_uom_code) REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT` |
| `outbound_order_lines` | `chk_outbound_lines_qtys` | `CHECK` | `uom_multiplier_snapshot > 0 AND ordered_qty > 0 AND ordered_base_qty > 0 AND allocated_base_qty >= 0 AND allocated_base_qty <= ordered_base_qty` |
| `outbound_order_lines` | `chk_outbound_lines_status` | `CHECK` | `line_status IN ('open', 'allocated', 'partially_allocated', 'backordered', 'released', 'cancelled')` |
| `outbound_order_lines` | `chk_outbound_line_non_self_override` | `CHECK` | `shelf_life_override_approved_by IS NULL OR shelf_life_override_approved_by <> shelf_life_override_requested_by` |
| `outbound_order_lines` | `chk_outbound_line_override_complete` | `CHECK` | `shelf_life_override_approved_by IS NULL OR (shelf_life_override_requested_by IS NOT NULL AND shelf_life_override_approved_at IS NOT NULL AND shelf_life_override_reason IS NOT NULL AND LENGTH(TRIM(shelf_life_override_reason)) > 0)` |
| `order_allocations` | `pk_order_allocations` | `PRIMARY KEY` | `(id)` |
| `order_allocations` | `fk_order_alloc_order_tenant` | `FOREIGN KEY` | `(order_id, warehouse_id, client_id) REFERENCES outbound_orders(id, warehouse_id, client_id) ON DELETE RESTRICT` |
| `order_allocations` | `fk_order_alloc_line_tenant` | `FOREIGN KEY` | `(order_line_id, warehouse_id, client_id) REFERENCES outbound_order_lines(id, warehouse_id, client_id) ON DELETE RESTRICT` |
| `order_allocations` | `fk_order_alloc_product` | `FOREIGN KEY` | `(product_id, client_id) REFERENCES products(id, client_id) ON DELETE RESTRICT` |
| `order_allocations` | `fk_order_alloc_location` | `FOREIGN KEY` | `(location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT` |
| `order_allocations` | `fk_order_alloc_balance` | `FOREIGN KEY` | `(balance_id) REFERENCES inventory_balances(id) ON DELETE RESTRICT` |
| `order_allocations` | `chk_order_alloc_state_avail` | `CHECK` | `stock_state = 'available'` |
| `order_allocations` | `chk_order_alloc_qtys` | `CHECK` | `allocated_base_qty > 0 AND picked_base_qty >= 0 AND picked_base_qty <= allocated_base_qty` |
| `order_allocations` | `chk_order_alloc_serial_qty` | `CHECK` | `serial_number IS NULL OR allocated_base_qty = 1` |
| `order_allocations` | `chk_order_alloc_status` | `CHECK` | `status IN ('active', 'released', 'picked')` |
| `order_allocations` | `chk_order_alloc_released` | `CHECK` | `status <> 'released' OR (released_by IS NOT NULL AND released_at IS NOT NULL)` |
| `reservation_events` | `pk_reservation_events` | `PRIMARY KEY` | `(id)` |
| `reservation_events` | `uq_res_events_wh_num` | `UNIQUE` | `(warehouse_id, event_number)` |
| `reservation_events` | `fk_res_events_balance` | `FOREIGN KEY` | `(balance_id) REFERENCES inventory_balances(id) ON DELETE RESTRICT` |
| `reservation_events` | `fk_res_events_allocation` | `FOREIGN KEY` | `(allocation_id) REFERENCES order_allocations(id) ON DELETE RESTRICT` |
| `reservation_events` | `chk_res_events_signed_delta` | `CHECK` | `(event_type = 'allocate' AND qty_delta_base > 0) OR (event_type = 'release' AND qty_delta_base < 0)` |
| `reservation_events` | `chk_res_events_after_non_neg` | `CHECK` | `reserved_after_base >= 0` |

---

## 9. Final Index Matrix & Query Rationale

| Table | Index Name | Columns / Predicate | Unique? | Query Rationale |
|---|---|---|---|---|
| `outbound_orders` | `uq_outbound_orders_wh_num` | `(warehouse_id, order_number)` | Yes | Order number lookup |
| `outbound_orders` | `uq_outbound_orders_wh_client_ref` | `(warehouse_id, client_id, order_reference)` | Yes | External order deduplication |
| `outbound_orders` | `uq_outbound_orders_idempotency` | `(warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL` | Yes | Order-create API replay safety |
| `outbound_orders` | `idx_outbound_orders_wh_status` | `(warehouse_id, status, priority, created_at)` | No | Scoped order queue & priority sort |
| `outbound_order_lines` | `uq_outbound_lines_order_num` | `(order_id, line_number)` | Yes | Deterministic line ordering |
| `outbound_order_lines` | `idx_outbound_lines_sku_status` | `(warehouse_id, client_id, product_id, line_status)` | No | Backorder / SKU demand lookup |
| `order_allocations` | `idx_order_alloc_order_status` | `(order_id, status)` | No | Active allocations for release/cancel |
| `order_allocations` | `idx_order_alloc_balance_active` | `(balance_id) WHERE status = 'active'` | No | Fast balance-level reservation reconciliation |
| `order_allocations` | `uq_order_alloc_active_serial` | `(client_id, product_id, serial_number) WHERE serial_number IS NOT NULL AND status = 'active'` | Yes | Prevents double-allocating same serial |
| `reservation_events` | `uq_res_events_wh_num` | `(warehouse_id, event_number)` | Yes | Event number uniqueness |
| `reservation_events` | `uq_res_events_wh_idempotency` | `(warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL` | Yes | Idempotent reservation event writes |
| `reservation_events` | `idx_res_events_order` | `(order_id, created_at ASC)` | No | Order reservation audit trail |
| `reservation_events` | `idx_res_events_balance` | `(balance_id, created_at ASC)` | No | Balance reservation audit trail |

---

## 10. Critical Integrity Guarantees & Concurrency Rules

1. **No `reserved_qty_base > on_hand_qty_base`:** `allocate` locks `outbound_orders` `FOR UPDATE`, then locks candidate `inventory_balances` rows `FOR UPDATE` in deterministic `(location_id, stock_state, id)` order, verifies `on_hand_qty_base - reserved_qty_base >= alloc_qty`, increments `reserved_qty_base`, and relies on `0010` `chk_inv_bal_non_neg` as the DB backstop.
2. **Atomic Balance + Allocation + Event Consistency:** Every `allocate` and `unallocate`/`cancel` executes `inventory_balances` update, `order_allocations` insert/update, `reservation_events` insert, `outbound_order_lines`/`outbound_orders` update, and `audit_logs` insert in **one** `withTransaction(...)` block.
3. **No Duplicate Allocation or Pick Consumption:** `uq_order_alloc_active_serial` prevents double-allocating a serial; `trg_order_allocations_terminal_immutable` + `picked_base_qty <= allocated_base_qty` prevents duplicate WH-09 pick consumption.
4. **Post-`released_to_picking` Immutability:** `trg_outbound_orders_terminal_immutable` blocks all WH-08 `UPDATE`/`DELETE` once `OLD.status IN ('released_to_picking', 'cancelled')`.
5. **Migration `0012` Ordering & Rollback:** `outbound_orders` → `outbound_order_lines` → `order_allocations` → `reservation_events` → triggers. Forward-only via `migrator.ts` (`0001`–`0011` untouched; `pg-mem` tests exclude `0012`; live PostgreSQL 16+ verifies triggers/constraints).

---

## 11. Exact Acceptance Criteria for `M08-C03`

`M08-C03` (Schema Consolidation & Migration Approval Readiness) must fold the 4 proposed corrections into one unified specification for `0012_wh08_order_fulfillment.sql`, confirm zero conflicts with `0001`–`0011`, and define the downstream `@ops/contracts`, `@ops/api`, and live PostgreSQL test inventory.


---

# Part III — M08-C03: Consolidated Authoritative Schema & Migration `0012` Readiness

**Status:** `M08-C03` Complete — **READY FOR MIGRATION AUTHORIZATION**  
**Next Checkpoint:** `M08-D01` — Migration `0012_wh08_order_fulfillment.sql`, Shared Zod Contracts & Core WH-08 Backend API *(not started; awaiting explicit authorization)*  
**Scope:** Consolidated design and readiness review only. No SQL migration, contracts, backend code, frontend screens, or database changes are made here.

---

## 12. C01 → C02 Corrections Incorporated

1. **Composite Tenant FKs:** `outbound_orders` exposes `uq_outbound_orders_id_wh_client (id, warehouse_id, client_id)` and `outbound_order_lines` exposes `uq_outbound_lines_id_wh_client (id, warehouse_id, client_id)`, referenced by `outbound_order_lines` and `order_allocations` (`ON DELETE CASCADE` on lines, `ON DELETE RESTRICT` on allocations).
2. **Pick-Consumption Guard (`WH-09` Boundary):** `order_allocations` includes `picked_base_qty NUMERIC(14,4) NOT NULL DEFAULT 0`, `chk_order_alloc_qtys`, `chk_order_alloc_picked_status (status <> 'picked' OR picked_base_qty = allocated_base_qty)`, and `trg_order_allocations_terminal_immutable` (blocking mutation once `OLD.status IN ('released', 'picked')`).
3. **Shelf-Life Override Completeness:** `outbound_order_lines` pairs `chk_outbound_line_non_self_override` (`approved_by <> requested_by`) with `chk_outbound_line_override_complete` (requester, approval timestamp, and non-empty `LENGTH(TRIM(shelf_life_override_reason)) > 0`).
4. **Event Idempotency Across Reserve/Release Cycles:** `reservation_events` uses per-allocation derived keys (`wh08-alloc-${allocationId}` and `wh08-rel-${allocationId}`) under `uq_res_events_wh_idempotency (warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL`, so legitimate `allocate → release → re-allocate` cycles create new `allocationId`s without colliding while preventing duplicate writes.

---

## 13. Authoritative Consolidated Schema (`0012_wh08_order_fulfillment.sql`)

### 13.1 `outbound_orders`
- `id UUID PK`, `order_number VARCHAR(48) NOT NULL`, `order_reference VARCHAR(64) NOT NULL`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `status VARCHAR(24) NOT NULL DEFAULT 'draft'`, `priority VARCHAR(16) NOT NULL DEFAULT 'normal'`, `allow_partial_allocation BOOLEAN NOT NULL DEFAULT true`, `shipping_notes TEXT`, `cancel_reason TEXT`, `cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `cancelled_at TIMESTAMPTZ`, `released_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `released_at TIMESTAMPTZ`, `idempotency_key VARCHAR(128)`, `request_fingerprint VARCHAR(64)`, `version INTEGER NOT NULL DEFAULT 1`, `created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- Trigger: `trg_outbound_orders_terminal_immutable` (blocks `UPDATE`/`DELETE` when `OLD.status IN ('released_to_picking', 'cancelled')`).

### 13.2 `outbound_order_lines`
- `id UUID PK`, `order_id UUID NOT NULL`, `line_number INTEGER NOT NULL`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `ordered_uom_code VARCHAR(24) NOT NULL`, `uom_multiplier_snapshot NUMERIC(14,4) NOT NULL`, `ordered_qty NUMERIC(14,4) NOT NULL`, `ordered_base_qty NUMERIC(14,4) NOT NULL`, `allocated_base_qty NUMERIC(14,4) NOT NULL DEFAULT 0`, `requested_batch_number VARCHAR(100)`, `requested_serial_number VARCHAR(128)`, `line_status VARCHAR(24) NOT NULL DEFAULT 'open'`, `shelf_life_override_requested_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `shelf_life_override_requested_at TIMESTAMPTZ`, `shelf_life_override_approved_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `shelf_life_override_approved_at TIMESTAMPTZ`, `shelf_life_override_reason TEXT`, `version INTEGER NOT NULL DEFAULT 1`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.

### 13.3 `order_allocations`
- `id UUID PK`, `order_id UUID NOT NULL`, `order_line_id UUID NOT NULL`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `location_id UUID NOT NULL`, `balance_id UUID NOT NULL REFERENCES inventory_balances(id) ON DELETE RESTRICT`, `stock_state VARCHAR(16) NOT NULL DEFAULT 'available'`, `batch_number VARCHAR(100)`, `serial_number VARCHAR(128)`, `expiry_date DATE`, `allocated_base_qty NUMERIC(14,4) NOT NULL`, `picked_base_qty NUMERIC(14,4) NOT NULL DEFAULT 0`, `status VARCHAR(16) NOT NULL DEFAULT 'active'`, `allocated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `allocated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `released_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `released_at TIMESTAMPTZ`.
- Trigger: `trg_order_allocations_terminal_immutable` (blocks `UPDATE`/`DELETE` when `OLD.status IN ('released', 'picked')`).

### 13.4 `reservation_events`
- `id UUID PK`, `event_number VARCHAR(48) NOT NULL`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `location_id UUID NOT NULL`, `balance_id UUID NOT NULL REFERENCES inventory_balances(id) ON DELETE RESTRICT`, `order_id UUID NOT NULL REFERENCES outbound_orders(id) ON DELETE RESTRICT`, `order_line_id UUID NOT NULL REFERENCES outbound_order_lines(id) ON DELETE RESTRICT`, `allocation_id UUID NOT NULL REFERENCES order_allocations(id) ON DELETE RESTRICT`, `event_type VARCHAR(16) NOT NULL`, `qty_delta_base NUMERIC(14,4) NOT NULL`, `reserved_after_base NUMERIC(14,4) NOT NULL`, `reason_notes TEXT`, `idempotency_key VARCHAR(128)`, `actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `actor_role VARCHAR(48) NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- Trigger: `trg_reservation_events_immutable` (strictly `INSERT`-only; blocks all `UPDATE`/`DELETE`).

---

## 14. Migration `0012` Order, Compatibility & Verification Plan

1. **Creation Order (PostgreSQL 16+, Transactional via `migrator.ts`):**
   - `outbound_orders` + indexes → `outbound_order_lines` + indexes → `order_allocations` + indexes → `reservation_events` + indexes → 3 trigger functions + triggers (`trg_outbound_orders_terminal_immutable`, `trg_order_allocations_terminal_immutable`, `trg_reservation_events_immutable`).
   - `0001`–`0011` remain untouched so existing `schema_migrations` SHA-256 checksums stay valid.
2. **Cross-Module Compatibility:**
   - **WH-01:** `is_picking_eligible = true` & `status = 'active'` for allocation; `is_dispatch_eligible` preserved for WH-09.
   - **WH-02:** `client_warehouse_allocations(client_id, warehouse_id)` enforced via composite FK.
   - **WH-03:** `products` (`picking_rule`, `min_remaining_shelf_life_days`, tracking flags) & `product_uoms` enforced.
   - **WH-06 / WH-07:** Mutates only `inventory_balances.reserved_qty_base` (`chk_inv_bal_non_neg` enforced; WH-06 `inventory_ledger_entries` untouched).
   - **WH-09:** Consumes `order_allocations(status = 'active')` post-`released_to_picking`.
3. **`pg-mem` vs. Live PostgreSQL Verification:**
   - `0012` uses PL/pgSQL `$$` triggers and partial unique indexes, so `pg-mem` unit test fixtures must exclude `0012` (`excludeFiles`), **which is not verification**.
   - **Required Live PostgreSQL 16+ Tests (`wh08.postgres.test.ts`):** `0012` migration + idempotency, atomic allocation & `reserved_qty_base <= on_hand_qty_base` under concurrency, `FEFO`/`FIFO`/`LIFO` + shelf-life non-self override, `uq_order_alloc_active_serial`, pre-release cancel atomic unreserve, post-`released_to_picking` edit/cancel block, WH-07 transfer blocked by `reserved_qty_base`, and `WH08_READ_ROLES`/`WH08_MANAGE_ROLES`/`WH08_APPROVE_ROLES` + warehouse-scope enforcement.

---

## 15. Readiness Decision

- **Decision:** **READY FOR MIGRATION AUTHORIZATION** (`M08-D01`).
- **Remaining Non-WH-08 Pending Items (Preserved):** Cross-module RBAC API read/execute overlaps (`RBAC_MATRIX.md`) and unconfigured browser E2E runner.


---

# Part IV — `M08-C03-R01`: Allocation Lifecycle Clarification

**Status:** `M08-C03-R01` Complete — **Migration-Readiness Clarification Resolved (Ready for `M08-D01`)**  
**Scope:** Documentation-only clarification. No SQL migration (`0012`), contracts, or code modified.

---

## 16. Smallest Coherent Lifecycle Correction (`order_allocations.status`)

To eliminate the ambiguity between `'released'` (unreserved) and `released_to_picking` (WH-09 handoff), `order_allocations.status` is clarified to 6 unambiguous states:

```text
[WH-08 allocate] ──► reserved
                       ├──► [WH-08 unallocate / pre-release cancel] ──► unreserved (TERMINAL)
                       └──► [WH-08 release_to_picking] ────────────────► released_to_picking
                                                                           │
                       ┌─── [WH-09 partial pick: 0 < picked < alloc] ◄─────┤
                       ▼                                                   │
                 partially_picked                                          │
                       │                                                   │
                       ├─── [WH-09 final pick: picked == alloc] ───────────┼──► picked (TERMINAL)
                       └─── [WH-09 short-close / post-release cancel] ─────┴──► short_closed (TERMINAL)
```

---

## 17. Explicit Lifecycle & Consumption Rules (1 – 8)

1. **After Reservation/Allocation (`WH-08` `allocate`):** `order_allocations.status = 'reserved'` (`picked_base_qty = 0`), `inventory_balances.reserved_qty_base += allocated_base_qty`, and `reservation_events` logs `allocate` (`+allocated_base_qty`).
2. **After Order Release to WH-09 (`WH-08` `release_to_picking`):** In the same transaction that sets `outbound_orders.status = 'released_to_picking'` and `outbound_order_lines.line_status = 'released'`, all `'reserved'` allocations on that order transition to `status = 'released_to_picking'`.
3. **WH-09 Consumption Rule:** WH-09 may **only** consume allocations where `order_allocations.status IN ('released_to_picking', 'partially_picked')` (never `'reserved'`, `'unreserved'`, `'picked'`, or `'short_closed'`).
4. **Partial Picking (`picked_base_qty`):** Each WH-09 pick confirmation increments `picked_base_qty` (`<= allocated_base_qty`), decrements `inventory_balances.reserved_qty_base` & `on_hand_qty_base`, posts the physical WH-06 ledger deduction, and sets `status = 'partially_picked'` (if `picked_base_qty < allocated_base_qty`) or `'picked'` (if `picked_base_qty = allocated_base_qty`).
5. **Terminal & Immutable States:** `'unreserved'`, `'picked'`, and `'short_closed'` are strictly terminal. `trg_order_allocations_terminal_immutable` blocks any `UPDATE` or `DELETE` once `OLD.status IN ('unreserved', 'picked', 'short_closed')`.
6. **Remaining Quantity After Partial Picks:** If a `'partially_picked'` (or `'released_to_picking'`) allocation cannot be fully picked, WH-09 short-closes it to `'short_closed'`, atomically decrements `inventory_balances.reserved_qty_base` by `allocated_base_qty - picked_base_qty`, and writes a `reservation_events` (`release`) for that unpicked remainder.
7. **Cancellation / Recovery Without Violating Post-Release Boundary:**
   - *Pre-release:* WH-08 transitions `'reserved' → 'unreserved'` (setting `released_by`, `released_at`), decrements `reserved_qty_base`, and logs `reservation_events` (`release`).
   - *Post-release:* WH-08 blocks direct edits/cancellations (`trg_outbound_orders_terminal_immutable`). Recovery occurs only via WH-09 `'short_closed'` handling.
8. **Idempotency Across Cycles:** `reservation_events` uses `wh08-alloc-${allocationId}` and `wh08-rel-${allocationId}` under `uq_res_events_wh_idempotency`; re-allocation after `'unreserved'` creates new `order_allocations` UUIDs so cycles never collide.

---

## 18. Required `0012` Schema / Constraint / Trigger Updates for `M08-D01`

1. `chk_order_alloc_status`: `status IN ('reserved', 'unreserved', 'released_to_picking', 'partially_picked', 'picked', 'short_closed')`.
2. `chk_order_alloc_unreserved`: `status <> 'unreserved' OR (released_by IS NOT NULL AND released_at IS NOT NULL AND picked_base_qty = 0)`.
3. `chk_order_alloc_picked_status`: `status <> 'picked' OR picked_base_qty = allocated_base_qty`.
4. `uq_order_alloc_active_serial`: `ON order_allocations (client_id, product_id, serial_number) WHERE serial_number IS NOT NULL AND status IN ('reserved', 'released_to_picking', 'partially_picked')`.
5. `idx_order_alloc_balance_active`: `ON order_allocations (balance_id) WHERE status IN ('reserved', 'released_to_picking', 'partially_picked')`.
6. `trg_order_allocations_terminal_immutable`: blocks `UPDATE`/`DELETE` when `OLD.status IN ('unreserved', 'picked', 'short_closed')`.

**Readiness Impact:** This clarification **resolves the allocation lifecycle ambiguity**; `0012` remains **READY FOR MIGRATION AUTHORIZATION** (`M08-D01`).


---

# Part V — `M08-C03-R02`: Reservation Event Semantics & Picking Integrity

**Status:** `M08-C03-R02` Complete — **Reservation-Event & Picking-Integrity Gap Resolved (Ready for `M08-D01`)**  
**Scope:** Documentation-only clarification. No SQL migration (`0012`), contracts, or code modified.

---

## 19. Explicit Clarifications (1 – 6)

1. **Every WH-09 Pick Writes a Reservation Release Event:** Every partial or full pick (`pick_qty_base > 0`) writes a `reservation_events` row (`event_type = 'release'`, `qty_delta_base = -pick_qty_base`) matching the exact decrement to `inventory_balances.reserved_qty_base`.
2. **Short-Close Releases Only Remaining Reserved Quantity:** Short-close computes `remaining = allocated_base_qty - picked_base_qty`. If `remaining > 0`, it decrements `reserved_qty_base` by `remaining` and writes one `reservation_events` (`release`, `-remaining`), preventing double-release of already-picked stock.
3. **Operation-Scoped Event Idempotency:** `reservation_events.idempotency_key` is keyed per **operation**, not once per allocation:
   - WH-08 `allocate`: `wh08-alloc-${allocationId}`
   - WH-08 pre-release `unreserve`: `wh08-unres-${allocationId}`
   - WH-09 `pick` (`pickExecutionId` / caller `idempotencyKey`): `wh09-pick-${allocationId}-${pickExecutionId}`
   - WH-09 `short_close`: `wh09-short-${allocationId}`
   Legitimate repeated partial picks (`P1`, `P2`) have distinct keys; a retry of `P1` hits `wh09-pick-${allocationId}-P1` and replays cleanly.
4. **Atomic 5-Way Commit:** `inventory_balances` (`reserved_qty_base -= pick_qty_base`, `on_hand_qty_base -= pick_qty_base`), `order_allocations` (`picked_base_qty += pick_qty_base`, `status`), WH-06 `inventory_ledger_entries` (`-pick_qty_base`), WH-08 `reservation_events` (`-pick_qty_base`), and `audit_logs` commit in **one** `withTransaction(...)` block.
5. **Derived Order-Line Fulfilled Quantity:** `line_fulfilled_base_qty = SUM(order_allocations.picked_base_qty) WHERE order_line_id = line.id` (never summed from `reservation_events`).
6. **Unique Keys Per Operation:** Every distinct valid operation generates a unique `idempotency_key` under `uq_res_events_wh_idempotency`.

---

## 20. Concrete Transaction & Quantity Examples

Assume starting balance: `on_hand_qty_base = 10`, `reserved_qty_base = 0`; Order allocates `10` (`allocId = A1`, `wh08-alloc-A1` → `on_hand = 10, reserved = 10`). Order is `released_to_picking`.

| Scenario | Operation & Key | `order_allocations` (`A1`) | `inventory_balances` After | `reservation_events` Row | WH-06 Ledger |
|---|---|---|---|---|---|
| **1. Partial Pick #1 (4) → Partial Pick #2 (3)** | `P1` (`wh09-pick-A1-P1`), then `P2` (`wh09-pick-A1-P2`) | `P1`: `picked=4`, `partially_picked`<br>`P2`: `picked=7`, `partially_picked` | `P1`: `on_hand=6, reserved=6`<br>`P2`: `on_hand=3, reserved=3` | `P1`: `release -4, after=6`<br>`P2`: `release -3, after=3` | `P1`: `-4`<br>`P2`: `-3` |
| **2. Full Pick (10)** | `P1` (`wh09-pick-A1-P1`) | `picked=10`, `picked` (Terminal) | `on_hand=0, reserved=0` | `release -10, after=0` | `-10` |
| **3. Short-Close After Partial Pick (7 picked of 10)** | `SC1` (`wh09-short-A1`) | `picked=7`, `short_closed` (Terminal) | `on_hand=3, reserved=0` (`3` unpicked released) | `release -3, after=0` *(never `-10`)* | None (no physical pick) |
| **4. Retry of `P1` (4)** | `P1` (`wh09-pick-A1-P1`) | Unchanged (`picked=4`) | Unchanged (`on_hand=6, reserved=6`) | `uq_res_events_wh_idempotency` / WH-09 pick replay (`0` new rows) | `0` new rows |

**Readiness Impact:** All reservation-event and picking-integrity gaps are **resolved**. `M08-D01` is **READY FOR EXPLICIT AUTHORIZATION**.
