-- WH-09: Picking & Wave Execution
-- Target: PostgreSQL 16+

-- 1. Additive WH-06 ledger movement_type extension (preserving 0011 values and 0010 immutability)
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

-- 2. Pick Tasks (Discrete Single-Order Picking, 1 active task per outbound_order)
CREATE TABLE IF NOT EXISTS pick_tasks (
  id UUID PRIMARY KEY,
  task_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  order_id UUID NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  staging_location_id UUID,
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
  CONSTRAINT fk_pick_tasks_order_tenant FOREIGN KEY (order_id, warehouse_id, client_id)
    REFERENCES outbound_orders(id, warehouse_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_pick_tasks_warehouse FOREIGN KEY (warehouse_id)
    REFERENCES warehouses(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pick_tasks_staging_loc FOREIGN KEY (staging_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT uq_pick_tasks_wh_num UNIQUE (warehouse_id, task_number),
  CONSTRAINT chk_pick_tasks_status CHECK (
    status IN ('pending', 'assigned', 'in_progress', 'completed', 'exception_hold', 'short_closed', 'cancelled')
  ),
  CONSTRAINT chk_pick_tasks_priority CHECK (
    priority IN ('normal', 'high', 'urgent')
  ),
  CONSTRAINT chk_pick_tasks_assigned CHECK (
    status NOT IN ('assigned', 'in_progress') OR (assigned_to IS NOT NULL AND assigned_at IS NOT NULL)
  ),
  CONSTRAINT chk_pick_tasks_cancel CHECK (
    status <> 'cancelled'
    OR (cancel_reason IS NOT NULL AND LENGTH(TRIM(cancel_reason)) > 0
        AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
  ),
  CONSTRAINT chk_pick_tasks_completed CHECK (
    status <> 'completed' OR completed_at IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pick_tasks_active_order
  ON pick_tasks(order_id)
  WHERE status NOT IN ('cancelled');

CREATE INDEX IF NOT EXISTS idx_pick_tasks_wh_queue
  ON pick_tasks(warehouse_id, status, priority, created_at);

CREATE INDEX IF NOT EXISTS idx_pick_tasks_assignee
  ON pick_tasks(assigned_to, status)
  WHERE assigned_to IS NOT NULL;

-- 3. Pick Task Lines (1 active line per order_allocation)
CREATE TABLE IF NOT EXISTS pick_task_lines (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL,
  order_allocation_id UUID NOT NULL REFERENCES order_allocations(id) ON DELETE RESTRICT,
  order_line_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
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
  CONSTRAINT fk_pick_lines_task FOREIGN KEY (task_id)
    REFERENCES pick_tasks(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pick_lines_alloc_line_tenant FOREIGN KEY (order_line_id, warehouse_id, client_id)
    REFERENCES outbound_order_lines(id, warehouse_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_pick_lines_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_pick_lines_location FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_pick_lines_uom CHECK (base_uom IN ('unit', 'kg', 'litre')),
  CONSTRAINT chk_pick_lines_qtys CHECK (
    target_base_qty > 0
    AND picked_base_qty >= 0
    AND picked_base_qty <= target_base_qty
  ),
  CONSTRAINT chk_pick_lines_status CHECK (
    status IN ('pending', 'in_progress', 'picked', 'short_closed', 'cancelled')
  ),
  CONSTRAINT chk_pick_lines_serial_qty CHECK (
    serial_number IS NULL OR target_base_qty = 1
  ),
  CONSTRAINT chk_pick_lines_picked_status CHECK (
    status <> 'picked' OR picked_base_qty = target_base_qty
  )
);

CREATE INDEX IF NOT EXISTS idx_pick_lines_task
  ON pick_task_lines(task_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pick_lines_active_alloc
  ON pick_task_lines(order_allocation_id)
  WHERE status NOT IN ('cancelled');

CREATE INDEX IF NOT EXISTS idx_pick_lines_location
  ON pick_task_lines(warehouse_id, location_id)
  WHERE status IN ('pending', 'in_progress');

-- 4. Immutable Pick Executions
CREATE TABLE IF NOT EXISTS pick_executions (
  id UUID PRIMARY KEY,
  execution_number VARCHAR(48) NOT NULL,
  task_line_id UUID NOT NULL REFERENCES pick_task_lines(id) ON DELETE RESTRICT,
  task_id UUID NOT NULL REFERENCES pick_tasks(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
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
  CONSTRAINT fk_pick_exec_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_pick_exec_location FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_pick_exec_warehouse FOREIGN KEY (warehouse_id)
    REFERENCES warehouses(id) ON DELETE RESTRICT,
  CONSTRAINT uq_pick_exec_wh_num UNIQUE (warehouse_id, execution_number),
  CONSTRAINT chk_pick_exec_uom CHECK (base_uom IN ('unit', 'kg', 'litre')),
  CONSTRAINT chk_pick_exec_qty CHECK (picked_qty_base > 0),
  CONSTRAINT chk_pick_exec_serial_qty CHECK (
    serial_number IS NULL OR picked_qty_base = 1
  ),
  CONSTRAINT chk_pick_exec_fingerprint CHECK (
    LENGTH(request_fingerprint) > 0
  ),
  CONSTRAINT chk_pick_exec_refs_distinct CHECK (
    wh06_ledger_ref_id <> res_event_ref_id
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pick_exec_idempotency
  ON pick_executions(warehouse_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_pick_exec_task_line
  ON pick_executions(task_line_id, picked_at);

CREATE INDEX IF NOT EXISTS idx_pick_exec_task
  ON pick_executions(task_id, picked_at);

CREATE INDEX IF NOT EXISTS idx_pick_exec_wh_time
  ON pick_executions(warehouse_id, picked_at DESC);

-- 5. Pick Exceptions & Non-Self Resolution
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
  CONSTRAINT chk_pick_exc_type CHECK (
    exception_type IN ('stock_short', 'damaged_stock', 'expired_stock', 'wrong_sku', 'bin_blocked', 'other')
  ),
  CONSTRAINT chk_pick_exc_qty CHECK (affected_qty_base > 0),
  CONSTRAINT chk_pick_exc_status CHECK (
    resolution_status IN ('open', 'short_closed', 'reopened', 'cancelled')
  ),
  CONSTRAINT chk_pick_exc_action CHECK (
    resolution_action IS NULL
    OR resolution_action IN ('short_close', 'reopen', 'cancel')
  ),
  CONSTRAINT chk_pick_exc_non_self CHECK (
    resolved_by IS NULL OR resolved_by <> reported_by
  ),
  CONSTRAINT chk_pick_exc_resolved CHECK (
    resolution_status = 'open'
    OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL
        AND resolution_notes IS NOT NULL AND LENGTH(TRIM(resolution_notes)) > 0
        AND resolution_action IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_pick_exc_wh_status
  ON pick_exceptions(warehouse_id, resolution_status, created_at);

CREATE INDEX IF NOT EXISTS idx_pick_exc_task
  ON pick_exceptions(task_id, created_at);

CREATE INDEX IF NOT EXISTS idx_pick_exc_task_line
  ON pick_exceptions(task_line_id, created_at)
  WHERE task_line_id IS NOT NULL;

-- 6. Immutability Triggers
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
