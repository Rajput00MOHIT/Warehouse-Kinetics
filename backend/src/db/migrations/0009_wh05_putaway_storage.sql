-- WH-05: Putaway & Storage
-- Target: PostgreSQL 16+

CREATE TABLE IF NOT EXISTS putaway_tasks (
  id UUID PRIMARY KEY,
  task_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  receipt_id UUID NOT NULL REFERENCES receipts(id) ON DELETE RESTRICT,
  receipt_line_id UUID NOT NULL REFERENCES receipt_lines(id) ON DELETE RESTRICT,
  source_location_id UUID NOT NULL,
  planned_location_id UUID,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  target_qty_base NUMERIC(14, 4) NOT NULL CHECK (target_qty_base > 0),
  placed_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (placed_qty_base >= 0),
  adjustment_pending_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (adjustment_pending_qty_base >= 0),
  reconciled_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (reconciled_qty_base >= 0),
  wh06_reconciliation_ref_id UUID,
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
  CONSTRAINT fk_putaway_tasks_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_putaway_tasks_source_loc FOREIGN KEY (source_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_putaway_tasks_planned_loc FOREIGN KEY (planned_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT uq_putaway_tasks_wh_number UNIQUE (warehouse_id, task_number),
  CONSTRAINT chk_putaway_tasks_status CHECK (
    status IN ('pending', 'assigned', 'in_progress', 'exception_hold', 'completed', 'cancelled')
  ),
  CONSTRAINT chk_putaway_tasks_priority CHECK (
    priority IN ('normal', 'high', 'urgent')
  ),
  CONSTRAINT chk_putaway_tasks_qty_bounds CHECK (
    placed_qty_base + adjustment_pending_qty_base + reconciled_qty_base <= target_qty_base
  ),
  CONSTRAINT chk_putaway_tasks_assigned CHECK (
    status <> 'assigned' OR assigned_to IS NOT NULL
  ),
  CONSTRAINT chk_putaway_tasks_cancel CHECK (
    status <> 'cancelled' OR cancel_reason IS NOT NULL
  ),
  CONSTRAINT chk_putaway_tasks_completed CHECK (
    status <> 'completed' OR completed_at IS NOT NULL
  )
);

CREATE TABLE IF NOT EXISTS putaway_placements (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES putaway_tasks(id) ON DELETE RESTRICT,
  receipt_line_id UUID NOT NULL REFERENCES receipt_lines(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  source_location_id UUID NOT NULL,
  planned_location_id UUID,
  actual_location_id UUID NOT NULL,
  placed_uom_code VARCHAR(24) NOT NULL,
  uom_multiplier_snapshot NUMERIC(14, 4) NOT NULL CHECK (uom_multiplier_snapshot > 0),
  placed_qty NUMERIC(14, 4) NOT NULL CHECK (placed_qty > 0),
  placed_base_qty NUMERIC(14, 4) NOT NULL CHECK (placed_base_qty > 0),
  capacity_override_advisory BOOLEAN NOT NULL DEFAULT false,
  idempotency_key VARCHAR(128),
  wh06_posting_status VARCHAR(16) NOT NULL DEFAULT 'pending',
  wh06_posted_at TIMESTAMPTZ,
  wh06_ledger_ref_id UUID,
  placed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_putaway_placements_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_putaway_placements_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_putaway_placements_uom FOREIGN KEY (product_id, placed_uom_code)
    REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT,
  CONSTRAINT fk_putaway_placements_source_loc FOREIGN KEY (source_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_putaway_placements_planned_loc FOREIGN KEY (planned_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_putaway_placements_actual_loc FOREIGN KEY (actual_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_putaway_placements_wh06_status CHECK (
    wh06_posting_status IN ('pending', 'posted')
  ),
  CONSTRAINT chk_putaway_placements_wh06_posted CHECK (
    wh06_posting_status <> 'posted' OR (wh06_posted_at IS NOT NULL AND wh06_ledger_ref_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS putaway_placement_tracking (
  id UUID PRIMARY KEY,
  placement_id UUID NOT NULL REFERENCES putaway_placements(id) ON DELETE CASCADE,
  source_tracking_id UUID REFERENCES receipt_line_tracking(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  qty_base NUMERIC(14, 4) NOT NULL CHECK (qty_base > 0),
  CONSTRAINT chk_putaway_tracking_serial_qty CHECK (serial_number IS NULL OR qty_base = 1)
);

CREATE TABLE IF NOT EXISTS putaway_exceptions (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES putaway_tasks(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL,
  exception_type VARCHAR(32) NOT NULL,
  affected_qty_base NUMERIC(14, 4) NOT NULL CHECK (affected_qty_base > 0),
  quarantine_location_id UUID,
  reason TEXT NOT NULL,
  resolution_status VARCHAR(32) NOT NULL DEFAULT 'pending',
  wh06_reconciliation_ref_id UUID,
  reported_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  resolved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  resolved_at TIMESTAMPTZ,
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_putaway_exceptions_quarantine FOREIGN KEY (quarantine_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_putaway_exception_type CHECK (
    exception_type IN ('shortfall', 'damaged_in_staging', 'tracking_mismatch', 'destination_blocked')
  ),
  CONSTRAINT chk_putaway_exception_resolution CHECK (
    resolution_status IN ('pending', 'reopened', 'quarantined', 'escalated_to_wh06', 'rejected')
  ),
  CONSTRAINT chk_putaway_exception_non_self CHECK (
    resolved_by IS NULL OR resolved_by <> reported_by
  ),
  CONSTRAINT chk_putaway_exception_resolved CHECK (
    resolution_status = 'pending' OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_putaway_tasks_wh_queue
  ON putaway_tasks(warehouse_id, status, priority, created_at);
CREATE INDEX IF NOT EXISTS idx_putaway_tasks_assignee
  ON putaway_tasks(assigned_to, status)
  WHERE assigned_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_putaway_tasks_receipt_line
  ON putaway_tasks(receipt_line_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_putaway_tasks_active_line
  ON putaway_tasks(receipt_line_id)
  WHERE status NOT IN ('completed', 'cancelled');
CREATE UNIQUE INDEX IF NOT EXISTS uq_putaway_tasks_idempotency
  ON putaway_tasks(warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_putaway_placements_task
  ON putaway_placements(task_id, placed_at);
CREATE INDEX IF NOT EXISTS idx_putaway_placements_line
  ON putaway_placements(receipt_line_id);
CREATE INDEX IF NOT EXISTS idx_putaway_placements_wh06_pending
  ON putaway_placements(warehouse_id, placed_at)
  WHERE wh06_posting_status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS uq_putaway_placements_idempotency
  ON putaway_placements(task_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_putaway_placement_serial
  ON putaway_placement_tracking(placement_id, serial_number)
  WHERE serial_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_putaway_tracking_lot_exp
  ON putaway_placement_tracking(product_id, batch_number, expiry_date);

CREATE INDEX IF NOT EXISTS idx_putaway_exceptions_wh_status
  ON putaway_exceptions(warehouse_id, resolution_status, created_at);

-- Immutability triggers for putaway_placements, putaway_placement_tracking, and terminal putaway_tasks
CREATE OR REPLACE FUNCTION prevent_putaway_placement_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Completed putaway placements are immutable and cannot be deleted.';
  END IF;
  IF OLD.wh06_posting_status = 'pending'
     AND NEW.wh06_posting_status = 'posted'
     AND NEW.wh06_posted_at IS NOT NULL
     AND NEW.wh06_ledger_ref_id IS NOT NULL
     AND NEW.task_id = OLD.task_id
     AND NEW.actual_location_id = OLD.actual_location_id
     AND NEW.placed_base_qty = OLD.placed_base_qty THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Completed putaway placements are immutable and cannot be modified.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_putaway_placements_immutable ON putaway_placements;
CREATE TRIGGER trg_putaway_placements_immutable
BEFORE UPDATE OR DELETE ON putaway_placements
FOR EACH ROW EXECUTE FUNCTION prevent_putaway_placement_mutation();

CREATE OR REPLACE FUNCTION prevent_putaway_tracking_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Putaway placement tracking records are immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_putaway_tracking_immutable ON putaway_placement_tracking;
CREATE TRIGGER trg_putaway_tracking_immutable
BEFORE UPDATE OR DELETE ON putaway_placement_tracking
FOR EACH ROW EXECUTE FUNCTION prevent_putaway_tracking_mutation();

CREATE OR REPLACE FUNCTION prevent_terminal_putaway_task_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Terminal putaway tasks (completed or cancelled) are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_putaway_tasks_terminal_immutable ON putaway_tasks;
CREATE TRIGGER trg_putaway_tasks_terminal_immutable
BEFORE UPDATE OR DELETE ON putaway_tasks
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_putaway_task_mutation();
