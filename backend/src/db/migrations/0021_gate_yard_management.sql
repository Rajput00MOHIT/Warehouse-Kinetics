-- WMS-GATE01: Gate & Yard Management
-- Target: PostgreSQL 16+

CREATE TABLE IF NOT EXISTS gate_passes (
  id UUID PRIMARY KEY,
  pass_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  direction VARCHAR(20) NOT NULL DEFAULT 'inbound',
  vehicle_number VARCHAR(64) NOT NULL,
  trailer_number VARCHAR(64),
  vehicle_type VARCHAR(32) NOT NULL DEFAULT 'truck',
  carrier_name VARCHAR(120),
  driver_name VARCHAR(120) NOT NULL,
  driver_phone VARCHAR(32),
  driver_license_number VARCHAR(64),
  status VARCHAR(32) NOT NULL DEFAULT 'registered',
  dock_location_id UUID REFERENCES locations(id) ON DELETE RESTRICT,
  yard_slot VARCHAR(48),
  inbound_order_id UUID REFERENCES inbound_orders(id) ON DELETE SET NULL,
  dispatch_load_id UUID REFERENCES dispatch_loads(id) ON DELETE SET NULL,
  purpose_description TEXT,
  security_seal_in VARCHAR(64),
  security_seal_out VARCHAR(64),
  odometer_in INTEGER,
  odometer_out INTEGER,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  checked_in_at TIMESTAMPTZ,
  dock_assigned_at TIMESTAMPTZ,
  dock_arrived_at TIMESTAMPTZ,
  work_completed_at TIMESTAMPTZ,
  checked_out_at TIMESTAMPTZ,
  dwell_time_minutes INTEGER,
  checked_in_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  checked_out_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancel_reason TEXT,
  remarks TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_gate_passes_wh_pass_num UNIQUE (warehouse_id, pass_number),
  CONSTRAINT chk_gate_passes_direction CHECK (
    direction IN ('inbound', 'outbound', 'both', 'internal_transfer')
  ),
  CONSTRAINT chk_gate_passes_vehicle_type CHECK (
    vehicle_type IN ('truck', 'container', 'van', 'trailer', 'other')
  ),
  CONSTRAINT chk_gate_passes_status CHECK (
    status IN ('registered', 'checked_in', 'dock_assigned', 'at_dock', 'work_completed', 'checked_out', 'cancelled')
  ),
  CONSTRAINT chk_gate_passes_checkin CHECK (
    status = 'registered' OR status = 'cancelled' OR checked_in_at IS NOT NULL
  ),
  CONSTRAINT chk_gate_passes_checkout CHECK (
    status <> 'checked_out' OR (checked_out_at IS NOT NULL AND checked_out_by IS NOT NULL)
  ),
  CONSTRAINT chk_gate_passes_cancelled CHECK (
    status <> 'cancelled' OR (cancelled_by IS NOT NULL AND cancel_reason IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS gate_movements (
  id UUID PRIMARY KEY,
  gate_pass_id UUID NOT NULL REFERENCES gate_passes(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  event_type VARCHAR(48) NOT NULL,
  from_status VARCHAR(32) NOT NULL,
  to_status VARCHAR(32) NOT NULL,
  from_location_id UUID,
  to_location_id UUID,
  from_yard_slot VARCHAR(48),
  to_yard_slot VARCHAR(48),
  notes TEXT,
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  actor_role VARCHAR(48),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_gate_movements_event CHECK (
    event_type IN ('registered', 'checked_in', 'dock_assigned', 'dock_arrived', 'work_completed', 'checked_out', 'dock_reassigned', 'cancelled')
  )
);

CREATE INDEX IF NOT EXISTS idx_gate_passes_wh_status ON gate_passes(warehouse_id, status);
CREATE INDEX IF NOT EXISTS idx_gate_passes_vehicle ON gate_passes(vehicle_number);
CREATE INDEX IF NOT EXISTS idx_gate_passes_inbound ON gate_passes(inbound_order_id) WHERE inbound_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gate_passes_dispatch ON gate_passes(dispatch_load_id) WHERE dispatch_load_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gate_passes_dock ON gate_passes(dock_location_id) WHERE dock_location_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gate_passes_created ON gate_passes(warehouse_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gate_movements_pass ON gate_movements(gate_pass_id, created_at ASC);
