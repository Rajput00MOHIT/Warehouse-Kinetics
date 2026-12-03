# WH-09 · M09-C01 — Schema & Migration Design

**Module:** `WH-09` — Picking & Wave Execution  
**Phase / Task:** Phase C · `M09-C01` (Schema & Migration Design)  
**Date:** 2026-11-26  
**Execution Mode:** READ-ONLY design and documentation — no SQL migration files, code, contracts, routes, or permission changes  
**Repository Checkpoint:** `M09-B02` PO-Approved (`OQ-WH09-01`–`06`, `2026-11-26`); Phase C unblocked

---

## 1. Source Documents & Code Inspected

- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
- [m09-b02-product-owner-decision-lock.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-09/m09-b02-product-owner-decision-lock.md)
- [m09-b01-workflows-and-business-rules.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-09/m09-b01-workflows-and-business-rules.md)
- [wh-09-phase-a-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-09/wh-09-phase-a-domain-research-and-existing-state-audit.md)
- [wh-08-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-08/wh-08-schema-and-migration-plan.md) (Parts IV–V: `M08-C03-R01`, `M08-C03-R02`)
- [0009_wh05_putaway_storage.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0009_wh05_putaway_storage.sql)
- [0010_wh06_inventory_control.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0010_wh06_inventory_control.sql)
- [0011_wh07_replenishment_internal_movement.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0011_wh07_replenishment_internal_movement.sql)
- [0012_wh08_order_fulfillment.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0012_wh08_order_fulfillment.sql)
- [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts)
- [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md)

---

## 2. PO-Approved Decisions Governing This Design

| OQ ID | Decision | Approved Option |
|---|---|---|
| `OQ-WH09-01` | Picking Strategy | Discrete single-order picking only |
| `OQ-WH09-02` | Wave Planning | Direct `released_to_picking` → `pick_tasks`; no Phase 1 wave subsystem |
| `OQ-WH09-03` | Pick-Path Ordering | `locations.location_code ASC` |
| `OQ-WH09-04` | Short-Pick Escalation | Manual/advisory escalation to `WH-06` cycle counting |
| `OQ-WH09-05` | Staging & Deduction | `M08-C03-R02` 5-way commit (`pick_out` deduction + logical `picked` state) |
| `OQ-WH09-06` | Role Separation | `WH09_READ_ROLES` / `WH09_MANAGE_ROLES` / `WH09_EXECUTE_ROLES` |

---

## 3. Migration Target

- **Filename:** `0013_wh09_picking_execution.sql`
- **Target:** PostgreSQL 16+
- **Prerequisite migrations:** `0001`–`0012` applied
- **Convention:** UUID primary keys, `warehouse_id` scoping, composite FKs, `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `version INTEGER NOT NULL DEFAULT 1` for optimistic concurrency, `snake_case` naming, `chk_` prefix for CHECK constraints, `fk_` for FKs, `uq_` for unique indexes, `idx_` for general indexes

---

## 4. Additive `chk_inv_ledger_type` Extension

Following the proven `0011` pattern (DROP + ADD), `0013` must additively extend `chk_inv_ledger_type` to include `'pick_out'` while preserving all existing types from `0010` and `0011`:

```sql
-- Additive WH-06 ledger movement_type extension (preserving 0011 values)
ALTER TABLE inventory_ledger_entries
  DROP CONSTRAINT IF EXISTS chk_inv_ledger_type;

ALTER TABLE inventory_ledger_entries
  ADD CONSTRAINT chk_inv_ledger_type CHECK (
    movement_type IN (
      'putaway_receipt',
      'state_transfer_out',
      'state_transfer_in',
      'adjustment_in',
      'adjustment_out',
      'cycle_count_variance_in',
      'cycle_count_variance_out',
      'reconciliation_adjustment',
      'reversal',
      'internal_transfer_out',
      'internal_transfer_in',
      'replenishment_out',
      'replenishment_in',
      'pick_out'
    )
  );
```

**Semantics of `pick_out`:**
- Direction: Negative (`qty_delta_base < 0`)
- Effect: Decreases `inventory_balances.on_hand_qty_base` at the pick source location
- `source_module`: `'wh09'`
- `source_entity_type`: `'pick_execution'`
- `source_entity_id`: The `pick_executions.id` UUID
- No `transfer_group_id` (this is an outbound deduction, not a paired transfer)
- Idempotency: Keyed via `idempotency_key` matching the pick execution's key

---

## 5. Table Designs

### 5A. `pick_tasks`

One `pick_task` per `outbound_order` (`OQ-WH09-01`: discrete single-order picking). Materialized directly from `released_to_picking` orders (`OQ-WH09-02`: no wave subsystem).

```sql
CREATE TABLE IF NOT EXISTS pick_tasks (
  id UUID PRIMARY KEY,
  task_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  order_id UUID NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  staging_location_id UUID,                          -- Informational only (OQ-WH09-05)
  assigned_to UUID REFERENCES users(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Composite tenant FK to outbound_orders
  CONSTRAINT fk_pick_tasks_order_tenant FOREIGN KEY (order_id, warehouse_id, client_id)
    REFERENCES outbound_orders(id, warehouse_id, client_id) ON DELETE RESTRICT,

  -- Warehouse FK
  CONSTRAINT fk_pick_tasks_warehouse FOREIGN KEY (warehouse_id)
    REFERENCES warehouses(id) ON DELETE RESTRICT,

  -- Optional staging location FK
  CONSTRAINT fk_pick_tasks_staging_loc FOREIGN KEY (staging_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,

  -- Warehouse-scoped task number uniqueness
  CONSTRAINT uq_pick_tasks_wh_num UNIQUE (warehouse_id, task_number),

  -- Status CHECK
  CONSTRAINT chk_pick_tasks_status CHECK (
    status IN ('pending', 'assigned', 'in_progress', 'completed', 'exception_hold', 'short_closed', 'cancelled')
  ),

  -- Priority CHECK
  CONSTRAINT chk_pick_tasks_priority CHECK (
    priority IN ('normal', 'high', 'urgent')
  ),

  -- Assignment completeness
  CONSTRAINT chk_pick_tasks_assigned CHECK (
    status NOT IN ('assigned', 'in_progress') OR (assigned_to IS NOT NULL AND assigned_at IS NOT NULL)
  ),

  -- Cancellation completeness
  CONSTRAINT chk_pick_tasks_cancel CHECK (
    status <> 'cancelled'
    OR (cancel_reason IS NOT NULL AND LENGTH(TRIM(cancel_reason)) > 0
        AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
  ),

  -- Completion completeness
  CONSTRAINT chk_pick_tasks_completed CHECK (
    status <> 'completed' OR completed_at IS NOT NULL
  )
);
```

**Indexes on `pick_tasks`:**

```sql
-- Partial unique: only one active pick task per order
CREATE UNIQUE INDEX IF NOT EXISTS uq_pick_tasks_active_order
  ON pick_tasks(order_id)
  WHERE status NOT IN ('cancelled');

-- Supervisor queue: warehouse + status + priority + created_at
CREATE INDEX IF NOT EXISTS idx_pick_tasks_wh_queue
  ON pick_tasks(warehouse_id, status, priority, created_at);

-- Operator "my tasks" lookup
CREATE INDEX IF NOT EXISTS idx_pick_tasks_assignee
  ON pick_tasks(assigned_to, status)
  WHERE assigned_to IS NOT NULL;
```

**Design rationale:**
- `staging_location_id` is informational metadata only (`OQ-WH09-05`). No inventory balance transfer to staging occurs at pick confirmation — stock leaves `inventory_balances` via `pick_out`. Future `WH-10` Packing will consume the logical `picked` state.
- `uq_pick_tasks_active_order` prevents duplicate task materialization for the same order while allowing re-creation after cancellation.
- No `wave_id` column in Phase 1 (`OQ-WH09-02`). If waves are added in Phase 2, a nullable `wave_id UUID` can be added additively.

---

### 5B. `pick_task_lines`

One `pick_task_line` per `order_allocation` on the parent `pick_task`'s order. Links the picking work to the specific inventory reservation.

```sql
CREATE TABLE IF NOT EXISTS pick_task_lines (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL,
  order_allocation_id UUID NOT NULL REFERENCES order_allocations(id) ON DELETE RESTRICT,
  order_line_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,                         -- Source pick bin (from allocation)
  base_uom VARCHAR(16) NOT NULL,
  target_base_qty NUMERIC(14, 4) NOT NULL,
  picked_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- FK to parent pick_task
  CONSTRAINT fk_pick_lines_task FOREIGN KEY (task_id)
    REFERENCES pick_tasks(id) ON DELETE RESTRICT,

  -- Composite tenant FK to order_allocations (via order_line)
  CONSTRAINT fk_pick_lines_alloc_line_tenant FOREIGN KEY (order_line_id, warehouse_id, client_id)
    REFERENCES outbound_order_lines(id, warehouse_id, client_id) ON DELETE RESTRICT,

  -- Product FK
  CONSTRAINT fk_pick_lines_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,

  -- Source location FK
  CONSTRAINT fk_pick_lines_location FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,

  -- UOM CHECK
  CONSTRAINT chk_pick_lines_uom CHECK (base_uom IN ('unit', 'kg', 'litre')),

  -- Quantity bounds
  CONSTRAINT chk_pick_lines_qtys CHECK (
    target_base_qty > 0
    AND picked_base_qty >= 0
    AND picked_base_qty <= target_base_qty
  ),

  -- Status CHECK
  CONSTRAINT chk_pick_lines_status CHECK (
    status IN ('pending', 'in_progress', 'picked', 'short_closed', 'cancelled')
  ),

  -- Serial quantity rule
  CONSTRAINT chk_pick_lines_serial_qty CHECK (
    serial_number IS NULL OR target_base_qty = 1
  ),

  -- Picked status requires full pick
  CONSTRAINT chk_pick_lines_picked_status CHECK (
    status <> 'picked' OR picked_base_qty = target_base_qty
  )
);
```

**Indexes on `pick_task_lines`:**

```sql
-- Task → lines lookup
CREATE INDEX IF NOT EXISTS idx_pick_lines_task
  ON pick_task_lines(task_id, status);

-- One active pick line per allocation
CREATE UNIQUE INDEX IF NOT EXISTS uq_pick_lines_active_alloc
  ON pick_task_lines(order_allocation_id)
  WHERE status NOT IN ('cancelled');

-- Pick-path ordering: location-based lookup for pick sequence (OQ-WH09-03)
CREATE INDEX IF NOT EXISTS idx_pick_lines_location
  ON pick_task_lines(warehouse_id, location_id)
  WHERE status IN ('pending', 'in_progress');
```

**Design rationale:**
- `target_base_qty` is snapshot of `order_allocations.allocated_base_qty` at task materialization.
- `picked_base_qty` mirrors `order_allocations.picked_base_qty` and is atomically updated via the 5-way commit.
- `location_id` is the source pick bin from `order_allocations.location_id`. Pick-path ordering uses `locations.location_code ASC` via JOIN at query time (`OQ-WH09-03`).
- `uq_pick_lines_active_alloc` prevents duplicate pick lines for the same allocation.
- Tracking fields (`batch_number`, `serial_number`, `expiry_date`) are snapshot copies from the allocation for operator display/validation.

---

### 5C. `pick_executions`

Immutable pick confirmation records. Each represents a single atomic pick action against one `pick_task_line`.

```sql
CREATE TABLE IF NOT EXISTS pick_executions (
  id UUID PRIMARY KEY,
  execution_number VARCHAR(48) NOT NULL,
  task_line_id UUID NOT NULL REFERENCES pick_task_lines(id) ON DELETE RESTRICT,
  task_id UUID NOT NULL REFERENCES pick_tasks(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,                         -- Source pick bin
  order_allocation_id UUID NOT NULL REFERENCES order_allocations(id) ON DELETE RESTRICT,
  base_uom VARCHAR(16) NOT NULL,
  picked_qty_base NUMERIC(14, 4) NOT NULL,
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  idempotency_key VARCHAR(128) NOT NULL,
  request_fingerprint VARCHAR(64) NOT NULL,
  wh06_ledger_ref_id UUID NOT NULL REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT,
  res_event_ref_id UUID NOT NULL REFERENCES reservation_events(id) ON DELETE RESTRICT,
  picked_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  picked_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Composite tenant FK
  CONSTRAINT fk_pick_exec_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,

  -- Source location FK
  CONSTRAINT fk_pick_exec_location FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,

  -- Warehouse FK
  CONSTRAINT fk_pick_exec_warehouse FOREIGN KEY (warehouse_id)
    REFERENCES warehouses(id) ON DELETE RESTRICT,

  -- Warehouse-scoped execution number uniqueness
  CONSTRAINT uq_pick_exec_wh_num UNIQUE (warehouse_id, execution_number),

  -- UOM CHECK
  CONSTRAINT chk_pick_exec_uom CHECK (base_uom IN ('unit', 'kg', 'litre')),

  -- Quantity CHECK
  CONSTRAINT chk_pick_exec_qty CHECK (picked_qty_base > 0),

  -- Serial quantity rule
  CONSTRAINT chk_pick_exec_serial_qty CHECK (
    serial_number IS NULL OR picked_qty_base = 1
  ),

  -- Fingerprint completeness
  CONSTRAINT chk_pick_exec_fingerprint CHECK (
    request_fingerprint IS NOT NULL AND LENGTH(request_fingerprint) > 0
  ),

  -- Cross-ref integrity: ledger and reservation event refs must differ
  CONSTRAINT chk_pick_exec_refs_distinct CHECK (
    wh06_ledger_ref_id::text <> res_event_ref_id::text
  )
);
```

**Indexes on `pick_executions`:**

```sql
-- Idempotency: warehouse-scoped unique key
CREATE UNIQUE INDEX IF NOT EXISTS uq_pick_exec_idempotency
  ON pick_executions(warehouse_id, idempotency_key);

-- Task line → executions lookup
CREATE INDEX IF NOT EXISTS idx_pick_exec_task_line
  ON pick_executions(task_line_id, picked_at);

-- Task → all executions (for task completion summary)
CREATE INDEX IF NOT EXISTS idx_pick_exec_task
  ON pick_executions(task_id, picked_at);

-- Warehouse time-ordered history
CREATE INDEX IF NOT EXISTS idx_pick_exec_wh_time
  ON pick_executions(warehouse_id, picked_at DESC);
```

**Design rationale:**
- **Strictly immutable** — an immutability trigger prevents any UPDATE or DELETE.
- `idempotency_key` is **NOT NULL** and **unique within warehouse** — every pick execution must be idempotent. The key format is `wh09-pick-${allocId}-${pickExecId}` per `M08-C03-R02`.
- `wh06_ledger_ref_id` and `res_event_ref_id` provide traceable cross-references to the WH-06 ledger entry and WH-08 reservation event created in the same 5-way commit.
- No `uom_code` / `uom_multiplier_snapshot` — picks are always in `base_uom` to match the allocation and balance quantities.

---

### 5D. `pick_exceptions`

Exception records for short-picks, damaged stock, wrong SKU, or blocked bins. Non-self resolution enforced.

```sql
CREATE TABLE IF NOT EXISTS pick_exceptions (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES pick_tasks(id) ON DELETE RESTRICT,
  task_line_id UUID REFERENCES pick_task_lines(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  exception_type VARCHAR(32) NOT NULL,
  affected_qty_base NUMERIC(14, 4) NOT NULL,
  reason TEXT NOT NULL,
  resolution_status VARCHAR(32) NOT NULL DEFAULT 'open',
  resolution_action VARCHAR(32),
  reported_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  resolved_at TIMESTAMPTZ,
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Exception type CHECK
  CONSTRAINT chk_pick_exc_type CHECK (
    exception_type IN ('stock_short', 'damaged_stock', 'expired_stock', 'wrong_sku', 'bin_blocked', 'other')
  ),

  -- Quantity CHECK
  CONSTRAINT chk_pick_exc_qty CHECK (affected_qty_base > 0),

  -- Resolution status CHECK
  CONSTRAINT chk_pick_exc_status CHECK (
    resolution_status IN ('open', 'short_closed', 'reopened', 'cancelled')
  ),

  -- Resolution action CHECK (populated only on resolution)
  CONSTRAINT chk_pick_exc_action CHECK (
    resolution_action IS NULL
    OR resolution_action IN ('short_close', 'reopen', 'cancel')
  ),

  -- Non-self resolution
  CONSTRAINT chk_pick_exc_non_self CHECK (
    resolved_by IS NULL OR resolved_by <> reported_by
  ),

  -- Resolution completeness
  CONSTRAINT chk_pick_exc_resolved CHECK (
    resolution_status = 'open'
    OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL
        AND resolution_notes IS NOT NULL AND LENGTH(TRIM(resolution_notes)) > 0
        AND resolution_action IS NOT NULL)
  )
);
```

**Indexes on `pick_exceptions`:**

```sql
-- Warehouse exception queue
CREATE INDEX IF NOT EXISTS idx_pick_exc_wh_status
  ON pick_exceptions(warehouse_id, resolution_status, created_at);

-- Task → exceptions lookup
CREATE INDEX IF NOT EXISTS idx_pick_exc_task
  ON pick_exceptions(task_id, created_at);

-- Task line → exceptions lookup (nullable)
CREATE INDEX IF NOT EXISTS idx_pick_exc_task_line
  ON pick_exceptions(task_line_id, created_at)
  WHERE task_line_id IS NOT NULL;
```

**Design rationale:**
- Follows the `putaway_exceptions` (`0009`) and `internal_movement_exceptions` (`0011`) pattern.
- `task_line_id` is nullable because a task-level exception (e.g., bin completely blocked) may not map to a single line.
- `resolution_action` captures what the supervisor decided: `short_close` (releases remaining reserved qty), `reopen` (resumes picking), or `cancel` (void exception without action).
- Non-self CHECK (`resolved_by <> reported_by`) matches `WH-05`/`WH-07` pattern.

---

## 6. Immutability Triggers

### 6A. `pick_executions` — Strictly Immutable (Append-Only)

```sql
CREATE OR REPLACE FUNCTION prevent_pick_execution_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Pick execution records are strictly immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pick_executions_immutable ON pick_executions;
CREATE TRIGGER trg_pick_executions_immutable
BEFORE UPDATE OR DELETE ON pick_executions
FOR EACH ROW EXECUTE FUNCTION prevent_pick_execution_mutation();
```

### 6B. `pick_tasks` — Terminal State Immutability

```sql
CREATE OR REPLACE FUNCTION prevent_terminal_pick_task_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('completed', 'short_closed', 'cancelled') THEN
    RAISE EXCEPTION 'Terminal pick tasks (completed, short_closed, cancelled) are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pick_tasks_terminal_immutable ON pick_tasks;
CREATE TRIGGER trg_pick_tasks_terminal_immutable
BEFORE UPDATE OR DELETE ON pick_tasks
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_pick_task_mutation();
```

---

## 7. 5-Way Atomic Pick Commit Design (`M08-C03-R02`)

Each pick confirmation executes all five operations within a single `withTransaction(...)` block. No partial commit is acceptable.

### 7A. Transaction Steps (Per Partial or Full Pick)

Given: `pick_task_line` with `order_allocation_id = allocId`, operator picks `pick_qty_base` from `location_id`.

```text
withTransaction(async (tx) => {
  // 1. Lock inventory_balances FOR UPDATE (deterministic order: location_id, stock_state, id)
  //    Decrement reserved_qty_base and on_hand_qty_base by pick_qty_base
  //    Validate: reserved_qty_base >= 0, on_hand_qty_base >= reserved_qty_base

  // 2. Lock order_allocations FOR UPDATE (by id)
  //    Increment picked_base_qty by pick_qty_base
  //    Validate: picked_base_qty <= allocated_base_qty
  //    Set status = 'partially_picked' or 'picked' (if picked_base_qty == allocated_base_qty)

  // 3. Insert inventory_ledger_entries (WH-06 ledger)
  //    movement_type = 'pick_out'
  //    qty_delta_base = -pick_qty_base
  //    balance_after_base = new on_hand_qty_base
  //    source_module = 'wh09'
  //    source_entity_type = 'pick_execution'
  //    source_entity_id = pickExecutionId
  //    idempotency_key = wh09-pick-${allocId}-${pickExecId}-ledger

  // 4. Insert reservation_events (WH-08 reservation release)
  //    event_type = 'release'
  //    qty_delta_base = -pick_qty_base
  //    reserved_after_base = new reserved_qty_base
  //    idempotency_key = wh09-pick-${allocId}-${pickExecId}

  // 5. Insert pick_executions (WH-09 immutable record)
  //    idempotency_key = wh09-pick-${allocId}-${pickExecId}
  //    request_fingerprint = SHA-256 of canonical payload
  //    wh06_ledger_ref_id = ledger entry id from step 3
  //    res_event_ref_id = reservation event id from step 4

  // 6. Update pick_task_lines
  //    picked_base_qty += pick_qty_base
  //    status = 'in_progress' or 'picked'

  // 7. Insert audit_logs

  // 8. If all pick_task_lines are terminal (picked or short_closed):
  //    Set pick_tasks.status = 'completed', completed_at = NOW()
});
```

### 7B. Idempotency Key Format

| Operation | Key Pattern | Scope |
|---|---|---|
| Pick confirmation | `wh09-pick-${allocId}-${pickExecId}` | `uq_pick_exec_idempotency` on `pick_executions` |
| Reservation release | `wh09-pick-${allocId}-${pickExecId}` | `uq_res_events_wh_idempotency` on `reservation_events` |
| Ledger entry | `wh09-pick-${allocId}-${pickExecId}-ledger` | `uq_inv_ledger_idempotency` on `inventory_ledger_entries` |
| Short-close release | `wh09-short-${allocId}` | `uq_res_events_wh_idempotency` on `reservation_events` |

**Replay behavior:** On idempotency conflict (`23505`), verify `request_fingerprint` matches; if match → return existing record (replay); if mismatch → return `409 CONFLICT`.

### 7C. Locking Order (Deterministic `FOR UPDATE`)

To prevent deadlocks across concurrent pick confirmations:

1. `inventory_balances` — Lock in `(location_id, stock_state, id)` order
2. `order_allocations` — Lock by `id` order
3. `pick_task_lines` — Lock by `id` order
4. `pick_tasks` — Lock by `id` (only if task status may change)

All `FOR UPDATE` locks are acquired at the start of the transaction before any writes.

---

## 8. Short-Pick / Short-Close Design

### 8A. Short-Close Transaction (`OQ-WH09-04`: Manual/Advisory)

When a supervisor resolves an exception with `resolution_action = 'short_close'`:

```text
withTransaction(async (tx) => {
  // 1. Lock order_allocations FOR UPDATE
  //    Compute remaining = allocated_base_qty - picked_base_qty
  //    Set status = 'short_closed' (terminal, immutable after)

  // 2. Lock inventory_balances FOR UPDATE
  //    Decrement reserved_qty_base by remaining
  //    Validate: reserved_qty_base >= 0
  //    NOTE: on_hand_qty_base is NOT decremented (unpicked stock stays on hand)

  // 3. Insert reservation_events
  //    event_type = 'release'
  //    qty_delta_base = -remaining
  //    idempotency_key = wh09-short-${allocId}

  // 4. Update pick_task_lines
  //    status = 'short_closed'

  // 5. Update pick_exceptions
  //    resolution_status = 'short_closed'
  //    resolution_action = 'short_close'
  //    resolved_by, resolved_at, resolution_notes

  // 6. If all pick_task_lines are terminal:
  //    Set pick_tasks.status = 'short_closed' or 'completed'

  // 7. Insert audit_logs
});
```

### 8B. Cycle-Count Escalation (`OQ-WH09-04`)

After short-close, the system does **not** auto-create a `WH-06` `cycle_count_sessions` row. Instead:

1. The UI displays an **advisory notice** to the supervisor: *"Short pick at location {location_code} for SKU {product_code}. Consider initiating a WH-06 cycle count."*
2. The supervisor may optionally navigate to the WH-06 Inventory workspace and manually create a blind cycle count targeting `(location_id, product_id)`.
3. No cross-module write coupling from `WH-09` to `WH-06`.

---

## 9. Inventory Semantics Summary

| Event | `on_hand_qty_base` | `reserved_qty_base` | `order_allocations.status` | WH-06 Ledger |
|---|---|---|---|---|
| Pick confirmation (partial) | `-pick_qty` | `-pick_qty` | `partially_picked` | `pick_out` (`-pick_qty`) |
| Pick confirmation (full) | `-pick_qty` | `-pick_qty` | `picked` (terminal) | `pick_out` (`-pick_qty`) |
| Short-close | No change | `-remaining` | `short_closed` (terminal) | None (no physical movement) |
| Task cancel (0 picks) | No change | No change | Stays `released_to_picking` | None |

**Key principle:** Stock leaves `inventory_balances` at **pick confirmation**, not at dispatch (`WH-11`). Between picking and shipping, stock is tracked via `order_allocations.picked_base_qty` and future `WH-10` pack containers. `staging_location_id` on `pick_tasks` is informational metadata only — no inventory balance transfer to staging occurs.

**WH-06 Invariant Verification (`chk_inv_bal_non_neg`):** Because `pick_out` decrements **both** `on_hand_qty_base` and `reserved_qty_base` by the exact same `pick_qty_base` (`0 < pick_qty_base <= allocated_base_qty - picked_base_qty`), and `reserved_qty_base <= on_hand_qty_base` holds prior to the pick, `reserved_qty_base >= 0` and `reserved_qty_base <= on_hand_qty_base` remain strictly satisfied after the pick. No conflict exists with WH-06 invariants; WH-06 remains the sole ledger authority (`Wh06Repository.insertLedgerEntry` + `updateBalanceAfterMovement` or equivalent WH-06 balance update inside `withTransaction`).

---

## 10. Staging / WH-10 Boundary

- `pick_tasks.staging_location_id UUID` — Optional informational field. If a warehouse designates a staging bay (`locations.is_dispatch_eligible = true`), the operator may record where picked goods are physically staged.
- **No balance transfer.** Per `OQ-WH09-05`, inventory is deducted from the source pick bin at pick confirmation. The staging location does not appear in `inventory_balances`.
- **WH-10 handoff:** Future `WH-10` Packing will consume orders/allocations where `status = 'picked'` (or `order.status` derived from all allocations being `picked` or `short_closed`). This boundary is not implemented in WH-09.

---

## 11. FK / Index / Constraint Register

### 11A. Foreign Key Register

| Constraint Name | Table | References | Columns |
|---|---|---|---|
| `fk_pick_tasks_order_tenant` | `pick_tasks` | `outbound_orders(id, warehouse_id, client_id)` | `(order_id, warehouse_id, client_id)` |
| `fk_pick_tasks_warehouse` | `pick_tasks` | `warehouses(id)` | `(warehouse_id)` |
| `fk_pick_tasks_staging_loc` | `pick_tasks` | `locations(id, warehouse_id)` | `(staging_location_id, warehouse_id)` |
| `fk_pick_lines_task` | `pick_task_lines` | `pick_tasks(id)` | `(task_id)` |
| `fk_pick_lines_alloc_line_tenant` | `pick_task_lines` | `outbound_order_lines(id, warehouse_id, client_id)` | `(order_line_id, warehouse_id, client_id)` |
| `fk_pick_lines_product` | `pick_task_lines` | `products(id, client_id)` | `(product_id, client_id)` |
| `fk_pick_lines_location` | `pick_task_lines` | `locations(id, warehouse_id)` | `(location_id, warehouse_id)` |
| `order_allocation_id` (inline) | `pick_task_lines` | `order_allocations(id)` | `(order_allocation_id)` |
| `fk_pick_exec_product` | `pick_executions` | `products(id, client_id)` | `(product_id, client_id)` |
| `fk_pick_exec_location` | `pick_executions` | `locations(id, warehouse_id)` | `(location_id, warehouse_id)` |
| `fk_pick_exec_warehouse` | `pick_executions` | `warehouses(id)` | `(warehouse_id)` |
| `task_line_id` (inline) | `pick_executions` | `pick_task_lines(id)` | `(task_line_id)` |
| `task_id` (inline) | `pick_executions` | `pick_tasks(id)` | `(task_id)` |
| `order_allocation_id` (inline) | `pick_executions` | `order_allocations(id)` | `(order_allocation_id)` |
| `wh06_ledger_ref_id` (inline) | `pick_executions` | `inventory_ledger_entries(id)` | `(wh06_ledger_ref_id)` |
| `res_event_ref_id` (inline) | `pick_executions` | `reservation_events(id)` | `(res_event_ref_id)` |
| (exception FKs) | `pick_exceptions` | `pick_tasks(id)`, `pick_task_lines(id)`, `warehouses(id)`, `users(id)` | Various |

### 11B. Index Register (13 Indexes)

| # | Index Name | Table | Columns | Type / Filter |
|---|---|---|---|---|
| 1 | `uq_pick_tasks_active_order` | `pick_tasks` | `(order_id)` | Unique, `WHERE status NOT IN ('cancelled')` |
| 2 | `idx_pick_tasks_wh_queue` | `pick_tasks` | `(warehouse_id, status, priority, created_at)` | B-tree |
| 3 | `idx_pick_tasks_assignee` | `pick_tasks` | `(assigned_to, status)` | Partial, `WHERE assigned_to IS NOT NULL` |
| 4 | `idx_pick_lines_task` | `pick_task_lines` | `(task_id, status)` | B-tree |
| 5 | `uq_pick_lines_active_alloc` | `pick_task_lines` | `(order_allocation_id)` | Unique, `WHERE status NOT IN ('cancelled')` |
| 6 | `idx_pick_lines_location` | `pick_task_lines` | `(warehouse_id, location_id)` | Partial, `WHERE status IN ('pending', 'in_progress')` |
| 7 | `uq_pick_exec_idempotency` | `pick_executions` | `(warehouse_id, idempotency_key)` | Unique |
| 8 | `idx_pick_exec_task_line` | `pick_executions` | `(task_line_id, picked_at)` | B-tree |
| 9 | `idx_pick_exec_task` | `pick_executions` | `(task_id, picked_at)` | B-tree |
| 10 | `idx_pick_exec_wh_time` | `pick_executions` | `(warehouse_id, picked_at DESC)` | B-tree |
| 11 | `idx_pick_exc_wh_status` | `pick_exceptions` | `(warehouse_id, resolution_status, created_at)` | B-tree |
| 12 | `idx_pick_exc_task` | `pick_exceptions` | `(task_id, created_at)` | B-tree |
| 13 | `idx_pick_exc_task_line` | `pick_exceptions` | `(task_line_id, created_at)` | Partial, `WHERE task_line_id IS NOT NULL` |

---

## 12. Contracts / API Surface Design

### 12A. Proposed Zod Schemas (`@ops/contracts`)

**New contract file:** `packages/contracts/src/wh09/picking.contract.ts`

| Schema | Purpose |
|---|---|
| `PickTaskSchema` | Pick task read shape (task + nested lines summary) |
| `PickTaskLineSchema` | Pick task line read shape |
| `PickExecutionSchema` | Pick execution read shape |
| `PickExceptionSchema` | Pick exception read shape |
| `MaterializePickTaskBody` | Body: `{ orderId: UUID }` |
| `AssignPickTaskBody` | Body: `{ assignToUserId: UUID }` |
| `ConfirmPickBody` | Body: `{ taskLineId, pickedQtyBase, locationId, productId, batchNumber?, serialNumber?, idempotencyKey, requestFingerprint }` |
| `ReportExceptionBody` | Body: `{ taskLineId?, exceptionType, affectedQtyBase, reason }` |
| `ResolveExceptionBody` | Body: `{ resolutionAction, resolutionNotes }` |
| `CancelPickTaskBody` | Body: `{ cancelReason }` |

### 12B. Role Sets (`roles.ts` Additions)

```typescript
export const WH09_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'picking_operator',
  'viewer',
];

export const WH09_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
];

export const WH09_EXECUTE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'picking_operator',
];

export const WH09_NAV_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'picking_operator',
  'viewer',
];
```

**Key distinction from WH-08:** `picking_operator` is included in `WH09_READ_ROLES`, `WH09_EXECUTE_ROLES`, and `WH09_NAV_ROLES` (this is their primary outbound execution workspace). `receiving_operator` and `finance_manager` are excluded from all WH-09 role sets.

### 12C. Proposed REST Endpoints (`/api/v1/picking/*`)

| # | Method | Path | Role Set | Purpose |
|---|---|---|---|---|
| 1 | `GET` | `/api/v1/picking/tasks` | `WH09_READ_ROLES` | List pick tasks (warehouse-scoped, filterable by status/priority/assignee) |
| 2 | `GET` | `/api/v1/picking/tasks/:taskId` | `WH09_READ_ROLES` | Get pick task detail with lines |
| 3 | `POST` | `/api/v1/picking/tasks/materialize` | `WH09_MANAGE_ROLES` | Materialize pick task from `released_to_picking` order |
| 4 | `POST` | `/api/v1/picking/tasks/:taskId/assign` | `WH09_MANAGE_ROLES` | Assign task to operator |
| 5 | `POST` | `/api/v1/picking/tasks/:taskId/claim` | `WH09_EXECUTE_ROLES` | Operator self-claim (pending → assigned to self) |
| 6 | `POST` | `/api/v1/picking/tasks/:taskId/start` | `WH09_EXECUTE_ROLES` | Start assigned task (assigned → in_progress) |
| 7 | `POST` | `/api/v1/picking/tasks/:taskId/confirm-pick` | `WH09_EXECUTE_ROLES` | Confirm pick (5-way atomic commit) |
| 8 | `POST` | `/api/v1/picking/tasks/:taskId/report-exception` | `WH09_EXECUTE_ROLES` | Report pick exception |
| 9 | `POST` | `/api/v1/picking/exceptions/:exceptionId/resolve` | `WH09_MANAGE_ROLES` | Resolve exception (non-self; short_close / reopen / cancel) |
| 10 | `POST` | `/api/v1/picking/tasks/:taskId/cancel` | `WH09_MANAGE_ROLES` | Cancel task (0 picks only) |
| 11 | `GET` | `/api/v1/picking/executions` | `WH09_READ_ROLES` | List pick executions (warehouse-scoped, time-ordered) |
| 12 | `GET` | `/api/v1/picking/exceptions` | `WH09_READ_ROLES` | List pick exceptions (warehouse-scoped, filterable) |
| 13 | `GET` | `/api/v1/picking/operators` | `WH09_MANAGE_ROLES` | List active operators for assignment (warehouse-scoped) |

### 12D. Error & Conflict Responses

| HTTP Status | Error Code | Trigger Condition |
|---|---|---|
| `400` | `VALIDATION_ERROR` | Invalid UUID/quantity/payload, wrong `location_id` / `product_id` / `batch_number` / `serial_number`, or `pickedQtyBase > remaining` |
| `403` | `PERMISSION_DENIED` | Role not in `WH09_READ/MANAGE/EXECUTE_ROLES`, or actor lacks `warehouse_id` scope |
| `404` | `NOT_FOUND` | `pick_task`, `pick_task_line`, `pick_exception`, or `outbound_order` not found (or outside warehouse scope) |
| `409` | `CONFLICT` | Optimistic `version` mismatch, `idempotency_key` + mismatched `request_fingerprint`, non-self exception violation (`resolved_by === reported_by`), task not in required state, cancel attempted with `picked_base_qty > 0`, or order not in `released_to_picking` |

---

## 13. Test Design

### 13A. Test Categories

| Category | File | Framework | Scope |
|---|---|---|---|
| Contract Zod validation | `packages/contracts/test/picking.contract.test.ts` | Vitest | Schema parse/reject |
| Live PostgreSQL integration | `backend/test/wh09.postgres.test.ts` | Vitest + live PG | Full lifecycle, 5-way commit, concurrency |
| Cross-role RBAC | `backend/test/wh09.rbac.postgres.test.ts` | Vitest + live PG | Role-based access control |
| Frontend (mocked) | `frontend/test/PickingPage.test.tsx` | Vitest + RTL | Component render, loading/error/retry |

### 13B. Required Test Scenarios

1. **Happy path:** Materialize task → assign → start → partial pick → full pick → task `completed`
2. **Idempotent replay:** Same `idempotency_key` returns existing result, `picked_base_qty` unchanged
3. **Fingerprint mismatch:** Same `idempotency_key` + different payload → `409 CONFLICT`
4. **Short-pick exception → short_close:** Report exception → non-self resolve with `short_close` → `reserved_qty_base` released, `on_hand_qty_base` unchanged
5. **Exception reopen:** Report exception → non-self resolve with `reopen` → line resumes picking
6. **Cancel task (0 picks):** Cancel pending/assigned task → task `cancelled`, allocations stay `released_to_picking`
7. **Cancel blocked (has picks):** Attempt cancel on task with `picked_base_qty > 0` → `409` rejection
8. **Concurrent claim:** Two operators claim same task concurrently → one succeeds, one gets `409`
9. **Concurrent pick:** Two picks on same allocation → `FOR UPDATE` serializes, second fails if qty exceeded
10. **Wrong location/SKU/serial:** Confirm pick with mismatched `location_id` or `product_id` → `400`
11. **Pick ordering:** Lines returned sorted by `locations.location_code ASC` (`OQ-WH09-03`)
12. **RBAC: picking_operator** can claim, start, confirm-pick, report-exception; cannot materialize, assign, resolve-exception, cancel
13. **RBAC: receiving_operator** gets `403` on all WH-09 endpoints
14. **RBAC: finance_manager** gets `403` on all WH-09 endpoints
15. **Warehouse scope:** Tasks/exceptions from warehouse A not visible to users scoped to warehouse B
16. **Terminal immutability:** Completed/cancelled pick tasks reject UPDATE
17. **Execution immutability:** `pick_executions` reject UPDATE and DELETE

---

## 14. Object Creation Order in `0013`

The migration must create objects in dependency order:

1. `ALTER TABLE inventory_ledger_entries` — DROP + ADD `chk_inv_ledger_type` (adds `'pick_out'`)
2. `CREATE TABLE pick_tasks` (depends on: `outbound_orders`, `warehouses`, `locations`, `users`)
3. Indexes on `pick_tasks` (`uq_pick_tasks_active_order`, `idx_pick_tasks_wh_queue`, `idx_pick_tasks_assignee`)
4. `CREATE TABLE pick_task_lines` (depends on: `pick_tasks`, `order_allocations`, `outbound_order_lines`, `products`, `locations`)
5. Indexes on `pick_task_lines` (`idx_pick_lines_task`, `uq_pick_lines_active_alloc`, `idx_pick_lines_location`)
6. `CREATE TABLE pick_executions` (depends on: `pick_task_lines`, `pick_tasks`, `order_allocations`, `products`, `locations`, `warehouses`, `inventory_ledger_entries`, `reservation_events`, `users`)
7. Indexes on `pick_executions` (`uq_pick_exec_idempotency`, `idx_pick_exec_task_line`, `idx_pick_exec_task`, `idx_pick_exec_wh_time`)
8. `CREATE TABLE pick_exceptions` (depends on: `pick_tasks`, `pick_task_lines`, `warehouses`, `users`)
9. Indexes on `pick_exceptions` (`idx_pick_exc_wh_status`, `idx_pick_exc_task`, `idx_pick_exc_task_line`)
10. Immutability trigger functions + triggers (`trg_pick_executions_immutable`, `trg_pick_tasks_terminal_immutable`)

### 14B. Rollback & Compatibility Considerations

- **Compatibility:** All `0013` additions are strictly additive. Existing `WH-06`, `WH-07`, and `WH-08` rows, constraints, and triggers remain valid without data backfill.
- **Pre-production Rollback (if zero `pick_out` rows exist):** Drop triggers (`trg_pick_tasks_terminal_immutable`, `trg_pick_executions_immutable`), drop trigger functions, drop tables in reverse dependency order (`pick_exceptions`, `pick_executions`, `pick_task_lines`, `pick_tasks`), and restore `chk_inv_ledger_type` to its `0011` definition.
- **Post-execution Rollback:** Once `pick_out` ledger entries or `pick_executions` exist, forward-only compensating reversals/adjustments are required because `inventory_ledger_entries` and `pick_executions` are append-only/immutable.

---

## 15. Cross-Module Impact Assessment

| Module | Impact | Action Required |
|---|---|---|
| `WH-06` | Additive `chk_inv_ledger_type` extension (`pick_out`) | In `0013` migration (Section 4) |
| `WH-08` | `order_allocations` consumed/transitioned by WH-09 service | No schema change; WH-09 service writes to existing WH-08 tables within transactions |
| `WH-08` | `reservation_events` receives WH-09 pick releases | No schema change; new idempotency keys |
| `WH-01` | `locations` referenced for pick-path ordering | No schema change; `location_code` used at query time |
| `WH-03` | `products`, `product_barcodes` referenced for validation | No schema change; lookup at query time |
| `roles.ts` | New `WH09_READ/MANAGE/EXECUTE/NAV_ROLES` | Additive — no existing role sets modified |
| `RBAC_MATRIX.md` | New WH-09 section | Documentation update — no code change |

**Existing module behavior is not modified.** All WH-09 changes are additive.

---

## 16. Unresolved Items & Deferred Risks

| # | Item | Status | Owner |
|---|---|---|---|
| 1 | Browser E2E remains unverified | Deferred risk (documented since WH-05) | Infrastructure |
| 2 | Cross-module RBAC ambiguities (`WH03/05/06/07_READ_ROLES`) | Open in `RBAC_MATRIX.md` | PO decision |
| 3 | WH-08 order-creation drawer UUID inputs | Documented usability limitation | Future UX |
| 4 | `WH-10` Packing handoff boundary | Not designed — awaits WH-10 Phase A | Future module |
| 5 | Wave planning (`pick_waves`) | Deferred to Phase 2 (`OQ-WH09-02`) | Future phase |
| 6 | Batch/cluster picking strategies | Deferred to Phase 2 (`OQ-WH09-01`) | Future phase |

---

**M09-C01 Status:** Schema & Migration Design **COMPLETE** — ready for PO review.  
**Next Checkpoint:** `M09-D01` — Migration `0013_wh09_picking_execution.sql`, Zod Contracts & Core Backend API *(awaiting explicit authorization)*.
