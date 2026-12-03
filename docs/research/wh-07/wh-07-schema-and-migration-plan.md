# WH-07 · Replenishment & Internal Movement
## M07-C01 — Schema & Data Model Design

**Status:** `M07-C01` Design Complete *(Ready for Review — Not Approved/Executed)*  
**Next Checkpoint:** `M07-C02` — Constraints, Indexes & Integrity Rules *(awaiting review and explicit authorization)*  
**Scope:** Schema and data-model design only. No SQL migrations, DDL execution, contracts, backend code, frontend screens, or tests are authorized in this checkpoint.

---

## 1. Repository Evidence & Existing-Schema Map

Verified directly from `backend/src/db/migrations/0001`–`0010` and `backend/src/db/migrate.ts`:

| Migration | Existing Tables & Constraints Reused by WH-07 |
|---|---|
| `0001_wh01_warehouse_location_setup.sql` | `warehouses(id)`, `zones(id, environment_type, hazard_class, client_allocation_mode, status)`, `locations(id, warehouse_id, location_type, is_leaf_storable, is_picking_eligible, is_replenishment_eligible, capacity_enforcement, max_weight, max_volume, max_units, status)`, `audit_logs` |
| `0002_wh01_audit_immutability_trigger.sql` | `trg_audit_logs_immutable` (append-only `audit_logs`) |
| `0003_wh02_client_contract_setup.sql` | `clients(id)`, `client_warehouse_allocations(client_id, warehouse_id)` (`uq_client_wh_allocation`, `dedicated_only` / `shared_allowed`) |
| `0005_auth_users_sessions.sql` | `users(id)`, `user_roles`, `user_warehouse_scopes` |
| `0006_wh03_product_master.sql` | `products(id, client_id)` (`uq_products_id_client`, `base_uom`, `picking_rule`, `track_batch`, `track_serial`, `track_expiry`, `environment_type`, `hazard_class`), `product_uoms(product_id, uom_code)` (`uq_product_uoms_product_code`, `base_quantity_multiplier`) |
| `0007_wh04_inbound_receiving.sql` | Added `uq_locations_id_wh UNIQUE (id, warehouse_id)` on `locations` |
| `0009_wh05_putaway_storage.sql` | Reference pattern for task queue (`putaway_tasks`), immutable executions (`putaway_placements`), non-self exception resolution (`putaway_exceptions`), and terminal immutability triggers |
| `0010_wh06_inventory_control.sql` | `inventory_balances` (`uq_inv_balance_identity`, `uq_inv_balance_active_serial`, `chk_inv_bal_non_neg` with `reserved_qty_base <= on_hand_qty_base`), `inventory_ledger_entries` (`chk_inv_ledger_type`, `trg_inv_ledger_immutable`, `transfer_group_id`) |

---

## 2. Approved Scope Summary (`OQ-WH07-01` – `OQ-WH07-08` Locked `2026-11-26`)

1. **`OQ-WH07-01`:** Phase 1 includes Ad-Hoc Bin-to-Bin Transfers, Task-Based Internal Movements, and On-Demand Min/Max Forward-Pick Replenishment (outbound wave/demand replenishment deferred to WH-08/WH-09).
2. **`OQ-WH07-02`:** On-demand API/UI replenishment evaluation (`POST`); no cron/background scheduler.
3. **`OQ-WH07-03`:** Replenishment source-bin ordering defaults to `products.picking_rule` (`FEFO`/`FIFO`/`LIFO`) with supervisor override; WH-03/WH-09 picking semantics remain unchanged.
4. **`OQ-WH07-04`:** `stock_state` is strictly preserved during movement; replenishment moves `available` only; ad-hoc/task transfers may move `available`, `quarantined`, `blocked`, or `damaged` (non-`available` stock never enters `is_picking_eligible` pick faces).
5. **`OQ-WH07-05`:** Explicit source, destination, and quantity confirmation; partial execution allowed on tasks (`exception_hold` / `cancelled` remainder).
6. **`OQ-WH07-06`:** Canonical 9-role RBAC (`WH07_READ_ROLES`, `WH07_MANAGE_ROLES`, `WH07_EXECUTE_ROLES`); non-self exception resolution.
7. **`OQ-WH07-07`:** Additive extension of `inventory_ledger_entries.chk_inv_ledger_type` (`internal_transfer_out`, `internal_transfer_in`, `replenishment_out`, `replenishment_in`) in WH-07 migration `0011` and `@ops/contracts`.
8. **`OQ-WH07-08`:** Pick-face destination requires `is_picking_eligible = true` and `is_replenishment_eligible = true`; reserve source requires `is_leaf_storable = true` (`storage`); SKU-location min/max slotting table added in WH-07.

---

## 3. Textual Entity Relationship Diagram (ERD)

```text
WH-01 warehouses / locations(id, warehouse_id)
WH-02 client_warehouse_allocations(client_id, warehouse_id)
WH-03 products(id, client_id) ──< product_uoms(product_id, uom_code)
  │
  ├──< replenishment_slotting_rules (WH-07)
  │       │  [1 rule per (warehouse_id, client_id, product_id, pick_location_id)]
  │       ▼ (optional 0..N)
  ├──< internal_movement_tasks (WH-07)
  │       │  task_type: 'internal_movement' | 'replenishment'
  │       │  status: 'pending' | 'assigned' | 'in_progress' | 'exception_hold' | 'completed' | 'cancelled'
  │       │
  │       ├──< internal_movement_exceptions (WH-07)
  │       │       [non-self resolution: resolved_by <> reported_by]
  │       │
  │       └──< internal_movement_executions (WH-07)  ◄── also supports ad_hoc (task_id IS NULL)
  │               │  out_ledger_entry_id, in_ledger_entry_id, transfer_group_id
  │               ▼ (1 execution -> 2 paired immutable rows in 1 transaction)
  └──< inventory_ledger_entries (WH-06) ──► inventory_balances (WH-06)
```

---

## 4. Table-by-Table Schema Specification

### 4.1 `replenishment_slotting_rules` (Min/Max Forward-Pick Configuration)
- **Purpose & Ownership:** Owned by WH-07. Defines SKU-to-pick-location `min_qty_base` and `max_qty_base` thresholds (`OQ-WH07-08`).
- **Columns:**
  - `id UUID PRIMARY KEY`
  - `warehouse_id UUID NOT NULL`
  - `client_id UUID NOT NULL`
  - `product_id UUID NOT NULL`
  - `pick_location_id UUID NOT NULL`
  - `min_qty_base NUMERIC(14, 4) NOT NULL`
  - `max_qty_base NUMERIC(14, 4) NOT NULL`
  - `preferred_replenish_uom VARCHAR(24)` (nullable; optional rounding/display UOM)
  - `is_active BOOLEAN NOT NULL DEFAULT true`
  - `version INTEGER NOT NULL DEFAULT 1`
  - `created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
  - `updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
  - `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
  - `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- **Archival / Retention:** Deactivated via `is_active = false` (no physical delete when referenced by tasks, preserving historical auditability).

### 4.2 `internal_movement_tasks` (Task-Based Movements & Replenishment Tasks)
- **Purpose & Ownership:** Owned by WH-07. Tracks assignable floor work for planned internal movements (`task_type = 'internal_movement'`) and min/max replenishment (`task_type = 'replenishment'`).
- **Columns:**
  - `id UUID PRIMARY KEY`
  - `task_number VARCHAR(48) NOT NULL`
  - `task_type VARCHAR(24) NOT NULL` (`'internal_movement' | 'replenishment'`)
  - `warehouse_id UUID NOT NULL`
  - `client_id UUID NOT NULL`
  - `product_id UUID NOT NULL`
  - `slotting_rule_id UUID REFERENCES replenishment_slotting_rules(id) ON DELETE RESTRICT` (nullable; set for min/max replenishment)
  - `source_location_id UUID` (nullable if flexible at creation; required once selected/suggested)
  - `suggested_source_location_id UUID` (nullable; stores `picking_rule` recommendation for `OQ-WH07-03` override audit)
  - `source_override_reason TEXT` (nullable; required if `source_location_id <> suggested_source_location_id`)
  - `destination_location_id UUID NOT NULL`
  - `stock_state VARCHAR(16) NOT NULL` (`'available' | 'quarantined' | 'blocked' | 'damaged'`)
  - `batch_number VARCHAR(100)` (nullable)
  - `serial_number VARCHAR(128)` (nullable)
  - `expiry_date DATE` (nullable)
  - `target_qty_base NUMERIC(14, 4) NOT NULL`
  - `moved_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0`
  - `shortage_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0`
  - `status VARCHAR(24) NOT NULL DEFAULT 'pending'`
  - `priority VARCHAR(16) NOT NULL DEFAULT 'normal'`
  - `assigned_to UUID REFERENCES users(id) ON DELETE RESTRICT`
  - `assigned_at TIMESTAMPTZ`
  - `started_at TIMESTAMPTZ`
  - `completed_at TIMESTAMPTZ`
  - `cancelled_at TIMESTAMPTZ`
  - `cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT`
  - `cancel_reason TEXT`
  - `idempotency_key VARCHAR(128)`
  - `version INTEGER NOT NULL DEFAULT 1`
  - `created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
  - `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
  - `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- **Immutability:** Terminal statuses (`completed`, `cancelled`) locked by trigger `trg_internal_movement_tasks_terminal_immutable`.

### 4.3 `internal_movement_executions` (Immutable Execution & Ad-Hoc Transfer Log)
- **Purpose & Ownership:** Owned by WH-07. Immutable physical movement record for both **ad-hoc bin-to-bin transfers** (`task_id IS NULL`, `execution_mode = 'ad_hoc'`) and **task-backed executions** (`task_id IS NOT NULL`, `execution_mode IN ('task_movement', 'replenishment')`).
- **Columns:**
  - `id UUID PRIMARY KEY`
  - `execution_number VARCHAR(48) NOT NULL`
  - `execution_mode VARCHAR(24) NOT NULL` (`'ad_hoc' | 'task_movement' | 'replenishment'`)
  - `task_id UUID REFERENCES internal_movement_tasks(id) ON DELETE RESTRICT` (nullable for `ad_hoc`)
  - `warehouse_id UUID NOT NULL`
  - `client_id UUID NOT NULL`
  - `product_id UUID NOT NULL`
  - `from_location_id UUID NOT NULL`
  - `to_location_id UUID NOT NULL`
  - `stock_state VARCHAR(16) NOT NULL`
  - `batch_number VARCHAR(100)`
  - `serial_number VARCHAR(128)`
  - `expiry_date DATE`
  - `moved_uom_code VARCHAR(24) NOT NULL`
  - `uom_multiplier_snapshot NUMERIC(14, 4) NOT NULL`
  - `moved_qty NUMERIC(14, 4) NOT NULL`
  - `moved_base_qty NUMERIC(14, 4) NOT NULL`
  - `capacity_override_advisory BOOLEAN NOT NULL DEFAULT false`
  - `reason_code VARCHAR(48)` (required for `ad_hoc`)
  - `reason_notes TEXT`
  - `transfer_group_id UUID NOT NULL`
  - `out_ledger_entry_id UUID NOT NULL REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT`
  - `in_ledger_entry_id UUID NOT NULL REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT`
  - `idempotency_key VARCHAR(128)`
  - `executed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
  - `executed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- **Immutability:** Strictly `INSERT`-only via `trg_internal_movement_executions_immutable` (blocks `UPDATE` and `DELETE`).

### 4.4 `internal_movement_exceptions` (Task Exception Hold & Non-Self Resolution)
- **Purpose & Ownership:** Owned by WH-07. Mirrors WH-05 `putaway_exceptions` for task execution exceptions.
- **Columns:**
  - `id UUID PRIMARY KEY`
  - `task_id UUID NOT NULL REFERENCES internal_movement_tasks(id) ON DELETE RESTRICT`
  - `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`
  - `exception_type VARCHAR(32) NOT NULL` (`'source_short' | 'destination_blocked' | 'tracking_mismatch' | 'capacity_exceeded' | 'short_reserve'`)
  - `affected_qty_base NUMERIC(14, 4) NOT NULL`
  - `reason TEXT NOT NULL`
  - `resolution_status VARCHAR(32) NOT NULL DEFAULT 'pending'` (`'pending' | 'reopened' | 'resourced' | 'cancelled_remainder'`)
  - `reported_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
  - `resolved_by UUID REFERENCES users(id) ON DELETE RESTRICT`
  - `resolved_at TIMESTAMPTZ`
  - `resolution_notes TEXT`
  - `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`

---

## 5. Keys, Constraints, and Indexes Summary

- **Composite Foreign Keys (Cross-Module Integrity):**
  - `(client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id)` on all 3 core tables.
  - `(product_id, client_id) REFERENCES products(id, client_id)` on all 3 core tables.
  - Location FKs `(location_id, warehouse_id) REFERENCES locations(id, warehouse_id)` on `pick_location_id`, `source_location_id`, `destination_location_id`, `from_location_id`, `to_location_id`.
  - UOM FKs `(product_id, uom_code) REFERENCES product_uoms(product_id, uom_code)` on `preferred_replenish_uom` and `moved_uom_code`.
- **Key Check Constraints:**
  - `replenishment_slotting_rules`: `min_qty_base >= 0 AND max_qty_base > min_qty_base`.
  - `internal_movement_tasks`: `target_qty_base > 0`, `moved_qty_base >= 0`, `shortage_qty_base >= 0`, `moved_qty_base + shortage_qty_base <= target_qty_base`, `source_location_id IS NULL OR source_location_id <> destination_location_id`, `task_type <> 'replenishment' OR stock_state = 'available'`, `serial_number IS NULL OR target_qty_base = 1`, `status <> 'cancelled' OR cancel_reason IS NOT NULL`, `status <> 'completed' OR completed_at IS NOT NULL`.
  - `internal_movement_executions`: `from_location_id <> to_location_id`, `moved_qty > 0`, `moved_base_qty > 0`, `uom_multiplier_snapshot > 0`, `serial_number IS NULL OR moved_base_qty = 1`, `(execution_mode = 'ad_hoc' AND task_id IS NULL AND reason_code IS NOT NULL) OR (execution_mode IN ('task_movement', 'replenishment') AND task_id IS NOT NULL)`.
  - `internal_movement_exceptions`: `affected_qty_base > 0`, `resolved_by IS NULL OR resolved_by <> reported_by`.
- **Key Indexes & Access Patterns:**
  - `uq_repl_slotting_wh_client_sku_loc UNIQUE (warehouse_id, client_id, product_id, pick_location_id)`
  - `idx_repl_slotting_wh_active ON replenishment_slotting_rules(warehouse_id, is_active) WHERE is_active = true`
  - `uq_int_move_tasks_wh_num UNIQUE (warehouse_id, task_number)`
  - `idx_int_move_tasks_wh_queue ON internal_movement_tasks(warehouse_id, status, priority, created_at)`
  - `idx_int_move_tasks_open_repl ON internal_movement_tasks(warehouse_id, client_id, product_id, destination_location_id) WHERE task_type = 'replenishment' AND status IN ('pending', 'assigned', 'in_progress', 'exception_hold')`
  - `uq_int_move_tasks_idempotency UNIQUE (warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL`
  - `uq_int_move_exec_wh_num UNIQUE (warehouse_id, execution_number)`
  - `uq_int_move_exec_idempotency UNIQUE (warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL`
  - `idx_int_move_exec_task ON internal_movement_executions(task_id, executed_at)`

---

## 6. Movement Ledger Integration Design (`WH-06` Additive Extension)

1. **Additive Migration (`0011` — Design Only):**
   - Drop and recreate `chk_inv_ledger_type` on `inventory_ledger_entries` to add `'internal_transfer_out'`, `'internal_transfer_in'`, `'replenishment_out'`, `'replenishment_in'` without altering `0010_wh06_inventory_control.sql` or `trg_inv_ledger_immutable`.
2. **One Atomic Transaction per Movement Execution:**
   - Every ad-hoc transfer, task movement, or replenishment execution runs inside a single `withTransaction(pool, ...)` block:
     1. Check `idempotency_key` on `internal_movement_executions`; if present, return existing execution + `transfer_group_id` (`idempotentReplay: true`).
     2. Validate warehouse, client allocation, product/tracking, source/destination location eligibility, environment/hazard, and capacity.
     3. Lock source and destination `inventory_balances` rows `FOR UPDATE` in **deterministic order** (e.g., sorted by `(location_id, stock_state)`), verify `source.availableQtyBase = on_hand_qty_base - reserved_qty_base >= moved_base_qty`.
     4. **Decrement source first** (`on_hand_qty_base - moved_base_qty`) — guarantees serialized items drop from `1 → 0` before destination increments `0 → 1` (`uq_inv_balance_active_serial`).
     5. **Increment destination second** (`on_hand_qty_base + moved_base_qty`).
     6. Insert paired `inventory_ledger_entries` (`out` + `in`) sharing `transfer_group_id` and `source_module = 'wh07'`.
     7. Insert immutable `internal_movement_executions` referencing both ledger entry IDs.
     8. If task-backed, update `internal_movement_tasks.moved_qty_base`, `version = version + 1`, and transition to `completed` when `moved_qty_base + shortage_qty_base == target_qty_base`.
     9. Insert `audit_logs`.
   - Any failure rolls back the entire transaction; no partial/unposted execution state can exist.

---

## 7. Task Lifecycle & Concurrency Model

- **Permitted Transitions:**
  - `pending → assigned` (assign or self-claim)
  - `pending → in_progress` (direct start/claim)
  - `assigned → in_progress`
  - `in_progress → completed` *(via execution posting when remaining qty = 0)*
  - `assigned | in_progress → exception_hold` *(shortage/blocked bin)*
  - `exception_hold → in_progress` *(supervisor resolves/re-sources)*
  - `pending | assigned | in_progress | exception_hold → cancelled` *(mandatory `cancel_reason`)*
- **Concurrency Control:**
  - Optimistic `version` check (`WHERE id = $1 AND version = $2`) on all task state transitions.
  - `FOR UPDATE` row lock on `internal_movement_tasks` during execution confirmation + deterministic `FOR UPDATE` on source/destination `inventory_balances`.

---

## 8. Min/Max Slotting & Replenishment Model

- **SKU & Location Uniqueness:** `uq_repl_slotting_wh_client_sku_loc` ensures at most one rule per `(warehouse_id, client_id, product_id, pick_location_id)`.
- **Slotting Change Behavior:** Updating `min_qty_base`, `max_qty_base`, or `is_active = false` affects **future** evaluations only; already-open `internal_movement_tasks` retain their `target_qty_base` snapshot and `slotting_rule_id` reference until completed or cancelled.
- **Open-Task Aggregation & Duplicate Prevention:** Evaluation queries `idx_int_move_tasks_open_repl` to compute `open_qty = SUM(target_qty_base - moved_qty_base - shortage_qty_base)` and evaluates `effective = pick_available + open_qty <= min_qty_base`, then targets `max_qty_base - effective`, capped by reserve `availableQtyBase`.
- **Source Selection & Override:** Orders reserve stock by `products.picking_rule` (`FEFO`/`FIFO`/`LIFO`), records `suggested_source_location_id`, and requires `source_override_reason` if overridden.

---

## 9. RBAC, Warehouse/Client Scope & Audit Design

- **RBAC (`packages/contracts/src/common/roles.ts`):**
  - `WH07_READ_ROLES`: all 9 canonical roles.
  - `WH07_MANAGE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`.
  - `WH07_EXECUTE_ROLES`: `WH07_MANAGE_ROLES` + `picking_operator`, `receiving_operator`.
- **Scope & Audit:** `assertWarehouseScope` / `getEffectiveWarehouseIds` on every endpoint; immutable `audit_logs` on slotting rule changes, task lifecycle, ad-hoc transfers, and exception resolutions.

---

## 10. Idempotency & Transaction Boundaries

- `idempotency_key` unique indexes on `internal_movement_tasks(warehouse_id, idempotency_key)` and `internal_movement_executions(warehouse_id, idempotency_key)`.
- Ad-hoc transfers and task executions never leave half-posted state because ledger writes, balance updates, execution record, and task update share one `withTransaction(...)` boundary.

---

## 11. Migration Sequencing Proposal (`0011_wh07_replenishment_internal_movement.sql`)

1. `ALTER TABLE inventory_ledger_entries` (`chk_inv_ledger_type` additive extension).
2. `CREATE TABLE replenishment_slotting_rules` + indexes.
3. `CREATE TABLE internal_movement_tasks` + indexes + `trg_internal_movement_tasks_terminal_immutable`.
4. `CREATE TABLE internal_movement_executions` + indexes + `trg_internal_movement_executions_immutable`.
5. `CREATE TABLE internal_movement_exceptions` + indexes.
*(Note: `pg-mem` unit tests must add `0011` to `excludeFiles` due to PL/pgSQL `$$` triggers, with full live PostgreSQL 16+ verification in `wh07.postgres.test.ts`.)*

---

## 12. Shared Contract Impact Inventory (`@ops/contracts`)

- `packages/contracts/src/common/roles.ts`: add `WH07_READ_ROLES`, `WH07_MANAGE_ROLES`, `WH07_EXECUTE_ROLES`.
- `packages/contracts/src/wh06/inventory.contract.ts`: add `'internal_transfer_out'`, `'internal_transfer_in'`, `'replenishment_out'`, `'replenishment_in'` to `InventoryMovementTypeSchema`.
- `packages/contracts/src/wh07/movement.contract.ts` *(new)*: Zod schemas for slotting rules, movement tasks, ad-hoc transfers, task executions, replenishment evaluation, exceptions, and paginated queries.

---

## 13. Data Integrity & Failure / Recovery Scenarios

- **Rollbacks:** Any insufficient `availableQtyBase`, destination incompatibility, or strict capacity failure rolls back the transaction cleanly (`409 CONFLICT`).
- **Post-Completion Error:** Corrected via compensating ad-hoc bin-to-bin transfer (ledger and execution rows remain immutable).
- **WH-08 Boundary:** `reserved_qty_base` is read-only in WH-07 (`availableQtyBase = on_hand_qty_base - reserved_qty_base`) and never mutated.

---

## 14. Open Technical Questions

- None blocking `M07-C02`. Exact SQL constraint names, partial index predicates, and deadlock-prevention lock ordering will be finalized in `M07-C02`.

---

## 15. Exact Acceptance Criteria for `M07-C02`

`M07-C02` (Constraints, Indexes & Integrity Rules) must:
1. Finalize the complete PostgreSQL `CHECK`, `UNIQUE`, `FK`, and `TRIGGER` register for `0011`.
2. Finalize the complete index register and verify `pg-mem` vs. PostgreSQL 16+ compatibility.
3. Validate deterministic multi-row `FOR UPDATE` lock ordering across concurrent transfers, replenishment evaluations, and WH-06 adjustments/state transitions.
4. Confirm zero conflicts with `0001`–`0010` and `WH-08` reservation boundaries.


---

# Part II — M07-C02: Constraints, Indexes & Integrity Rules

**Status:** `M07-C02` Complete *(Ready for Review — Not Approved for Implementation Yet)*  
**Next Checkpoint:** `M07-C03` — Schema Consolidation & Migration Approval Readiness *(awaiting review and explicit authorization)*  
**Scope:** Integrity specification only. No SQL migration (`0011`) or application code is created or modified here.

---

## 16. Final Constraint Matrix (`0011_wh07_replenishment_internal_movement.sql` Target)

| Table | Constraint Name | Type | Definition / Rule |
|---|---|---|---|
| `replenishment_slotting_rules` | `pk_repl_slotting_rules` | `PRIMARY KEY` | `(id)` |
| `replenishment_slotting_rules` | `uq_repl_slotting_wh_client_sku_loc` | `UNIQUE` | `(warehouse_id, client_id, product_id, pick_location_id)` |
| `replenishment_slotting_rules` | `fk_repl_slotting_allocation` | `FOREIGN KEY` | `(client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT` |
| `replenishment_slotting_rules` | `fk_repl_slotting_product` | `FOREIGN KEY` | `(product_id, client_id) REFERENCES products(id, client_id) ON DELETE RESTRICT` |
| `replenishment_slotting_rules` | `fk_repl_slotting_location` | `FOREIGN KEY` | `(pick_location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT` |
| `replenishment_slotting_rules` | `fk_repl_slotting_uom` | `FOREIGN KEY` | `(product_id, preferred_replenish_uom) REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT` |
| `replenishment_slotting_rules` | `chk_repl_slotting_thresholds` | `CHECK` | `min_qty_base >= 0 AND max_qty_base > min_qty_base` |
| `internal_movement_tasks` | `pk_int_move_tasks` | `PRIMARY KEY` | `(id)` |
| `internal_movement_tasks` | `uq_int_move_tasks_wh_num` | `UNIQUE` | `(warehouse_id, task_number)` |
| `internal_movement_tasks` | `fk_int_move_tasks_allocation` | `FOREIGN KEY` | `(client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT` |
| `internal_movement_tasks` | `fk_int_move_tasks_product` | `FOREIGN KEY` | `(product_id, client_id) REFERENCES products(id, client_id) ON DELETE RESTRICT` |
| `internal_movement_tasks` | `fk_int_move_tasks_source_loc` | `FOREIGN KEY` | `(source_location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT` |
| `internal_movement_tasks` | `fk_int_move_tasks_suggested_loc` | `FOREIGN KEY` | `(suggested_source_location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT` |
| `internal_movement_tasks` | `fk_int_move_tasks_dest_loc` | `FOREIGN KEY` | `(destination_location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT` |
| `internal_movement_tasks` | `fk_int_move_tasks_slotting` | `FOREIGN KEY` | `(slotting_rule_id) REFERENCES replenishment_slotting_rules(id) ON DELETE RESTRICT` |
| `internal_movement_tasks` | `chk_int_move_tasks_type` | `CHECK` | `task_type IN ('internal_movement', 'replenishment')` |
| `internal_movement_tasks` | `chk_int_move_tasks_state` | `CHECK` | `stock_state IN ('available', 'quarantined', 'blocked', 'damaged')` |
| `internal_movement_tasks` | `chk_int_move_tasks_repl_avail` | `CHECK` | `task_type <> 'replenishment' OR stock_state = 'available'` |
| `internal_movement_tasks` | `chk_int_move_tasks_status` | `CHECK` | `status IN ('pending', 'assigned', 'in_progress', 'exception_hold', 'completed', 'cancelled')` |
| `internal_movement_tasks` | `chk_int_move_tasks_priority` | `CHECK` | `priority IN ('normal', 'high', 'urgent')` |
| `internal_movement_tasks` | `chk_int_move_tasks_qtys` | `CHECK` | `target_qty_base > 0 AND moved_qty_base >= 0 AND shortage_qty_base >= 0 AND moved_qty_base + shortage_qty_base <= target_qty_base` |
| `internal_movement_tasks` | `chk_int_move_tasks_distinct_locs` | `CHECK` | `source_location_id IS NULL OR source_location_id <> destination_location_id` |
| `internal_movement_tasks` | `chk_int_move_tasks_serial_qty` | `CHECK` | `serial_number IS NULL OR target_qty_base = 1` |
| `internal_movement_tasks` | `chk_int_move_tasks_override_reason` | `CHECK` | `suggested_source_location_id IS NULL OR source_location_id IS NULL OR source_location_id = suggested_source_location_id OR source_override_reason IS NOT NULL` |
| `internal_movement_tasks` | `chk_int_move_tasks_assigned` | `CHECK` | `status <> 'assigned' OR assigned_to IS NOT NULL` |
| `internal_movement_tasks` | `chk_int_move_tasks_cancel` | `CHECK` | `status <> 'cancelled' OR (cancel_reason IS NOT NULL AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL)` |
| `internal_movement_tasks` | `chk_int_move_tasks_completed` | `CHECK` | `status <> 'completed' OR (completed_at IS NOT NULL AND moved_qty_base + shortage_qty_base = target_qty_base)` |
| `internal_movement_executions` | `pk_int_move_exec` | `PRIMARY KEY` | `(id)` |
| `internal_movement_executions` | `uq_int_move_exec_wh_num` | `UNIQUE` | `(warehouse_id, execution_number)` |
| `internal_movement_executions` | `uq_int_move_exec_transfer_group` | `UNIQUE` | `(transfer_group_id)` |
| `internal_movement_executions` | `fk_int_move_exec_task` | `FOREIGN KEY` | `(task_id) REFERENCES internal_movement_tasks(id) ON DELETE RESTRICT` |
| `internal_movement_executions` | `fk_int_move_exec_allocation` | `FOREIGN KEY` | `(client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT` |
| `internal_movement_executions` | `fk_int_move_exec_product` | `FOREIGN KEY` | `(product_id, client_id) REFERENCES products(id, client_id) ON DELETE RESTRICT` |
| `internal_movement_executions` | `fk_int_move_exec_uom` | `FOREIGN KEY` | `(product_id, moved_uom_code) REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT` |
| `internal_movement_executions` | `fk_int_move_exec_from_loc` | `FOREIGN KEY` | `(from_location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT` |
| `internal_movement_executions` | `fk_int_move_exec_to_loc` | `FOREIGN KEY` | `(to_location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT` |
| `internal_movement_executions` | `fk_int_move_exec_out_ledger` | `FOREIGN KEY` | `(out_ledger_entry_id) REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT` |
| `internal_movement_executions` | `fk_int_move_exec_in_ledger` | `FOREIGN KEY` | `(in_ledger_entry_id) REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT` |
| `internal_movement_executions` | `chk_int_move_exec_mode` | `CHECK` | `(execution_mode = 'ad_hoc' AND task_id IS NULL AND reason_code IS NOT NULL) OR (execution_mode IN ('task_movement', 'replenishment') AND task_id IS NOT NULL)` |
| `internal_movement_executions` | `chk_int_move_exec_distinct_locs` | `CHECK` | `from_location_id <> to_location_id` |
| `internal_movement_executions` | `chk_int_move_exec_qtys` | `CHECK` | `uom_multiplier_snapshot > 0 AND moved_qty > 0 AND moved_base_qty > 0` |
| `internal_movement_executions` | `chk_int_move_exec_serial_qty` | `CHECK` | `serial_number IS NULL OR moved_base_qty = 1` |
| `internal_movement_executions` | `chk_int_move_exec_ledger_pair` | `CHECK` | `out_ledger_entry_id <> in_ledger_entry_id` |
| `internal_movement_exceptions` | `pk_int_move_exceptions` | `PRIMARY KEY` | `(id)` |
| `internal_movement_exceptions` | `fk_int_move_exc_task` | `FOREIGN KEY` | `(task_id) REFERENCES internal_movement_tasks(id) ON DELETE RESTRICT` |
| `internal_movement_exceptions` | `chk_int_move_exc_type` | `CHECK` | `exception_type IN ('source_short', 'destination_blocked', 'tracking_mismatch', 'capacity_exceeded', 'short_reserve')` |
| `internal_movement_exceptions` | `chk_int_move_exc_qty` | `CHECK` | `affected_qty_base > 0` |
| `internal_movement_exceptions` | `chk_int_move_exc_status` | `CHECK` | `resolution_status IN ('pending', 'reopened', 'resourced', 'cancelled_remainder')` |
| `internal_movement_exceptions` | `chk_int_move_exc_non_self` | `CHECK` | `resolved_by IS NULL OR resolved_by <> reported_by` |
| `internal_movement_exceptions` | `chk_int_move_exc_resolved` | `CHECK` | `resolution_status = 'pending' OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND resolution_notes IS NOT NULL)` |

*(Plus additive `ALTER TABLE inventory_ledger_entries` updating `chk_inv_ledger_type` with `'internal_transfer_out'`, `'internal_transfer_in'`, `'replenishment_out'`, `'replenishment_in'`.)*

---

## 17. Final Index Matrix & Query Rationale

| Table | Index Name | Columns / Predicate | Unique? | Query Rationale |
|---|---|---|---|---|
| `replenishment_slotting_rules` | `uq_repl_slotting_wh_client_sku_loc` | `(warehouse_id, client_id, product_id, pick_location_id)` | Yes | Enforces 1 rule per SKU + pick bin |
| `replenishment_slotting_rules` | `idx_repl_slotting_wh_active` | `(warehouse_id, client_id, is_active)` | No | Fast on-demand replenishment scan |
| `internal_movement_tasks` | `uq_int_move_tasks_wh_num` | `(warehouse_id, task_number)` | Yes | Warehouse-scoped task lookup |
| `internal_movement_tasks` | `uq_int_move_tasks_idempotency` | `(warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL` | Yes | Duplicate task-create prevention |
| `internal_movement_tasks` | `idx_int_move_tasks_wh_queue` | `(warehouse_id, status, priority, created_at)` | No | Task queue listing & filtering |
| `internal_movement_tasks` | `idx_int_move_tasks_assignee` | `(assigned_to, status) WHERE assigned_to IS NOT NULL` | No | Operator "My Tasks" queue |
| `internal_movement_tasks` | `idx_int_move_tasks_open_repl` | `(warehouse_id, client_id, product_id, destination_location_id) WHERE task_type = 'replenishment' AND status IN ('pending', 'assigned', 'in_progress', 'exception_hold')` | No | Fast `open_replenishment_inbound_qty_base` sum |
| `internal_movement_executions` | `uq_int_move_exec_wh_num` | `(warehouse_id, execution_number)` | Yes | Warehouse-scoped execution lookup |
| `internal_movement_executions` | `uq_int_move_exec_idempotency` | `(warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL` | Yes | Ad-hoc & task-execution replay protection |
| `internal_movement_executions` | `uq_int_move_exec_transfer_group` | `(transfer_group_id)` | Yes | 1:1 link to WH-06 paired ledger entries |
| `internal_movement_executions` | `idx_int_move_exec_task` | `(task_id, executed_at) WHERE task_id IS NOT NULL` | No | Execution history on task detail |
| `internal_movement_executions` | `idx_int_move_exec_wh_time` | `(warehouse_id, executed_at DESC)` | No | Warehouse movement history tab |
| `internal_movement_exceptions` | `idx_int_move_exc_wh_status` | `(warehouse_id, resolution_status, created_at)` | No | Open exceptions queue |
| `internal_movement_exceptions` | `idx_int_move_exc_task` | `(task_id, created_at)` | No | Exceptions on task detail |

---

## 18. Critical Integrity Reviews (A – G)

### A. Ad-Hoc Transfer Idempotency
- **Identity & Scope:** `uq_int_move_exec_idempotency` on `internal_movement_executions(warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL` covers **all** executions (both `ad_hoc` with `task_id IS NULL` and task-backed executions).
- **Payload Fingerprint Mismatch:** Add `request_fingerprint VARCHAR(64)` (SHA-256 of canonicalized `clientId`, `productId`, `fromLocationId`, `toLocationId`, `stockState`, `batchNumber`, `serialNumber`, `expiryDate`, `movedUomCode`, `movedQty`, `taskId`) on `internal_movement_executions`. On `idempotency_key` hit, if `request_fingerprint` differs, reject with `409 CONFLICT`; if it matches, return the stored `execution`, `transfer_group_id`, `out_ledger_entry_id`, `in_ledger_entry_id`, and `idempotentReplay: true`.
- **Concurrent Duplicate Handling:** `uq_int_move_exec_idempotency` guarantees at most one winner; a concurrent duplicate either hits the pre-check or catches PostgreSQL `23505` and replays the committed row (if fingerprint matches) or returns `409`.
- **Retention:** `internal_movement_executions` is immutable and never deleted, so idempotency records are permanently retained.

### B. Paired Ledger Integrity
- **Why FK Alone Is Insufficient:** Two FKs (`out_ledger_entry_id`, `in_ledger_entry_id`) prove two ledger rows exist, not that they form a balanced movement pair.
- **Transactional & Structural Guarantees:**
  1. Both `inventory_ledger_entries` rows (`out` with `qty_delta_base = -moved_base_qty`, `in` with `qty_delta_base = +moved_base_qty`) and the `internal_movement_executions` row are inserted in **one** `withTransaction(...)` block. If any step fails, PostgreSQL rolls back the entire transaction—no half-pair can ever commit.
  2. `inventory_ledger_entries.idempotency_key` uses derived keys (`${execId}-out` and `${execId}-in`) so it never collides with `uq_inv_ledger_idempotency (warehouse_id, idempotency_key)`.
  3. `out_ledger_entry_id <> in_ledger_entry_id` (`chk_int_move_exec_ledger_pair`) + `uq_int_move_exec_transfer_group` bind the pair 1:1 to `transfer_group_id`, with identical `product_id`, `client_id`, `stock_state`, `batch_number`, `serial_number`, and `expiry_date` enforced by the service layer.

### C. Replenishment Deduplication
- **Open States:** `status IN ('pending', 'assigned', 'in_progress', 'exception_hold')`. Completed and cancelled tasks are excluded so future replenishment triggers normally.
- **Why `idx_int_move_tasks_open_repl` Is Necessary But Not Sufficient:** The partial index is non-unique (legitimately allowing multiple open tasks if a deficit is split across two reserve bins or an earlier task is in `exception_hold`). To prevent **concurrent** evaluations from double-triggering, the evaluation transaction acquires `FOR UPDATE` on the `replenishment_slotting_rules` row before summing `open_replenishment_inbound_qty_base = SUM(target_qty_base - moved_qty_base - shortage_qty_base)` via `idx_int_move_tasks_open_repl`.

### D. Task Lifecycle & Immutability
- **Permitted Transitions:** `pending → assigned | in_progress | cancelled`; `assigned → in_progress | exception_hold | cancelled`; `in_progress → completed | exception_hold | cancelled`; `exception_hold → in_progress | cancelled`.
- **Inventory-Posting Transition:** Only execution confirmation (`internal_movement_executions`) posts to WH-06. Task status transitions (`assign`, `claim`, `start`, `exception_hold`, `cancel`) **never** mutate `inventory_balances` or `inventory_ledger_entries`.
- **Partial Execution & Remainder:** `moved_qty_base` increments on each execution; remaining qty (`target_qty_base - moved_qty_base - shortage_qty_base`) stays open until completed, put on `exception_hold`, or cancelled (recording `shortage_qty_base` if closed short).
- **Terminal Immutability & Concurrency:** `trg_internal_movement_tasks_terminal_immutable` blocks any `UPDATE`/`DELETE` once `status IN ('completed', 'cancelled')`. Non-terminal updates use optimistic `version = version + 1`.

### E. Exception Integrity Rules
- **DB Enforcement:** `chk_int_move_exc_non_self` (`resolved_by IS NULL OR resolved_by <> reported_by`) + `chk_int_move_exc_resolved` (requires `resolved_by`, `resolved_at`, `resolution_notes` when `resolution_status <> 'pending'`).
- **Concurrency:** Resolution locks the `internal_movement_exceptions` row and parent `internal_movement_tasks` row `FOR UPDATE` in a single transaction.

### F. Slotting-Rule Integrity
- `uq_repl_slotting_wh_client_sku_loc` enforces uniqueness; `chk_repl_slotting_thresholds` enforces `min_qty_base >= 0 AND max_qty_base > min_qty_base`; `NUMERIC(14,4)` matches WH-03/WH-06 `base_uom`; composite FKs enforce `(client_id, warehouse_id)`, `(product_id, client_id)`, and `(pick_location_id, warehouse_id)`. Deactivating or editing a rule does not mutate already-open tasks.

### G. Serial, Lot & Balance Integrity
- **Active Serial Uniqueness (`uq_inv_balance_active_serial`):** Every serialized execution (`qty_base = 1`) **decrements source `on_hand_qty_base` from `1 → 0` before incrementing destination `0 → 1`**.
- **Deterministic Lock Ordering:** Source and destination `inventory_balances` rows are locked `FOR UPDATE` in deterministic `(location_id, stock_state)` order to prevent deadlocks.
- **Non-Negative & WH-08 Boundary:** `source.on_hand_qty_base - source.reserved_qty_base >= moved_base_qty`; `reserved_qty_base` is never mutated.

---

## 19. Migration `0011` Readiness & Sequencing

- **Filename:** `0011_wh07_replenishment_internal_movement.sql` (additive; `0001`–`0010` untouched so `migrator.ts` SHA-256 checksums remain valid).
- **Creation Order:**
  1. `ALTER TABLE inventory_ledger_entries` (drop/re-add `chk_inv_ledger_type` with 4 new movement types).
  2. `CREATE TABLE replenishment_slotting_rules` + indexes.
  3. `CREATE TABLE internal_movement_tasks` + indexes + `trg_internal_movement_tasks_terminal_immutable`.
  4. `CREATE TABLE internal_movement_executions` + indexes + `trg_internal_movement_executions_immutable`.
  5. `CREATE TABLE internal_movement_exceptions` + indexes.
- **`pg-mem` vs. Live PostgreSQL:** Because `0011` uses PL/pgSQL `$$` triggers and partial indexes, `0011` will be added to `pg-mem` `excludeFiles` in unit tests and verified in full on live PostgreSQL 16+ (`wh07.postgres.test.ts`).

---

## 20. Remaining Technical Questions & `M07-C03` Acceptance Criteria

- **Remaining Technical Questions:** None. All integrity gaps (`request_fingerprint` on `internal_movement_executions`, `${execId}-out`/`-in` ledger idempotency keys, `FOR UPDATE` on slotting rule during evaluation, and `chk_inv_ledger_type` additive migration) are resolved at the design level.
- **Exact Acceptance Criteria for `M07-C03` (Schema Consolidation & Migration Approval Readiness):**
  1. Consolidate `M07-C01` + `M07-C02` into a single migration-ready SQL DDL specification for `0011_wh07_replenishment_internal_movement.sql`.
  2. Verify zero conflicts with `0001`–`0010` and `migrator.ts` checksums.
  3. Complete a final readiness checklist confirming zero blockers before authorizing `M07-D01`.


---

# Part III — M07-C03: Consolidated Authoritative Schema & Migration `0011` Readiness

**Status:** `M07-C03` Complete (**Ready for Migration `0011` & `M07-D01` Implementation Authorization**)  
**Next Checkpoint:** `M07-D01` — Migration `0011`, Shared Zod Contracts & Core WH-07 Backend API *(not started; awaiting explicit authorization)*  
**Scope:** Consolidated design and readiness review only. No SQL migration files or application code have been created or modified.

---

## 21. Inconsistencies Resolved Between `M07-C01` and `M07-C02`

1. **`request_fingerprint` on `internal_movement_executions`:** Added `request_fingerprint VARCHAR(64)` (missing in `C01` column list, introduced in `C02` Section 18.A) plus `chk_int_move_exec_fingerprint CHECK (idempotency_key IS NULL OR request_fingerprint IS NOT NULL)`.
2. **`in_progress` Assignee Requirement:** Strengthened `chk_int_move_tasks_assigned` to `status NOT IN ('assigned', 'in_progress') OR (assigned_to IS NOT NULL AND assigned_at IS NOT NULL)` so claimed/started tasks always record their operator.
3. **Non-Empty Reason Strings & PostgreSQL `NULL` Semantics:** Updated `cancel_reason`, `source_override_reason`, and `resolution_notes` checks to require `LENGTH(TRIM(...)) > 0`. Documented PostgreSQL `MATCH SIMPLE` behavior on `fk_repl_slotting_uom` (`preferred_replenish_uom IS NULL` skips composite FK check cleanly) and `NULL`-safe `chk_int_move_exc_non_self` (`resolved_by IS NULL OR resolved_by <> reported_by`).

---

## 22. Authoritative Consolidated Schema (`0011_wh07_replenishment_internal_movement.sql`)

### 22.1 Additive WH-06 Ledger Extension
- `ALTER TABLE inventory_ledger_entries DROP CONSTRAINT IF EXISTS chk_inv_ledger_type;`
- `ALTER TABLE inventory_ledger_entries ADD CONSTRAINT chk_inv_ledger_type CHECK (movement_type IN ('putaway_receipt', 'state_transfer_out', 'state_transfer_in', 'adjustment_in', 'adjustment_out', 'cycle_count_variance_in', 'cycle_count_variance_out', 'reconciliation_adjustment', 'reversal', 'internal_transfer_out', 'internal_transfer_in', 'replenishment_out', 'replenishment_in'));`
- Historical `0010_wh06_inventory_control.sql` and `trg_inv_ledger_immutable` remain untouched.

### 22.2 `replenishment_slotting_rules`
- **Columns:** `id UUID PK`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `pick_location_id UUID NOT NULL`, `min_qty_base NUMERIC(14,4) NOT NULL`, `max_qty_base NUMERIC(14,4) NOT NULL`, `preferred_replenish_uom VARCHAR(24)`, `is_active BOOLEAN NOT NULL DEFAULT true`, `version INTEGER NOT NULL DEFAULT 1`, `created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- **Constraints:** `uq_repl_slotting_wh_client_sku_loc UNIQUE (warehouse_id, client_id, product_id, pick_location_id)`, `fk_repl_slotting_allocation`, `fk_repl_slotting_product`, `fk_repl_slotting_location`, `fk_repl_slotting_uom` (`MATCH SIMPLE`), `chk_repl_slotting_thresholds (min_qty_base >= 0 AND max_qty_base > min_qty_base)`.
- **Indexes:** `uq_repl_slotting_wh_client_sku_loc`, `idx_repl_slotting_wh_active (warehouse_id, client_id, is_active)`.

### 22.3 `internal_movement_tasks`
- **Columns:** `id UUID PK`, `task_number VARCHAR(48) NOT NULL`, `task_type VARCHAR(24) NOT NULL`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `slotting_rule_id UUID REFERENCES replenishment_slotting_rules(id) ON DELETE RESTRICT`, `source_location_id UUID`, `suggested_source_location_id UUID`, `source_override_reason TEXT`, `destination_location_id UUID NOT NULL`, `stock_state VARCHAR(16) NOT NULL`, `batch_number VARCHAR(100)`, `serial_number VARCHAR(128)`, `expiry_date DATE`, `target_qty_base NUMERIC(14,4) NOT NULL`, `moved_qty_base NUMERIC(14,4) NOT NULL DEFAULT 0`, `shortage_qty_base NUMERIC(14,4) NOT NULL DEFAULT 0`, `status VARCHAR(24) NOT NULL DEFAULT 'pending'`, `priority VARCHAR(16) NOT NULL DEFAULT 'normal'`, `assigned_to UUID REFERENCES users(id) ON DELETE RESTRICT`, `assigned_at TIMESTAMPTZ`, `started_at TIMESTAMPTZ`, `completed_at TIMESTAMPTZ`, `cancelled_at TIMESTAMPTZ`, `cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `cancel_reason TEXT`, `idempotency_key VARCHAR(128)`, `version INTEGER NOT NULL DEFAULT 1`, `created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- **Constraints:** `uq_int_move_tasks_wh_num`, composite FKs (`allocation`, `product`, `source_loc`, `suggested_loc`, `dest_loc`), `chk_int_move_tasks_type`, `chk_int_move_tasks_state`, `chk_int_move_tasks_repl_avail`, `chk_int_move_tasks_status`, `chk_int_move_tasks_priority`, `chk_int_move_tasks_qtys`, `chk_int_move_tasks_distinct_locs`, `chk_int_move_tasks_serial_qty`, `chk_int_move_tasks_override_reason` (`LENGTH(TRIM(source_override_reason)) > 0`), `chk_int_move_tasks_assigned` (`status NOT IN ('assigned', 'in_progress') OR (assigned_to IS NOT NULL AND assigned_at IS NOT NULL)`), `chk_int_move_tasks_cancel`, `chk_int_move_tasks_completed`.
- **Indexes & Trigger:** `uq_int_move_tasks_idempotency`, `idx_int_move_tasks_wh_queue`, `idx_int_move_tasks_assignee`, `idx_int_move_tasks_open_repl`, and `trg_internal_movement_tasks_terminal_immutable` (blocks `UPDATE`/`DELETE` when `OLD.status IN ('completed', 'cancelled')`).

### 22.4 `internal_movement_executions`
- **Columns:** `id UUID PK`, `execution_number VARCHAR(48) NOT NULL`, `execution_mode VARCHAR(24) NOT NULL`, `task_id UUID REFERENCES internal_movement_tasks(id) ON DELETE RESTRICT`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `from_location_id UUID NOT NULL`, `to_location_id UUID NOT NULL`, `stock_state VARCHAR(16) NOT NULL`, `batch_number VARCHAR(100)`, `serial_number VARCHAR(128)`, `expiry_date DATE`, `moved_uom_code VARCHAR(24) NOT NULL`, `uom_multiplier_snapshot NUMERIC(14,4) NOT NULL`, `moved_qty NUMERIC(14,4) NOT NULL`, `moved_base_qty NUMERIC(14,4) NOT NULL`, `capacity_override_advisory BOOLEAN NOT NULL DEFAULT false`, `reason_code VARCHAR(48)`, `reason_notes TEXT`, `transfer_group_id UUID NOT NULL`, `out_ledger_entry_id UUID NOT NULL REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT`, `in_ledger_entry_id UUID NOT NULL REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT`, `idempotency_key VARCHAR(128)`, `request_fingerprint VARCHAR(64)`, `executed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `executed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- **Constraints:** `uq_int_move_exec_wh_num`, `uq_int_move_exec_transfer_group`, composite FKs (`allocation`, `product`, `uom`, `from_loc`, `to_loc`), `chk_int_move_exec_mode`, `chk_int_move_exec_distinct_locs`, `chk_int_move_exec_qtys`, `chk_int_move_exec_serial_qty`, `chk_int_move_exec_ledger_pair`, `chk_int_move_exec_fingerprint`.
- **Indexes & Trigger:** `uq_int_move_exec_idempotency`, `idx_int_move_exec_task`, `idx_int_move_exec_wh_time`, and `trg_internal_movement_executions_immutable` (blocks all `UPDATE`/`DELETE`).

### 22.5 `internal_movement_exceptions`
- **Columns:** `id UUID PK`, `task_id UUID NOT NULL REFERENCES internal_movement_tasks(id) ON DELETE RESTRICT`, `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`, `exception_type VARCHAR(32) NOT NULL`, `affected_qty_base NUMERIC(14,4) NOT NULL`, `reason TEXT NOT NULL`, `resolution_status VARCHAR(32) NOT NULL DEFAULT 'pending'`, `reported_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `resolved_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `resolved_at TIMESTAMPTZ`, `resolution_notes TEXT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- **Constraints & Indexes:** `chk_int_move_exc_type`, `chk_int_move_exc_qty`, `chk_int_move_exc_status`, `chk_int_move_exc_non_self`, `chk_int_move_exc_resolved` (`LENGTH(TRIM(resolution_notes)) > 0`), `idx_int_move_exc_wh_status`, `idx_int_move_exc_task`.

---

## 23. Final Transaction, Idempotency, Replenishment & Verification Rules

1. **Atomic Execution & Ledger Pairing:** One `withTransaction(...)` block locks balances `FOR UPDATE` in deterministic `(location_id, stock_state)` order, checks `on_hand_qty_base - reserved_qty_base >= moved_base_qty`, decrements source first (serial `1 → 0` before `0 → 1`), inserts paired `inventory_ledger_entries` (`${execId}-out` / `${execId}-in`), inserts `internal_movement_executions`, updates task progress/status if task-backed, and writes `audit_logs`.
2. **Idempotency:** `uq_int_move_exec_idempotency (warehouse_id, idempotency_key)` + `request_fingerprint` enforces replay on match and `409 CONFLICT` on payload mismatch for both ad-hoc and task executions.
3. **Replenishment Deduplication:** `POST /api/v1/replenishment/evaluate` locks `replenishment_slotting_rules` `FOR UPDATE`, sums `open_qty` via `idx_int_move_tasks_open_repl`, evaluates `effective <= min_qty_base`, targets `max_qty_base - effective`, caps by reserve `availableQtyBase`, and preserves open tasks if rules change later.
4. **Migration `0011` Runner & Compatibility:** Runs inside `migrator.ts` `withTransaction(...)` with SHA-256 checksum recorded in `schema_migrations`; zero impact on `0001`–`0010` checksums or existing rows.

---

## 24. Downstream Implementation & Verification Inventory (`M07-D01`+)

- **`@ops/contracts`:** Add `WH07_READ_ROLES` / `WH07_MANAGE_ROLES` / `WH07_EXECUTE_ROLES` in `roles.ts`, extend `InventoryMovementTypeSchema` in `wh06/inventory.contract.ts`, and create `packages/contracts/src/wh07/movement.contract.ts`.
- **`@ops/api`:** `backend/src/db/migrations/0011_wh07_replenishment_internal_movement.sql`, `backend/src/modules/wh07/{wh07.repository.ts, wh07.service.ts, wh07.routes.ts}`, registered in `app.ts`.
- **`@ops/web` (Future Phase E):** `frontend/src/services/wh07Client.ts` + `/replenishment` or `/movements` workspace using `@ops/ui`.
- **Live PostgreSQL 16+ Tests (`wh07.postgres.test.ts`):** Verify `0011` migration, triggers, ad-hoc idempotency & fingerprint mismatch, paired ledger atomicity, serial transfer safety, `reserved_qty_base` protection, concurrent replenishment evaluation deduplication, non-self exception resolution, and RBAC/warehouse scope.

---

## 25. Migration Approval Readiness Checklist & `M07-D01` Entry Criteria

- [x] `OQ-WH07-01`–`08` formally locked (`M07-B02`).
- [x] All 4 WH-07 tables, 14 indexes, constraints, and 2 immutability triggers consolidated without contradictions.
- [x] WH-06 append-only ledger & WH-08 `reserved_qty_base = 0` boundaries preserved.
- [x] Historical migrations `0001`–`0010` untouched.
- **Ready for `M07-D01`:** Migration `0011_wh07_replenishment_internal_movement.sql`, `@ops/contracts` updates, and core WH-07 backend API *(awaiting explicit authorization)*.
