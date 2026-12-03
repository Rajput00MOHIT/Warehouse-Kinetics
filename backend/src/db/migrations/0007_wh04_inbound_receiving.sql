-- WH-04: Inbound & Receiving
-- Target: PostgreSQL 16+

-- Additive prerequisite so receipts can enforce warehouse-consistent location FKs
ALTER TABLE locations
  ADD CONSTRAINT uq_locations_id_wh UNIQUE (id, warehouse_id);

CREATE TABLE IF NOT EXISTS inbound_orders (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  inbound_number VARCHAR(48) NOT NULL,
  reference_type VARCHAR(24) NOT NULL,
  reference_number VARCHAR(80) NOT NULL,
  supplier_name VARCHAR(160),
  carrier_name VARCHAR(120),
  vehicle_number VARCHAR(48),
  expected_arrival_at TIMESTAMPTZ,
  arrived_at TIMESTAMPTZ,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  closed_short BOOLEAN NOT NULL DEFAULT false,
  close_short_reason TEXT,
  closed_short_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancel_reason TEXT,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  released_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  released_at TIMESTAMPTZ,
  checked_in_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_inbound_orders_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT uq_inbound_orders_wh_number UNIQUE (warehouse_id, inbound_number),
  CONSTRAINT uq_inbound_orders_id_client UNIQUE (id, client_id),
  CONSTRAINT chk_inbound_orders_ref_type CHECK (
    reference_type IN ('PO', 'ASN', 'transfer', 'manual')
  ),
  CONSTRAINT chk_inbound_orders_status CHECK (
    status IN ('draft', 'expected', 'arrived', 'receiving', 'partially_received', 'completed', 'cancelled')
  ),
  CONSTRAINT chk_inbound_orders_close_short CHECK (
    NOT closed_short OR (close_short_reason IS NOT NULL AND closed_short_by IS NOT NULL)
  ),
  CONSTRAINT chk_inbound_orders_cancel_reason CHECK (
    status <> 'cancelled' OR cancel_reason IS NOT NULL
  )
);

CREATE TABLE IF NOT EXISTS inbound_lines (
  id UUID PRIMARY KEY,
  inbound_order_id UUID NOT NULL,
  client_id UUID NOT NULL,
  line_number INTEGER NOT NULL CHECK (line_number >= 1),
  product_id UUID NOT NULL,
  expected_uom_code VARCHAR(24) NOT NULL,
  expected_qty NUMERIC(14, 4) NOT NULL CHECK (expected_qty > 0),
  uom_multiplier_snapshot NUMERIC(14, 4) NOT NULL CHECK (uom_multiplier_snapshot > 0),
  expected_base_qty NUMERIC(14, 4) NOT NULL CHECK (expected_base_qty > 0),
  received_accepted_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (received_accepted_base_qty >= 0),
  received_damaged_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (received_damaged_base_qty >= 0),
  line_status VARCHAR(24) NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_inbound_lines_order FOREIGN KEY (inbound_order_id, client_id)
    REFERENCES inbound_orders(id, client_id) ON DELETE CASCADE,
  CONSTRAINT fk_inbound_lines_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_inbound_lines_uom FOREIGN KEY (product_id, expected_uom_code)
    REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT,
  CONSTRAINT uq_inbound_lines_order_line UNIQUE (inbound_order_id, line_number),
  CONSTRAINT chk_inbound_lines_status CHECK (
    line_status IN ('open', 'partially_received', 'received', 'closed_short')
  )
);

CREATE TABLE IF NOT EXISTS receipts (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  inbound_order_id UUID,
  grn_number VARCHAR(48) NOT NULL,
  receiving_location_id UUID NOT NULL,
  quarantine_location_id UUID,
  is_blind_receiving BOOLEAN NOT NULL DEFAULT false,
  carrier_name VARCHAR(120),
  vehicle_number VARCHAR(48),
  arrived_at TIMESTAMPTZ,
  status VARCHAR(24) NOT NULL DEFAULT 'in_progress',
  has_discrepancies BOOLEAN NOT NULL DEFAULT false,
  received_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  approval_reason TEXT,
  cancel_reason TEXT,
  completion_idempotency_key VARCHAR(128),
  version INTEGER NOT NULL DEFAULT 1,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_receipts_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_receipts_inbound_order FOREIGN KEY (inbound_order_id, client_id)
    REFERENCES inbound_orders(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_receipts_receiving_loc FOREIGN KEY (receiving_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_receipts_quarantine_loc FOREIGN KEY (quarantine_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT uq_receipts_wh_grn UNIQUE (warehouse_id, grn_number),
  CONSTRAINT chk_receipts_blind_or_order CHECK (
    inbound_order_id IS NOT NULL OR is_blind_receiving = true
  ),
  CONSTRAINT chk_receipts_status CHECK (
    status IN ('in_progress', 'pending_approval', 'completed', 'cancelled')
  ),
  CONSTRAINT chk_receipts_no_self_approval CHECK (
    approved_by IS NULL OR approved_by <> received_by
  ),
  CONSTRAINT chk_receipts_discrepancy_requires_approval CHECK (
    status <> 'completed' OR NOT has_discrepancies OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)
  ),
  CONSTRAINT chk_receipts_completed_at CHECK (
    status <> 'completed' OR completed_at IS NOT NULL
  ),
  CONSTRAINT chk_receipts_cancel_reason CHECK (
    status <> 'cancelled' OR cancel_reason IS NOT NULL
  )
);

CREATE TABLE IF NOT EXISTS receipt_lines (
  id UUID PRIMARY KEY,
  receipt_id UUID NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  inbound_line_id UUID REFERENCES inbound_lines(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  counted_uom_code VARCHAR(24) NOT NULL,
  uom_multiplier_snapshot NUMERIC(14, 4) NOT NULL CHECK (uom_multiplier_snapshot > 0),
  counted_qty NUMERIC(14, 4) NOT NULL CHECK (counted_qty >= 0),
  accepted_qty NUMERIC(14, 4) NOT NULL CHECK (accepted_qty >= 0),
  damaged_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  rejected_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (rejected_qty >= 0),
  accepted_base_qty NUMERIC(14, 4) NOT NULL CHECK (accepted_base_qty >= 0),
  damaged_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (damaged_base_qty >= 0),
  rejected_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (rejected_base_qty >= 0),
  putaway_handoff_status VARCHAR(24) NOT NULL DEFAULT 'none',
  idempotency_key VARCHAR(128),
  version INTEGER NOT NULL DEFAULT 1,
  recorded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_receipt_lines_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_receipt_lines_uom FOREIGN KEY (product_id, counted_uom_code)
    REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT,
  CONSTRAINT chk_receipt_lines_qty_sum CHECK (
    counted_qty = accepted_qty + damaged_qty + rejected_qty
  ),
  CONSTRAINT chk_receipt_lines_putaway_status CHECK (
    putaway_handoff_status IN ('none', 'awaiting_putaway', 'putaway_completed')
  )
);

CREATE TABLE IF NOT EXISTS receipt_line_tracking (
  id UUID PRIMARY KEY,
  receipt_line_id UUID NOT NULL REFERENCES receipt_lines(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  disposition VARCHAR(16) NOT NULL DEFAULT 'accepted',
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  qty_base NUMERIC(14, 4) NOT NULL CHECK (qty_base > 0),
  shelf_life_override_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_tracking_disposition CHECK (disposition IN ('accepted', 'damaged', 'rejected')),
  CONSTRAINT chk_tracking_serial_qty_one CHECK (serial_number IS NULL OR qty_base = 1)
);

CREATE TABLE IF NOT EXISTS receipt_discrepancies (
  id UUID PRIMARY KEY,
  receipt_id UUID NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  receipt_line_id UUID REFERENCES receipt_lines(id) ON DELETE CASCADE,
  inbound_line_id UUID REFERENCES inbound_lines(id) ON DELETE SET NULL,
  discrepancy_type VARCHAR(32) NOT NULL,
  expected_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  actual_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  variance_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  resolution_status VARCHAR(24) NOT NULL DEFAULT 'pending',
  resolved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  resolved_at TIMESTAMPTZ,
  resolution_notes TEXT,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_discrepancy_type CHECK (
    discrepancy_type IN ('shortage', 'overage', 'damaged', 'wrong_product', 'unexpected_sku', 'shelf_life_override')
  ),
  CONSTRAINT chk_discrepancy_resolution CHECK (
    resolution_status IN ('pending', 'approved', 'rejected')
  )
);

CREATE INDEX IF NOT EXISTS idx_inbound_orders_wh_status ON inbound_orders(warehouse_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inbound_orders_client ON inbound_orders(client_id, warehouse_id);
CREATE INDEX IF NOT EXISTS idx_inbound_lines_order ON inbound_lines(inbound_order_id);
CREATE INDEX IF NOT EXISTS idx_receipts_wh_status ON receipts(warehouse_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_receipts_inbound ON receipts(inbound_order_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_receipts_completion_idempotency
  ON receipts(warehouse_id, completion_idempotency_key)
  WHERE completion_idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_receipt_lines_receipt ON receipt_lines(receipt_id);
CREATE INDEX IF NOT EXISTS idx_receipt_lines_putaway
  ON receipt_lines(putaway_handoff_status)
  WHERE putaway_handoff_status = 'awaiting_putaway';
CREATE UNIQUE INDEX IF NOT EXISTS uq_receipt_lines_idempotency
  ON receipt_lines(receipt_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_receipt_line_serial
  ON receipt_line_tracking(receipt_line_id, serial_number)
  WHERE serial_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_receipt_discrepancies_receipt
  ON receipt_discrepancies(receipt_id, resolution_status);

-- Immutability trigger for completed GRNs
CREATE OR REPLACE FUNCTION prevent_completed_receipt_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status = 'completed' THEN
    RAISE EXCEPTION 'Completed receipts (GRNs) are immutable and cannot be modified or deleted.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_receipts_completed_immutable ON receipts;
CREATE TRIGGER trg_receipts_completed_immutable
BEFORE UPDATE OR DELETE ON receipts
FOR EACH ROW EXECUTE FUNCTION prevent_completed_receipt_mutation();
