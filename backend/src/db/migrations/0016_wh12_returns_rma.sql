-- WH-12: Returns & Reverse Logistics (RMA)
-- Target: PostgreSQL 16+

-- 1. Additive WH-06 ledger movement_type extension (preserving all 14 0013 values)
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
      'pick_out',
      'return_receipt',
      'return_rtv_out',
      'return_scrap_out'
    )
  );

-- 2. RMA Requests (Return Authorization & Intake Header)
CREATE TABLE IF NOT EXISTS rma_requests (
  id UUID PRIMARY KEY,
  rma_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  return_type VARCHAR(24) NOT NULL,
  is_unplanned BOOLEAN NOT NULL DEFAULT false,
  order_id UUID,
  shipment_id UUID REFERENCES shipments(id) ON DELETE RESTRICT,
  lpn_code VARCHAR(64),
  carrier_name VARCHAR(120),
  tracking_number VARCHAR(128),
  reason_code VARCHAR(48),
  notes TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'expected',
  assigned_to UUID REFERENCES users(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rma_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_rma_order_tenant FOREIGN KEY (order_id, warehouse_id, client_id)
    REFERENCES outbound_orders(id, warehouse_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT uq_rma_wh_num UNIQUE (warehouse_id, rma_number),
  CONSTRAINT chk_rma_type CHECK (return_type IN ('customer_return', 'carrier_rto')),
  CONSTRAINT chk_rma_status CHECK (
    status IN ('expected', 'partially_received', 'received', 'inspecting', 'dispositioned', 'exception_hold', 'cancelled')
  ),
  CONSTRAINT chk_rma_cancel CHECK (
    status <> 'cancelled'
    OR (cancel_reason IS NOT NULL AND LENGTH(TRIM(cancel_reason)) > 0
        AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
  ),
  CONSTRAINT chk_rma_closed CHECK (
    status <> 'dispositioned' OR closed_at IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_rma_wh_status
  ON rma_requests(warehouse_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_rma_order
  ON rma_requests(order_id)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rma_shipment
  ON rma_requests(shipment_id)
  WHERE shipment_id IS NOT NULL;

-- 3. RMA Lines (Expected, Received, Inspected, Dispositioned Quantities; supports Unknown SKU hold)
CREATE TABLE IF NOT EXISTS rma_lines (
  id UUID PRIMARY KEY,
  rma_id UUID NOT NULL REFERENCES rma_requests(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  product_id UUID,
  unknown_sku_description TEXT,
  base_uom VARCHAR(16),
  expected_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  received_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  inspected_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  dispositioned_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  status VARCHAR(24) NOT NULL DEFAULT 'expected',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rma_lines_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT chk_rma_lines_sku_or_unknown CHECK (
    product_id IS NOT NULL OR (unknown_sku_description IS NOT NULL AND LENGTH(TRIM(unknown_sku_description)) > 0)
  ),
  CONSTRAINT chk_rma_lines_uom CHECK (
    base_uom IS NULL OR base_uom IN ('unit', 'kg', 'litre')
  ),
  CONSTRAINT chk_rma_lines_qtys CHECK (
    expected_base_qty >= 0
    AND received_base_qty >= 0
    AND inspected_base_qty >= 0
    AND inspected_base_qty <= received_base_qty
    AND dispositioned_base_qty >= 0
    AND dispositioned_base_qty <= inspected_base_qty
  ),
  CONSTRAINT chk_rma_lines_status CHECK (
    status IN ('expected', 'partially_received', 'received', 'inspecting', 'dispositioned', 'short_closed', 'cancelled')
  )
);

CREATE INDEX IF NOT EXISTS idx_rma_lines_rma
  ON rma_lines(rma_id, status);

-- 4. Return Receipts (Append-only physical dock receipts linked to WH-06 quarantined ledger entry)
CREATE TABLE IF NOT EXISTS return_receipts (
  id UUID PRIMARY KEY,
  receipt_number VARCHAR(48) NOT NULL,
  rma_id UUID NOT NULL REFERENCES rma_requests(id) ON DELETE RESTRICT,
  rma_line_id UUID NOT NULL REFERENCES rma_lines(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
  base_uom VARCHAR(16) NOT NULL,
  received_qty_base NUMERIC(14, 4) NOT NULL,
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  ledger_entry_id UUID NOT NULL REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT,
  idempotency_key VARCHAR(128) NOT NULL,
  request_fingerprint VARCHAR(64) NOT NULL,
  received_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ret_rec_loc FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ret_rec_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT uq_ret_rec_wh_num UNIQUE (warehouse_id, receipt_number),
  CONSTRAINT chk_ret_rec_uom CHECK (base_uom IN ('unit', 'kg', 'litre')),
  CONSTRAINT chk_ret_rec_qty CHECK (received_qty_base > 0),
  CONSTRAINT chk_ret_rec_serial_qty CHECK (serial_number IS NULL OR received_qty_base = 1),
  CONSTRAINT chk_ret_rec_fingerprint CHECK (LENGTH(request_fingerprint) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_return_receipts_idem
  ON return_receipts(warehouse_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_return_receipts_rma
  ON return_receipts(rma_id, received_at);

-- 5. Return Inspections & Dispositions (4 grades, 6 dispositions, non-self approval)
CREATE TABLE IF NOT EXISTS return_inspections (
  id UUID PRIMARY KEY,
  inspection_number VARCHAR(48) NOT NULL,
  rma_id UUID NOT NULL REFERENCES rma_requests(id) ON DELETE RESTRICT,
  rma_line_id UUID NOT NULL REFERENCES rma_lines(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  inspected_qty_base NUMERIC(14, 4) NOT NULL,
  grade VARCHAR(24) NOT NULL,
  disposition_action VARCHAR(24),
  source_location_id UUID NOT NULL,
  target_location_id UUID,
  condition_notes TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'inspected',
  inspected_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  inspected_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  approved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  disposition_ledger_entry_id UUID REFERENCES inventory_ledger_entries(id) ON DELETE RESTRICT,
  idempotency_key VARCHAR(128),
  request_fingerprint VARCHAR(64),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ret_insp_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ret_insp_src_loc FOREIGN KEY (source_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ret_insp_tgt_loc FOREIGN KEY (target_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT uq_ret_insp_wh_num UNIQUE (warehouse_id, inspection_number),
  CONSTRAINT chk_ret_insp_qty CHECK (inspected_qty_base > 0),
  CONSTRAINT chk_ret_insp_grade CHECK (
    grade IN ('grade_a_sellable', 'grade_b_rework', 'grade_c_damaged', 'grade_d_scrap')
  ),
  CONSTRAINT chk_ret_insp_disposition CHECK (
    disposition_action IS NULL
    OR disposition_action IN ('restock_available', 'keep_quarantined', 'mark_damaged', 'rework', 'rtv', 'scrap')
  ),
  CONSTRAINT chk_ret_insp_status CHECK (
    status IN ('inspected', 'pending_approval', 'dispositioned', 'reopened')
  ),
  CONSTRAINT chk_return_insp_non_self CHECK (
    approved_by IS NULL OR approved_by <> inspected_by
  ),
  CONSTRAINT chk_return_insp_high_risk_approval CHECK (
    disposition_action IS NULL
    OR disposition_action NOT IN ('restock_available', 'rtv', 'scrap')
    OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)
  ),
  CONSTRAINT chk_ret_insp_fingerprint CHECK (
    idempotency_key IS NULL OR request_fingerprint IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_return_insp_idem
  ON return_inspections(warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_return_insp_rma
  ON return_inspections(rma_id, status);

-- 6. Return Exceptions (Unknown SKU, Over-Return, Mismatch & Non-Self Resolution)
CREATE TABLE IF NOT EXISTS return_exceptions (
  id UUID PRIMARY KEY,
  rma_id UUID NOT NULL REFERENCES rma_requests(id) ON DELETE RESTRICT,
  rma_line_id UUID REFERENCES rma_lines(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  exception_type VARCHAR(32) NOT NULL,
  affected_qty_base NUMERIC(14, 4) NOT NULL,
  reason TEXT NOT NULL,
  resolution_status VARCHAR(24) NOT NULL DEFAULT 'open',
  resolution_action VARCHAR(24),
  reported_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  resolved_at TIMESTAMPTZ,
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_ret_exc_type CHECK (
    exception_type IN ('unknown_sku', 'over_return', 'unexpected_sku', 'batch_serial_mismatch', 'damaged_unsafe', 'other')
  ),
  CONSTRAINT chk_ret_exc_qty CHECK (affected_qty_base > 0),
  CONSTRAINT chk_ret_exc_status CHECK (
    resolution_status IN ('open', 'resolved_mapped', 'reopened', 'cancelled')
  ),
  CONSTRAINT chk_ret_exc_action CHECK (
    resolution_action IS NULL OR resolution_action IN ('map_sku', 'accept_overage', 'reopen', 'cancel')
  ),
  CONSTRAINT chk_return_exc_non_self CHECK (
    resolved_by IS NULL OR resolved_by <> reported_by
  ),
  CONSTRAINT chk_ret_exc_resolved CHECK (
    resolution_status = 'open'
    OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL
        AND resolution_notes IS NOT NULL AND LENGTH(TRIM(resolution_notes)) > 0
        AND resolution_action IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_return_exc_wh_status
  ON return_exceptions(warehouse_id, resolution_status, created_at);

CREATE INDEX IF NOT EXISTS idx_return_exc_rma
  ON return_exceptions(rma_id, created_at);

-- 7. Immutability Triggers
CREATE OR REPLACE FUNCTION prevent_terminal_rma_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('dispositioned', 'cancelled') THEN
    RAISE EXCEPTION 'Terminal RMA requests (dispositioned, cancelled) are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_rma_requests_terminal_immutable ON rma_requests;
CREATE TRIGGER trg_rma_requests_terminal_immutable
BEFORE UPDATE OR DELETE ON rma_requests
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_rma_mutation();

CREATE OR REPLACE FUNCTION prevent_return_receipt_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Return receipt records are strictly append-only and immutable.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_return_receipts_immutable ON return_receipts;
CREATE TRIGGER trg_return_receipts_immutable
BEFORE UPDATE OR DELETE ON return_receipts
FOR EACH ROW EXECUTE FUNCTION prevent_return_receipt_mutation();

CREATE OR REPLACE FUNCTION prevent_terminal_return_inspection_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status = 'dispositioned' THEN
    RAISE EXCEPTION 'Dispositioned return inspection records are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_return_inspections_terminal_immutable ON return_inspections;
CREATE TRIGGER trg_return_inspections_terminal_immutable
BEFORE UPDATE OR DELETE ON return_inspections
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_return_inspection_mutation();
