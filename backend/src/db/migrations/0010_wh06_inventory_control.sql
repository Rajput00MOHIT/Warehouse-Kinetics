-- WH-06: Inventory Control & Ledger
-- Target: PostgreSQL 16+

CREATE TABLE IF NOT EXISTS inventory_balances (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
  base_uom VARCHAR(16) NOT NULL,
  stock_state VARCHAR(16) NOT NULL,
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  on_hand_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0,
  reserved_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0,
  first_received_at TIMESTAMPTZ,
  last_movement_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_inv_bal_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_inv_bal_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_inv_bal_location FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_inv_bal_uom CHECK (base_uom IN ('unit', 'kg', 'litre')),
  CONSTRAINT chk_inv_bal_state CHECK (stock_state IN ('available', 'quarantined', 'blocked', 'damaged')),
  CONSTRAINT chk_inv_bal_non_neg CHECK (
    on_hand_qty_base >= 0
    AND reserved_qty_base >= 0
    AND reserved_qty_base <= on_hand_qty_base
  ),
  CONSTRAINT chk_inv_bal_serial_qty CHECK (
    serial_number IS NULL OR on_hand_qty_base IN (0, 1)
  )
);

CREATE TABLE IF NOT EXISTS inventory_ledger_entries (
  id UUID PRIMARY KEY,
  entry_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
  balance_id UUID NOT NULL REFERENCES inventory_balances(id) ON DELETE RESTRICT,
  base_uom VARCHAR(16) NOT NULL,
  stock_state VARCHAR(16) NOT NULL,
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  movement_type VARCHAR(32) NOT NULL,
  qty_delta_base NUMERIC(14, 4) NOT NULL,
  balance_after_base NUMERIC(14, 4) NOT NULL,
  source_module VARCHAR(16) NOT NULL,
  source_entity_type VARCHAR(48) NOT NULL,
  source_entity_id UUID NOT NULL,
  reverses_entry_id UUID REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT,
  transfer_group_id UUID,
  reason_code VARCHAR(48),
  reason_notes TEXT,
  idempotency_key VARCHAR(128),
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  actor_role VARCHAR(48) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_inv_ledger_wh_num UNIQUE (warehouse_id, entry_number),
  CONSTRAINT fk_inv_ledger_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_inv_ledger_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_inv_ledger_location FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_inv_ledger_uom CHECK (base_uom IN ('unit', 'kg', 'litre')),
  CONSTRAINT chk_inv_ledger_state CHECK (stock_state IN ('available', 'quarantined', 'blocked', 'damaged')),
  CONSTRAINT chk_inv_ledger_qty CHECK (qty_delta_base <> 0 AND balance_after_base >= 0),
  CONSTRAINT chk_inv_ledger_type CHECK (
    movement_type IN (
      'putaway_receipt',
      'state_transfer_out',
      'state_transfer_in',
      'adjustment_in',
      'adjustment_out',
      'cycle_count_variance_in',
      'cycle_count_variance_out',
      'reconciliation_adjustment',
      'reversal'
    )
  )
);

CREATE TABLE IF NOT EXISTS wh06_reconciliations (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  putaway_task_id UUID REFERENCES putaway_tasks(id) ON DELETE RESTRICT,
  putaway_exception_id UUID REFERENCES putaway_exceptions(id) ON DELETE RESTRICT,
  putaway_placement_id UUID REFERENCES putaway_placements(id) ON DELETE RESTRICT,
  receipt_line_id UUID REFERENCES receipt_lines(id) ON DELETE RESTRICT,
  reconciliation_type VARCHAR(32) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  affected_qty_base NUMERIC(14, 4) NOT NULL,
  ledger_entry_id UUID REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT,
  resolution_notes TEXT NOT NULL,
  idempotency_key VARCHAR(128),
  reconciled_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reconciled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_wh06_recon_type CHECK (
    reconciliation_type IN ('shortfall_writeoff', 'damaged_writeoff', 'placement_recovery', 'manual_reconciliation')
  ),
  CONSTRAINT chk_wh06_recon_qty_status CHECK (
    affected_qty_base > 0 AND status IN ('pending', 'posted', 'failed')
  ),
  CONSTRAINT chk_wh06_recon_posted CHECK (
    status <> 'posted' OR (ledger_entry_id IS NOT NULL AND reconciled_at IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS cycle_count_sessions (
  id UUID PRIMARY KEY,
  count_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID REFERENCES clients(id) ON DELETE RESTRICT,
  scope_type VARCHAR(24) NOT NULL,
  is_blind BOOLEAN NOT NULL DEFAULT true,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  assigned_to UUID REFERENCES users(id) ON DELETE RESTRICT,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  cancel_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_cc_session_wh_num UNIQUE (warehouse_id, count_number),
  CONSTRAINT chk_cc_scope_type CHECK (scope_type IN ('location', 'product', 'mixed')),
  CONSTRAINT chk_cc_status CHECK (status IN ('draft', 'in_progress', 'pending_review', 'completed', 'cancelled')),
  CONSTRAINT chk_cc_non_self CHECK (approved_by IS NULL OR approved_by <> assigned_to)
);

CREATE TABLE IF NOT EXISTS inventory_adjustments (
  id UUID PRIMARY KEY,
  adjustment_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
  stock_state VARCHAR(16) NOT NULL,
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  direction VARCHAR(16) NOT NULL,
  qty_base NUMERIC(14, 4) NOT NULL,
  reason_code VARCHAR(48) NOT NULL,
  reason_notes TEXT NOT NULL,
  source_cycle_count_line_id UUID,
  source_putaway_exception_id UUID REFERENCES putaway_exceptions(id) ON DELETE RESTRICT,
  status VARCHAR(24) NOT NULL DEFAULT 'pending_approval',
  ledger_entry_id UUID REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT,
  requested_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  approved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  idempotency_key VARCHAR(128),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_inv_adj_wh_num UNIQUE (warehouse_id, adjustment_number),
  CONSTRAINT fk_inv_adj_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_inv_adj_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_inv_adj_location FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_inv_adj_state CHECK (stock_state IN ('available', 'quarantined', 'blocked', 'damaged')),
  CONSTRAINT chk_inv_adj_dir_qty CHECK (direction IN ('increase', 'decrease') AND qty_base > 0),
  CONSTRAINT chk_inv_adj_status CHECK (status IN ('pending_approval', 'approved', 'rejected', 'cancelled')),
  CONSTRAINT chk_inv_adj_non_self CHECK (approved_by IS NULL OR approved_by <> requested_by),
  CONSTRAINT chk_inv_adj_approved CHECK (
    status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND ledger_entry_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS cycle_count_lines (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES cycle_count_sessions(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
  stock_state VARCHAR(16) NOT NULL,
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  system_qty_snapshot NUMERIC(14, 4) NOT NULL,
  counted_qty_base NUMERIC(14, 4),
  recount_qty_base NUMERIC(14, 4),
  final_counted_qty_base NUMERIC(14, 4),
  variance_qty_base NUMERIC(14, 4),
  line_status VARCHAR(24) NOT NULL DEFAULT 'pending',
  adjustment_id UUID REFERENCES inventory_adjustments(id) ON DELETE RESTRICT,
  counted_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  counted_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_at TIMESTAMPTZ,
  CONSTRAINT fk_cc_line_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_cc_line_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_cc_line_location FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_cc_line_state CHECK (stock_state IN ('available', 'quarantined', 'blocked', 'damaged')),
  CONSTRAINT chk_cc_line_status CHECK (
    line_status IN ('pending', 'counted', 'recount_requested', 'approved', 'rejected')
  ),
  CONSTRAINT chk_cc_line_qtys CHECK (
    system_qty_snapshot >= 0
    AND (counted_qty_base IS NULL OR counted_qty_base >= 0)
    AND (recount_qty_base IS NULL OR recount_qty_base >= 0)
    AND (final_counted_qty_base IS NULL OR final_counted_qty_base >= 0)
  )
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_inv_adj_cc_line'
  ) THEN
    ALTER TABLE inventory_adjustments
      ADD CONSTRAINT fk_inv_adj_cc_line
      FOREIGN KEY (source_cycle_count_line_id)
      REFERENCES cycle_count_lines(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS wh06_posting_failures (
  id UUID PRIMARY KEY,
  placement_id UUID NOT NULL REFERENCES putaway_placements(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  attempt_count INTEGER NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  last_error TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending_retry',
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMPTZ,
  CONSTRAINT uq_wh06_pf_placement UNIQUE (placement_id),
  CONSTRAINT chk_wh06_pf_status CHECK (status IN ('pending_retry', 'resolved'))
);

-- Approved 15-index register
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_balance_identity
  ON inventory_balances (
    warehouse_id,
    client_id,
    product_id,
    location_id,
    stock_state,
    COALESCE(batch_number, ''),
    COALESCE(serial_number, ''),
    COALESCE(expiry_date, DATE '9999-12-31')
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_balance_active_serial
  ON inventory_balances (client_id, product_id, serial_number)
  WHERE serial_number IS NOT NULL AND on_hand_qty_base > 0;

CREATE INDEX IF NOT EXISTS idx_inv_bal_wh_client_sku
  ON inventory_balances (warehouse_id, client_id, product_id)
  WHERE on_hand_qty_base > 0;

CREATE INDEX IF NOT EXISTS idx_inv_bal_location
  ON inventory_balances (warehouse_id, location_id)
  WHERE on_hand_qty_base > 0;

CREATE INDEX IF NOT EXISTS idx_inv_bal_expiry
  ON inventory_balances (warehouse_id, expiry_date)
  WHERE expiry_date IS NOT NULL AND on_hand_qty_base > 0;

CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_ledger_source_putaway
  ON inventory_ledger_entries (source_entity_type, source_entity_id)
  WHERE movement_type = 'putaway_receipt';

CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_ledger_idempotency
  ON inventory_ledger_entries (warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_ledger_reverses_once
  ON inventory_ledger_entries (reverses_entry_id)
  WHERE reverses_entry_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inv_ledger_wh_created
  ON inventory_ledger_entries (warehouse_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inv_ledger_balance
  ON inventory_ledger_entries (balance_id, created_at ASC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_wh06_recon_exception_posted
  ON wh06_reconciliations (putaway_exception_id)
  WHERE putaway_exception_id IS NOT NULL AND status = 'posted';

CREATE INDEX IF NOT EXISTS idx_inv_adj_wh_status
  ON inventory_adjustments (warehouse_id, status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_adj_idempotency
  ON inventory_adjustments (warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cc_sessions_wh_status
  ON cycle_count_sessions (warehouse_id, status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cc_line_adjustment
  ON cycle_count_lines (adjustment_id)
  WHERE adjustment_id IS NOT NULL;

-- Immutability triggers
CREATE OR REPLACE FUNCTION prevent_inventory_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Inventory ledger entries are strictly append-only and immutable.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_inv_ledger_immutable ON inventory_ledger_entries;
CREATE TRIGGER trg_inv_ledger_immutable
BEFORE UPDATE OR DELETE ON inventory_ledger_entries
FOR EACH ROW EXECUTE FUNCTION prevent_inventory_ledger_mutation();

CREATE OR REPLACE FUNCTION prevent_terminal_adjustment_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('approved', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Terminal inventory adjustments (approved, rejected, cancelled) are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_inv_adj_terminal_immutable ON inventory_adjustments;
CREATE TRIGGER trg_inv_adj_terminal_immutable
BEFORE UPDATE OR DELETE ON inventory_adjustments
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_adjustment_mutation();
