-- WH-07: Replenishment & Internal Movement
-- Target: PostgreSQL 16+

-- 1. Additive WH-06 ledger movement_type extension (preserving 0010 immutability)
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
      'replenishment_in'
    )
  );

-- 2. SKU-Location Min/Max Slotting Configuration
CREATE TABLE IF NOT EXISTS replenishment_slotting_rules (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  pick_location_id UUID NOT NULL,
  min_qty_base NUMERIC(14, 4) NOT NULL,
  max_qty_base NUMERIC(14, 4) NOT NULL,
  preferred_replenish_uom VARCHAR(24),
  is_active BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_repl_slotting_wh_client_sku_loc UNIQUE (warehouse_id, client_id, product_id, pick_location_id),
  CONSTRAINT fk_repl_slotting_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_repl_slotting_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_repl_slotting_location FOREIGN KEY (pick_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_repl_slotting_uom FOREIGN KEY (product_id, preferred_replenish_uom)
    REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT,
  CONSTRAINT chk_repl_slotting_thresholds CHECK (
    min_qty_base >= 0 AND max_qty_base > min_qty_base
  )
);

CREATE INDEX IF NOT EXISTS idx_repl_slotting_wh_active
  ON replenishment_slotting_rules(warehouse_id, client_id, is_active);

-- 3. Internal Movement & Replenishment Tasks
CREATE TABLE IF NOT EXISTS internal_movement_tasks (
  id UUID PRIMARY KEY,
  task_number VARCHAR(48) NOT NULL,
  task_type VARCHAR(24) NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  slotting_rule_id UUID REFERENCES replenishment_slotting_rules(id) ON DELETE RESTRICT,
  source_location_id UUID,
  suggested_source_location_id UUID,
  source_override_reason TEXT,
  destination_location_id UUID NOT NULL,
  stock_state VARCHAR(16) NOT NULL,
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  target_qty_base NUMERIC(14, 4) NOT NULL,
  moved_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0,
  shortage_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  assigned_to UUID REFERENCES users(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancel_reason TEXT,
  idempotency_key VARCHAR(128),
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_int_move_tasks_wh_num UNIQUE (warehouse_id, task_number),
  CONSTRAINT fk_int_move_tasks_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_int_move_tasks_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_int_move_tasks_source_loc FOREIGN KEY (source_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_int_move_tasks_suggested_loc FOREIGN KEY (suggested_source_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_int_move_tasks_dest_loc FOREIGN KEY (destination_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_int_move_tasks_type CHECK (
    task_type IN ('internal_movement', 'replenishment')
  ),
  CONSTRAINT chk_int_move_tasks_state CHECK (
    stock_state IN ('available', 'quarantined', 'blocked', 'damaged')
  ),
  CONSTRAINT chk_int_move_tasks_repl_avail CHECK (
    task_type <> 'replenishment' OR stock_state = 'available'
  ),
  CONSTRAINT chk_int_move_tasks_status CHECK (
    status IN ('pending', 'assigned', 'in_progress', 'exception_hold', 'completed', 'cancelled')
  ),
  CONSTRAINT chk_int_move_tasks_priority CHECK (
    priority IN ('normal', 'high', 'urgent')
  ),
  CONSTRAINT chk_int_move_tasks_qtys CHECK (
    target_qty_base > 0
    AND moved_qty_base >= 0
    AND shortage_qty_base >= 0
    AND moved_qty_base + shortage_qty_base <= target_qty_base
  ),
  CONSTRAINT chk_int_move_tasks_distinct_locs CHECK (
    source_location_id IS NULL OR source_location_id <> destination_location_id
  ),
  CONSTRAINT chk_int_move_tasks_serial_qty CHECK (
    serial_number IS NULL OR target_qty_base = 1
  ),
  CONSTRAINT chk_int_move_tasks_override_reason CHECK (
    suggested_source_location_id IS NULL
    OR source_location_id IS NULL
    OR source_location_id = suggested_source_location_id
    OR (source_override_reason IS NOT NULL AND LENGTH(TRIM(source_override_reason)) > 0)
  ),
  CONSTRAINT chk_int_move_tasks_assigned CHECK (
    status NOT IN ('assigned', 'in_progress') OR (assigned_to IS NOT NULL AND assigned_at IS NOT NULL)
  ),
  CONSTRAINT chk_int_move_tasks_cancel CHECK (
    status <> 'cancelled'
    OR (cancel_reason IS NOT NULL AND LENGTH(TRIM(cancel_reason)) > 0 AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL)
  ),
  CONSTRAINT chk_int_move_tasks_completed CHECK (
    status <> 'completed'
    OR (completed_at IS NOT NULL AND moved_qty_base + shortage_qty_base = target_qty_base)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_int_move_tasks_idempotency
  ON internal_movement_tasks(warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_int_move_tasks_wh_queue
  ON internal_movement_tasks(warehouse_id, status, priority, created_at);

CREATE INDEX IF NOT EXISTS idx_int_move_tasks_assignee
  ON internal_movement_tasks(assigned_to, status)
  WHERE assigned_to IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_int_move_tasks_open_repl
  ON internal_movement_tasks(warehouse_id, client_id, product_id, destination_location_id)
  WHERE task_type = 'replenishment' AND status IN ('pending', 'assigned', 'in_progress', 'exception_hold');

-- 4. Immutable Movement Executions (Ad-Hoc + Task-Backed)
CREATE TABLE IF NOT EXISTS internal_movement_executions (
  id UUID PRIMARY KEY,
  execution_number VARCHAR(48) NOT NULL,
  execution_mode VARCHAR(24) NOT NULL,
  task_id UUID REFERENCES internal_movement_tasks(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  from_location_id UUID NOT NULL,
  to_location_id UUID NOT NULL,
  stock_state VARCHAR(16) NOT NULL,
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  moved_uom_code VARCHAR(24) NOT NULL,
  uom_multiplier_snapshot NUMERIC(14, 4) NOT NULL,
  moved_qty NUMERIC(14, 4) NOT NULL,
  moved_base_qty NUMERIC(14, 4) NOT NULL,
  capacity_override_advisory BOOLEAN NOT NULL DEFAULT false,
  reason_code VARCHAR(48),
  reason_notes TEXT,
  transfer_group_id UUID NOT NULL,
  out_ledger_entry_id UUID NOT NULL REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT,
  in_ledger_entry_id UUID NOT NULL REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT,
  idempotency_key VARCHAR(128),
  request_fingerprint VARCHAR(64),
  executed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_int_move_exec_wh_num UNIQUE (warehouse_id, execution_number),
  CONSTRAINT uq_int_move_exec_transfer_group UNIQUE (transfer_group_id),
  CONSTRAINT fk_int_move_exec_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_int_move_exec_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_int_move_exec_uom FOREIGN KEY (product_id, moved_uom_code)
    REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT,
  CONSTRAINT fk_int_move_exec_from_loc FOREIGN KEY (from_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_int_move_exec_to_loc FOREIGN KEY (to_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_int_move_exec_mode CHECK (
    (execution_mode = 'ad_hoc' AND task_id IS NULL AND reason_code IS NOT NULL)
    OR (execution_mode IN ('task_movement', 'replenishment') AND task_id IS NOT NULL)
  ),
  CONSTRAINT chk_int_move_exec_state CHECK (
    stock_state IN ('available', 'quarantined', 'blocked', 'damaged')
  ),
  CONSTRAINT chk_int_move_exec_distinct_locs CHECK (
    from_location_id <> to_location_id
  ),
  CONSTRAINT chk_int_move_exec_qtys CHECK (
    uom_multiplier_snapshot > 0 AND moved_qty > 0 AND moved_base_qty > 0
  ),
  CONSTRAINT chk_int_move_exec_serial_qty CHECK (
    serial_number IS NULL OR moved_base_qty = 1
  ),
  CONSTRAINT chk_int_move_exec_ledger_pair CHECK (
    out_ledger_entry_id <> in_ledger_entry_id
  ),
  CONSTRAINT chk_int_move_exec_fingerprint CHECK (
    idempotency_key IS NULL OR request_fingerprint IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_int_move_exec_idempotency
  ON internal_movement_executions(warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_int_move_exec_task
  ON internal_movement_executions(task_id, executed_at)
  WHERE task_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_int_move_exec_wh_time
  ON internal_movement_executions(warehouse_id, executed_at DESC);

-- 5. Task Exceptions & Non-Self Resolution
CREATE TABLE IF NOT EXISTS internal_movement_exceptions (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES internal_movement_tasks(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  exception_type VARCHAR(32) NOT NULL,
  affected_qty_base NUMERIC(14, 4) NOT NULL,
  reason TEXT NOT NULL,
  resolution_status VARCHAR(32) NOT NULL DEFAULT 'pending',
  reported_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  resolved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  resolved_at TIMESTAMPTZ,
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_int_move_exc_type CHECK (
    exception_type IN ('source_short', 'destination_blocked', 'tracking_mismatch', 'capacity_exceeded', 'short_reserve')
  ),
  CONSTRAINT chk_int_move_exc_qty CHECK (
    affected_qty_base > 0
  ),
  CONSTRAINT chk_int_move_exc_status CHECK (
    resolution_status IN ('pending', 'reopened', 'resourced', 'cancelled_remainder')
  ),
  CONSTRAINT chk_int_move_exc_non_self CHECK (
    resolved_by IS NULL OR resolved_by <> reported_by
  ),
  CONSTRAINT chk_int_move_exc_resolved CHECK (
    resolution_status = 'pending'
    OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND resolution_notes IS NOT NULL AND LENGTH(TRIM(resolution_notes)) > 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_int_move_exc_wh_status
  ON internal_movement_exceptions(warehouse_id, resolution_status, created_at);

CREATE INDEX IF NOT EXISTS idx_int_move_exc_task
  ON internal_movement_exceptions(task_id, created_at);

-- 6. Immutability Triggers
CREATE OR REPLACE FUNCTION prevent_terminal_movement_task_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Terminal internal movement tasks (completed or cancelled) are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_internal_movement_tasks_terminal_immutable ON internal_movement_tasks;
CREATE TRIGGER trg_internal_movement_tasks_terminal_immutable
BEFORE UPDATE OR DELETE ON internal_movement_tasks
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_movement_task_mutation();

CREATE OR REPLACE FUNCTION prevent_movement_execution_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Internal movement execution records are strictly immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_internal_movement_executions_immutable ON internal_movement_executions;
CREATE TRIGGER trg_internal_movement_executions_immutable
BEFORE UPDATE OR DELETE ON internal_movement_executions
FOR EACH ROW EXECUTE FUNCTION prevent_movement_execution_mutation();
