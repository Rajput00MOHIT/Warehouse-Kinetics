-- Task #46 (Backlog 07 · R03, DM-04): Inbound Palletization, Container Unloading & Quality Control

CREATE TABLE IF NOT EXISTS inbound_containers (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  container_number VARCHAR(64) NOT NULL,
  container_type VARCHAR(40) NOT NULL DEFAULT '40ft',
  carrier_ref VARCHAR(120) NULL,
  seal_number VARCHAR(64) NULL,
  seal_verified BOOLEAN NOT NULL DEFAULT FALSE,
  seal_discrepancy_notes TEXT NULL,
  gate_pass_id UUID NULL REFERENCES gate_passes(id) ON DELETE SET NULL,
  dock_location_id UUID NULL REFERENCES locations(id) ON DELETE SET NULL,
  unloading_priority VARCHAR(20) NOT NULL DEFAULT 'normal' CHECK (
    unloading_priority IN ('normal', 'high', 'urgent')
  ),
  container_condition VARCHAR(40) NOT NULL DEFAULT 'good' CHECK (
    container_condition IN ('good', 'damaged', 'wet', 'broken_seal', 'temperature_excursion')
  ),
  status VARCHAR(32) NOT NULL DEFAULT 'expected' CHECK (
    status IN (
      'expected', 'arrived', 'gate_verified', 'dock_assigned',
      'ready_for_unloading', 'unloading_in_progress', 'partially_unloaded',
      'unloaded', 'inspection_pending', 'reconciled', 'closed', 'cancelled', 'exception'
    )
  ),
  expected_arrival_at TIMESTAMPTZ NULL,
  arrived_at TIMESTAMPTZ NULL,
  unloading_started_at TIMESTAMPTZ NULL,
  unloaded_at TIMESTAMPTZ NULL,
  assigned_operator_id UUID NULL REFERENCES users(id),
  notes TEXT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inbound_containers_active_num
  ON inbound_containers (warehouse_id, container_number)
  WHERE status NOT IN ('closed', 'cancelled');

CREATE INDEX IF NOT EXISTS idx_inbound_containers_wh_status
  ON inbound_containers (warehouse_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS inbound_container_orders (
  id UUID PRIMARY KEY,
  container_id UUID NOT NULL REFERENCES inbound_containers(id) ON DELETE CASCADE,
  inbound_order_id UUID NOT NULL REFERENCES inbound_orders(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (container_id, inbound_order_id)
);

CREATE TABLE IF NOT EXISTS inbound_pallets (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  container_id UUID NULL REFERENCES inbound_containers(id) ON DELETE SET NULL,
  receipt_id UUID NULL REFERENCES receipts(id) ON DELETE SET NULL,
  pallet_number VARCHAR(64) NOT NULL,
  sscc_code VARCHAR(64) NULL,
  is_mixed_sku_allowed BOOLEAN NOT NULL DEFAULT TRUE,
  pallet_condition VARCHAR(30) NOT NULL DEFAULT 'good' CHECK (
    pallet_condition IN ('good', 'damaged', 'wet', 'repack_required')
  ),
  gross_weight_kg NUMERIC(12, 4) NULL CHECK (gross_weight_kg IS NULL OR gross_weight_kg > 0),
  tare_weight_kg NUMERIC(12, 4) NULL CHECK (tare_weight_kg IS NULL OR tare_weight_kg >= 0),
  length_cm NUMERIC(10, 2) NULL CHECK (length_cm IS NULL OR length_cm > 0),
  width_cm NUMERIC(10, 2) NULL CHECK (width_cm IS NULL OR width_cm > 0),
  height_cm NUMERIC(10, 2) NULL CHECK (height_cm IS NULL OR height_cm > 0),
  staging_location_id UUID NULL REFERENCES locations(id) ON DELETE SET NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'closed', 'staged', 'putaway_handed_off', 'cancelled')
  ),
  closed_by UUID NULL REFERENCES users(id),
  closed_at TIMESTAMPTZ NULL,
  reopen_reason TEXT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (warehouse_id, pallet_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inbound_pallets_sscc
  ON inbound_pallets (warehouse_id, sscc_code)
  WHERE sscc_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inbound_pallets_wh_status
  ON inbound_pallets (warehouse_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS inbound_pallet_items (
  id UUID PRIMARY KEY,
  pallet_id UUID NOT NULL REFERENCES inbound_pallets(id) ON DELETE CASCADE,
  receipt_line_id UUID NULL REFERENCES receipt_lines(id) ON DELETE SET NULL,
  product_id UUID NOT NULL REFERENCES products(id),
  packaging_level VARCHAR(30) NOT NULL DEFAULT 'each',
  qty_base NUMERIC(14, 4) NOT NULL CHECK (qty_base > 0),
  batch_number VARCHAR(100) NULL,
  expiry_date DATE NULL,
  serial_number VARCHAR(120) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inbound_pallet_items_pallet
  ON inbound_pallet_items (pallet_id);

CREATE TABLE IF NOT EXISTS inbound_qc_inspections (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  container_id UUID NULL REFERENCES inbound_containers(id) ON DELETE SET NULL,
  receipt_id UUID NULL REFERENCES receipts(id) ON DELETE SET NULL,
  receipt_line_id UUID NULL REFERENCES receipt_lines(id) ON DELETE SET NULL,
  pallet_id UUID NULL REFERENCES inbound_pallets(id) ON DELETE SET NULL,
  product_id UUID NOT NULL REFERENCES products(id),
  inspection_type VARCHAR(40) NOT NULL CHECK (
    inspection_type IN (
      'visual', 'packaging', 'quantity', 'barcode_identity',
      'physical_condition', 'lot_batch', 'expiry', 'temperature',
      'product_spec', 'documentation'
    )
  ),
  expected_value VARCHAR(255) NULL,
  observed_value VARCHAR(255) NULL,
  inspected_qty_base NUMERIC(14, 4) NOT NULL CHECK (inspected_qty_base >= 0),
  accepted_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (accepted_qty_base >= 0),
  rejected_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (rejected_qty_base >= 0),
  quarantined_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (quarantined_qty_base >= 0),
  outcome VARCHAR(40) NOT NULL CHECK (
    outcome IN (
      'accepted', 'accepted_with_warning', 'rejected',
      'partially_accepted', 'quarantined', 'awaiting_further_inspection'
    )
  ),
  reason_code VARCHAR(80) NULL,
  notes TEXT NULL,
  evidence_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  inspector_id UUID NOT NULL REFERENCES users(id),
  approved_by UUID NULL REFERENCES users(id),
  approved_at TIMESTAMPTZ NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'completed' CHECK (
    status IN ('pending', 'completed', 'approved', 'rejected')
  ),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inbound_qc_wh_status
  ON inbound_qc_inspections (warehouse_id, status, created_at DESC);
