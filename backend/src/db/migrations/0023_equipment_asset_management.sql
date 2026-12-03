-- WMS-EQUIP01: Equipment & Asset Management
-- Target: PostgreSQL 16+

-- 1. Equipment Registry
CREATE TABLE IF NOT EXISTS equipment (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  asset_tag VARCHAR(48) NOT NULL,
  name VARCHAR(128) NOT NULL,
  category VARCHAR(32) NOT NULL CHECK (category IN (
    'forklift',
    'reach_truck',
    'pallet_jack',
    'order_picker',
    'rf_scanner',
    'scale',
    'cart_trolley',
    'packaging_station',
    'other_mhe'
  )),
  status VARCHAR(32) NOT NULL DEFAULT 'available' CHECK (status IN (
    'available',
    'assigned',
    'in_use',
    'under_maintenance',
    'damaged',
    'decommissioned'
  )),
  condition VARCHAR(32) NOT NULL DEFAULT 'good' CHECK (condition IN (
    'excellent',
    'good',
    'fair',
    'poor',
    'critical'
  )),
  serial_number VARCHAR(64),
  model_number VARCHAR(64),
  manufacturer VARCHAR(64),
  assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  assigned_zone_id UUID REFERENCES zones(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ,
  purchase_date DATE,
  warranty_expiry_date DATE,
  operating_hours NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (operating_hours >= 0),
  battery_charge_percent INTEGER CHECK (battery_charge_percent IS NULL OR (battery_charge_percent >= 0 AND battery_charge_percent <= 100)),
  last_inspection_at TIMESTAMPTZ,
  next_inspection_due DATE,
  last_maintenance_at TIMESTAMPTZ,
  next_maintenance_due DATE,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_equipment_warehouse_tag UNIQUE (warehouse_id, asset_tag)
);

CREATE INDEX IF NOT EXISTS idx_equipment_wh_cat_status ON equipment(warehouse_id, category, status);
CREATE INDEX IF NOT EXISTS idx_equipment_asset_tag ON equipment(asset_tag);
CREATE INDEX IF NOT EXISTS idx_equipment_assigned_user ON equipment(assigned_user_id);
CREATE INDEX IF NOT EXISTS idx_equipment_assigned_zone ON equipment(assigned_zone_id);

-- 2. Equipment Assignment & Checkout History
CREATE TABLE IF NOT EXISTS equipment_assignments (
  id UUID PRIMARY KEY,
  equipment_id UUID NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shift_schedule_id UUID REFERENCES shift_schedules(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  returned_at TIMESTAMPTZ,
  status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'returned', 'cancelled')),
  checkout_operating_hours NUMERIC(10, 2),
  checkin_operating_hours NUMERIC(10, 2),
  checkout_condition VARCHAR(32) NOT NULL DEFAULT 'good' CHECK (checkout_condition IN ('excellent', 'good', 'fair', 'poor', 'critical')),
  checkin_condition VARCHAR(32) CHECK (checkin_condition IS NULL OR checkin_condition IN ('excellent', 'good', 'fair', 'poor', 'critical')),
  checkout_notes TEXT,
  checkin_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_equipment_assignments_eq_status ON equipment_assignments(equipment_id, status);
CREATE INDEX IF NOT EXISTS idx_equipment_assignments_user ON equipment_assignments(warehouse_id, user_id, status);

-- 3. Pre-Shift & Safety Inspections
CREATE TABLE IF NOT EXISTS equipment_inspections (
  id UUID PRIMARY KEY,
  equipment_id UUID NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  inspector_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  inspection_type VARCHAR(32) NOT NULL DEFAULT 'pre_shift' CHECK (inspection_type IN (
    'pre_shift',
    'post_shift',
    'routine_safety',
    'post_repair'
  )),
  result VARCHAR(32) NOT NULL DEFAULT 'pass' CHECK (result IN ('pass', 'conditional_pass', 'fail')),
  checklist JSONB NOT NULL DEFAULT '{}'::jsonb,
  odometer_hours NUMERIC(10, 2),
  defects_reported TEXT,
  supervisor_reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  supervisor_reviewed_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_equipment_inspections_eq ON equipment_inspections(equipment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_equipment_inspections_wh_res ON equipment_inspections(warehouse_id, result);

-- 4. Maintenance, Repair & Breakdown Tracking
CREATE TABLE IF NOT EXISTS equipment_maintenance_logs (
  id UUID PRIMARY KEY,
  equipment_id UUID NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  type VARCHAR(32) NOT NULL DEFAULT 'preventive' CHECK (type IN (
    'preventive',
    'breakdown',
    'corrective',
    'inspection_repair'
  )),
  status VARCHAR(32) NOT NULL DEFAULT 'scheduled' CHECK (status IN (
    'scheduled',
    'in_progress',
    'completed',
    'cancelled'
  )),
  priority VARCHAR(32) NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  title VARCHAR(128) NOT NULL,
  description TEXT,
  reported_by UUID REFERENCES users(id) ON DELETE SET NULL,
  technician_name VARCHAR(64),
  vendor_name VARCHAR(64),
  scheduled_date DATE,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cost NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  parts_replaced TEXT,
  downtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (downtime_minutes >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_equipment_maint_eq_status ON equipment_maintenance_logs(equipment_id, status);
CREATE INDEX IF NOT EXISTS idx_equipment_maint_wh_type ON equipment_maintenance_logs(warehouse_id, type, status);
