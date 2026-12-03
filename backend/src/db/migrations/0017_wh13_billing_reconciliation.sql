-- WH-13: Billing & Financial Reconciliation
-- Target: PostgreSQL 16+

-- 1. Controlled Activity Catalog (backward-compatible with 0003 rate_card_rules)
CREATE TABLE IF NOT EXISTS billing_activity_catalog (
  activity_type VARCHAR(48) PRIMARY KEY,
  source_module VARCHAR(16) NOT NULL,
  charge_category VARCHAR(24) NOT NULL,
  default_billing_unit VARCHAR(24) NOT NULL,
  description TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_bill_cat_module CHECK (
    source_module IN ('wh04', 'wh05', 'wh06', 'wh09', 'wh10', 'wh11', 'wh12', 'wh13')
  ),
  CONSTRAINT chk_bill_cat_category CHECK (
    charge_category IN ('storage', 'handling', 'packaging', 'special')
  ),
  CONSTRAINT chk_bill_cat_unit CHECK (
    default_billing_unit IN ('bin_day', 'unit', 'carton', 'order', 'hour')
  )
);

INSERT INTO billing_activity_catalog (activity_type, source_module, charge_category, default_billing_unit, description)
VALUES
  ('inbound_receiving', 'wh04', 'handling', 'unit', 'Completed inbound GRN receiving handling'),
  ('putaway', 'wh05', 'handling', 'unit', 'Posted putaway placement handling'),
  ('storage_daily_bin', 'wh06', 'storage', 'bin_day', 'Daily EOD occupied bin storage'),
  ('storage_daily_unit', 'wh06', 'storage', 'unit', 'Daily EOD stored unit occupancy'),
  ('picking', 'wh09', 'handling', 'unit', 'Outbound pick execution handling'),
  ('packing_carton', 'wh10', 'packaging', 'carton', 'Sealed outbound carton packaging'),
  ('dispatch_order', 'wh11', 'handling', 'order', 'Dispatched shipment handover'),
  ('return_intake', 'wh12', 'handling', 'unit', 'Returned goods quarantined dock receipt'),
  ('return_disposition', 'wh12', 'special', 'unit', 'Returned goods inspection and disposition'),
  ('vas_manual', 'wh13', 'special', 'hour', 'Approved manual value-added service')
ON CONFLICT (activity_type) DO NOTHING;

-- 2. Daily EOD Storage Occupancy Snapshots (WH-06 read-only projection)
CREATE TABLE IF NOT EXISTS billing_storage_snapshots (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  snapshot_date_utc DATE NOT NULL,
  location_id UUID NOT NULL,
  product_id UUID NOT NULL,
  stock_state VARCHAR(24) NOT NULL,
  on_hand_qty_base NUMERIC(14, 4) NOT NULL,
  first_received_at TIMESTAMPTZ NOT NULL,
  is_billable_state BOOLEAN NOT NULL,
  free_storage_days_applied INTEGER NOT NULL DEFAULT 0,
  billable_units NUMERIC(14, 4) NOT NULL DEFAULT 0,
  billable_bin_days NUMERIC(14, 4) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bill_stor_alloc FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_bill_stor_loc FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_bill_stor_prod FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT chk_bill_stor_state CHECK (
    stock_state IN ('available', 'blocked', 'damaged', 'quarantined')
  ),
  CONSTRAINT chk_bill_stor_qty CHECK (on_hand_qty_base > 0),
  CONSTRAINT chk_bill_stor_free_days CHECK (free_storage_days_applied >= 0),
  CONSTRAINT chk_bill_stor_billable CHECK (billable_units >= 0 AND billable_bin_days >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_bill_stor_daily
  ON billing_storage_snapshots(warehouse_id, client_id, snapshot_date_utc, location_id, product_id, stock_state);

-- 3. Billing Runs (Period-Scoped Preparation, Approval & Finalization)
CREATE TABLE IF NOT EXISTS billing_runs (
  id UUID PRIMARY KEY,
  run_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  period_start_utc TIMESTAMPTZ NOT NULL,
  period_end_utc TIMESTAMPTZ NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  prepared_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  finalized_at TIMESTAMPTZ,
  failure_reason TEXT,
  idempotency_key VARCHAR(128) NOT NULL,
  request_fingerprint VARCHAR(64) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bill_run_alloc FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT uq_bill_run_wh_num UNIQUE (warehouse_id, run_number),
  CONSTRAINT chk_bill_run_period CHECK (period_end_utc > period_start_utc),
  CONSTRAINT chk_bill_run_status CHECK (
    status IN ('draft', 'calculating', 'pending_review', 'approved', 'finalized', 'failed', 'cancelled')
  ),
  CONSTRAINT chk_bill_run_non_self CHECK (
    approved_by IS NULL OR approved_by <> prepared_by
  ),
  CONSTRAINT chk_bill_run_fingerprint CHECK (LENGTH(request_fingerprint) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_bill_run_idem
  ON billing_runs(warehouse_id, idempotency_key);

CREATE UNIQUE INDEX IF NOT EXISTS uq_bill_run_active_period
  ON billing_runs(warehouse_id, client_id, period_start_utc, period_end_utc)
  WHERE status IN ('approved', 'finalized');

-- 4. Billable Events (Source Event Snapshots & Contract/Rate Snapshots)
CREATE TABLE IF NOT EXISTS billable_events (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  source_module VARCHAR(16) NOT NULL,
  source_entity_type VARCHAR(48) NOT NULL,
  source_entity_id UUID NOT NULL,
  activity_type VARCHAR(48) NOT NULL REFERENCES billing_activity_catalog(activity_type) ON DELETE RESTRICT,
  charge_category VARCHAR(24) NOT NULL,
  billing_unit VARCHAR(24) NOT NULL,
  quantity NUMERIC(14, 4) NOT NULL,
  event_timestamp TIMESTAMPTZ NOT NULL,
  contract_id UUID REFERENCES client_contracts(id) ON DELETE RESTRICT,
  contract_version INTEGER,
  rate_card_rule_id UUID REFERENCES rate_card_rules(id) ON DELETE RESTRICT,
  rate_amount NUMERIC(12, 4),
  calculated_amount NUMERIC(14, 4),
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  status VARCHAR(24) NOT NULL DEFAULT 'detected',
  hold_reason TEXT,
  billing_run_id UUID REFERENCES billing_runs(id) ON DELETE RESTRICT,
  idempotency_key VARCHAR(128) NOT NULL,
  request_fingerprint VARCHAR(64) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bill_evt_alloc FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_bill_evt_category CHECK (
    charge_category IN ('storage', 'handling', 'packaging', 'special')
  ),
  CONSTRAINT chk_bill_evt_unit CHECK (
    billing_unit IN ('bin_day', 'unit', 'carton', 'order', 'hour')
  ),
  CONSTRAINT chk_bill_evt_qty CHECK (quantity > 0),
  CONSTRAINT chk_bill_evt_rate CHECK (rate_amount IS NULL OR rate_amount >= 0),
  CONSTRAINT chk_bill_evt_calc CHECK (calculated_amount IS NULL OR calculated_amount >= 0),
  CONSTRAINT chk_bill_evt_status CHECK (
    status IN ('detected', 'validated', 'held_missing_rate', 'held_exception', 'rated', 'included_in_run', 'finalized', 'excluded')
  ),
  CONSTRAINT chk_bill_evt_fingerprint CHECK (LENGTH(request_fingerprint) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_bill_evt_source
  ON billable_events(warehouse_id, client_id, source_module, source_entity_type, source_entity_id, activity_type);

CREATE UNIQUE INDEX IF NOT EXISTS uq_bill_evt_idem
  ON billable_events(warehouse_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_bill_evt_run_status
  ON billable_events(warehouse_id, client_id, status, event_timestamp);

-- 5. Billing Statements & Statement Lines
CREATE TABLE IF NOT EXISTS billing_statements (
  id UUID PRIMARY KEY,
  statement_number VARCHAR(48) NOT NULL,
  billing_run_id UUID NOT NULL UNIQUE REFERENCES billing_runs(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  contract_id UUID NOT NULL REFERENCES client_contracts(id) ON DELETE RESTRICT,
  contract_version INTEGER NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  period_start_utc TIMESTAMPTZ NOT NULL,
  period_end_utc TIMESTAMPTZ NOT NULL,
  charges_subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
  minimum_billing_topup NUMERIC(12, 2) NOT NULL DEFAULT 0,
  pre_tax_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax_rate_percent NUMERIC(6, 4),
  tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  statement_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  finalized_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bill_stmt_alloc FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT uq_bill_stmt_wh_num UNIQUE (warehouse_id, statement_number),
  CONSTRAINT chk_bill_stmt_amounts CHECK (
    charges_subtotal >= 0
    AND minimum_billing_topup >= 0
    AND pre_tax_total = charges_subtotal + minimum_billing_topup
    AND tax_amount >= 0
    AND statement_total = pre_tax_total + tax_amount
  ),
  CONSTRAINT chk_bill_stmt_tax_pct CHECK (
    tax_rate_percent IS NULL OR (tax_rate_percent >= 0 AND tax_rate_percent <= 100)
  ),
  CONSTRAINT chk_bill_stmt_status CHECK (status IN ('draft', 'approved', 'finalized'))
);

CREATE TABLE IF NOT EXISTS billing_statement_lines (
  id UUID PRIMARY KEY,
  statement_id UUID NOT NULL REFERENCES billing_statements(id) ON DELETE RESTRICT,
  line_type VARCHAR(24) NOT NULL,
  billable_event_id UUID REFERENCES billable_events(id) ON DELETE RESTRICT,
  activity_type VARCHAR(48),
  charge_category VARCHAR(24) NOT NULL,
  billing_unit VARCHAR(24) NOT NULL,
  quantity NUMERIC(14, 4) NOT NULL,
  rate_amount NUMERIC(12, 4) NOT NULL,
  raw_amount NUMERIC(14, 4) NOT NULL,
  rounded_amount NUMERIC(12, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_bill_line_type CHECK (
    line_type IN ('event_charge', 'storage_accrual', 'minimum_topup')
  ),
  CONSTRAINT chk_bill_line_cat CHECK (
    charge_category IN ('storage', 'handling', 'packaging', 'special')
  ),
  CONSTRAINT chk_bill_line_amounts CHECK (
    quantity >= 0 AND rate_amount >= 0 AND raw_amount >= 0 AND rounded_amount >= 0
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_stmt_min_topup
  ON billing_statement_lines(statement_id)
  WHERE line_type = 'minimum_topup';

CREATE INDEX IF NOT EXISTS idx_bill_stmt_lines_stmt
  ON billing_statement_lines(statement_id);

-- 6. Billing Adjustments (Append-Only Credit/Debit Corrections with Non-Self Approval)
CREATE TABLE IF NOT EXISTS billing_adjustments (
  id UUID PRIMARY KEY,
  adjustment_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  statement_id UUID NOT NULL REFERENCES billing_statements(id) ON DELETE RESTRICT,
  billable_event_id UUID REFERENCES billable_events(id) ON DELETE RESTRICT,
  adjustment_type VARCHAR(16) NOT NULL,
  amount NUMERIC(12, 2) NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending_approval',
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  idempotency_key VARCHAR(128) NOT NULL,
  request_fingerprint VARCHAR(64) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bill_adj_alloc FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT uq_bill_adj_wh_num UNIQUE (warehouse_id, adjustment_number),
  CONSTRAINT chk_bill_adj_type CHECK (adjustment_type IN ('credit', 'debit')),
  CONSTRAINT chk_bill_adj_amount CHECK (amount > 0),
  CONSTRAINT chk_bill_adj_reason CHECK (LENGTH(TRIM(reason)) > 0),
  CONSTRAINT chk_bill_adj_status CHECK (
    status IN ('pending_approval', 'approved', 'rejected', 'cancelled')
  ),
  CONSTRAINT chk_bill_adj_non_self CHECK (
    approved_by IS NULL OR approved_by <> created_by
  ),
  CONSTRAINT chk_bill_adj_fingerprint CHECK (LENGTH(request_fingerprint) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_bill_adj_idem
  ON billing_adjustments(warehouse_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_bill_adj_stmt
  ON billing_adjustments(statement_id, status);

-- 7. Financial Immutability Triggers
CREATE OR REPLACE FUNCTION prevent_finalized_billing_statement_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status = 'finalized' THEN
    RAISE EXCEPTION 'Finalized billing statements are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_billing_statements_finalized_immutable ON billing_statements;
CREATE TRIGGER trg_billing_statements_finalized_immutable
BEFORE UPDATE OR DELETE ON billing_statements
FOR EACH ROW EXECUTE FUNCTION prevent_finalized_billing_statement_mutation();

CREATE OR REPLACE FUNCTION prevent_finalized_statement_line_mutation()
RETURNS TRIGGER AS $$
DECLARE
  stmt_status VARCHAR(24);
BEGIN
  SELECT status INTO stmt_status FROM billing_statements WHERE id = OLD.statement_id;
  IF stmt_status = 'finalized' THEN
    RAISE EXCEPTION 'Statement lines belonging to a finalized statement are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_billing_statement_lines_immutable ON billing_statement_lines;
CREATE TRIGGER trg_billing_statement_lines_immutable
BEFORE UPDATE OR DELETE ON billing_statement_lines
FOR EACH ROW EXECUTE FUNCTION prevent_finalized_statement_line_mutation();

CREATE OR REPLACE FUNCTION prevent_terminal_billing_adjustment_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('approved', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Terminal billing adjustment records (approved, rejected, cancelled) are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_billing_adjustments_terminal_immutable ON billing_adjustments;
CREATE TRIGGER trg_billing_adjustments_terminal_immutable
BEFORE UPDATE OR DELETE ON billing_adjustments
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_billing_adjustment_mutation();
