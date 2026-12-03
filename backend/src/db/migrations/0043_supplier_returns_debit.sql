-- Task #50 (DEV-R09 · R09): Supplier Returns & Financial Debit
-- Additive schema preserving WH-06 inventory_ledger_entries as sole balance mutation authority

CREATE TABLE IF NOT EXISTS supplier_return_orders (
  id UUID PRIMARY KEY,
  return_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  supplier_name VARCHAR(160) NOT NULL,
  source_inbound_order_id UUID REFERENCES inbound_orders(id) ON DELETE SET NULL,
  source_damage_incident_id UUID REFERENCES damage_incidents(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  reason_code VARCHAR(48) NOT NULL,
  notes TEXT,
  total_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0,
  total_debit_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  debit_note_number VARCHAR(48),
  requested_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  shipped_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  shipped_at TIMESTAMPTZ,
  debit_issued_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  debit_issued_at TIMESTAMPTZ,
  settled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  settled_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_sro_wh_num UNIQUE (warehouse_id, return_number),
  CONSTRAINT fk_sro_client_wh FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_sro_status CHECK (
    status IN ('draft', 'approved', 'shipped', 'debit_issued', 'settled', 'cancelled')
  ),
  CONSTRAINT chk_sro_non_self_approval CHECK (
    approved_by IS NULL OR approved_by <> requested_by
  )
);

CREATE INDEX IF NOT EXISTS idx_sro_wh_status
  ON supplier_return_orders(warehouse_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS supplier_return_lines (
  id UUID PRIMARY KEY,
  supplier_return_id UUID NOT NULL REFERENCES supplier_return_orders(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  stock_state VARCHAR(24) NOT NULL DEFAULT 'quarantined',
  batch_number VARCHAR(100),
  qty_base NUMERIC(14, 4) NOT NULL CHECK (qty_base > 0),
  unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  line_debit_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (line_debit_amount >= 0),
  ledger_entry_id UUID REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT,
  reason_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_srl_stock_state CHECK (
    stock_state IN ('available', 'quarantined', 'blocked', 'damaged')
  )
);
