-- Task #40 (DM10-01 / DM10-02): Put-Wall Consolidation & 3D Volumetric Cartonization
-- Target: PostgreSQL 16+

-- 0. Additive 3D packing attributes on products (safe defaults for existing SKUs)
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS is_fragile BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_stackable BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_rotation BOOLEAN NOT NULL DEFAULT true;

-- 1. Put-Walls
CREATE TABLE IF NOT EXISTS put_walls (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  wall_code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  zone_id UUID REFERENCES zones(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  total_compartments INT NOT NULL CHECK (total_compartments > 0 AND total_compartments <= 200),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_put_wall_wh_code UNIQUE (warehouse_id, wall_code),
  CONSTRAINT chk_put_wall_status CHECK (status IN ('active', 'inactive', 'maintenance'))
);

-- 2. Put-Wall Compartments
CREATE TABLE IF NOT EXISTS put_wall_compartments (
  id UUID PRIMARY KEY,
  put_wall_id UUID NOT NULL REFERENCES put_walls(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  compartment_code VARCHAR(32) NOT NULL,
  barcode_value VARCHAR(64) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'available',
  current_wave_id UUID REFERENCES pick_waves(id) ON DELETE SET NULL,
  current_order_id UUID REFERENCES outbound_orders(id) ON DELETE SET NULL,
  current_client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_pw_comp_code UNIQUE (put_wall_id, compartment_code),
  CONSTRAINT uq_pw_comp_barcode UNIQUE (warehouse_id, barcode_value),
  CONSTRAINT chk_pw_comp_status CHECK (
    status IN ('available', 'assigned', 'consolidating', 'consolidated', 'exception_hold')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pw_comp_active_order
  ON put_wall_compartments(current_order_id)
  WHERE current_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pw_comp_wall_status
  ON put_wall_compartments(put_wall_id, status, compartment_code);

-- 3. Put-Wall Expected & Placed Items (References pick_task_lines without duplicating inventory)
CREATE TABLE IF NOT EXISTS put_wall_items (
  id UUID PRIMARY KEY,
  compartment_id UUID NOT NULL REFERENCES put_wall_compartments(id) ON DELETE CASCADE,
  put_wall_id UUID NOT NULL REFERENCES put_walls(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  wave_id UUID REFERENCES pick_waves(id) ON DELETE SET NULL,
  order_id UUID NOT NULL REFERENCES outbound_orders(id) ON DELETE RESTRICT,
  order_line_id UUID NOT NULL REFERENCES outbound_order_lines(id) ON DELETE RESTRICT,
  pick_task_line_id UUID NOT NULL REFERENCES pick_task_lines(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  expected_qty_base NUMERIC(14, 4) NOT NULL CHECK (expected_qty_base > 0),
  placed_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (placed_qty_base >= 0 AND placed_qty_base <= expected_qty_base),
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_pw_item_comp_pickline UNIQUE (compartment_id, pick_task_line_id),
  CONSTRAINT chk_pw_item_status CHECK (
    status IN ('pending', 'partial', 'placed', 'exception', 'released')
  )
);

-- 4. Put-Wall Scan & Audit Events
CREATE TABLE IF NOT EXISTS put_wall_scan_events (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  put_wall_id UUID NOT NULL REFERENCES put_walls(id) ON DELETE CASCADE,
  compartment_id UUID NOT NULL REFERENCES put_wall_compartments(id) ON DELETE CASCADE,
  order_id UUID REFERENCES outbound_orders(id) ON DELETE SET NULL,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  pick_task_line_id UUID REFERENCES pick_task_lines(id) ON DELETE SET NULL,
  event_type VARCHAR(32) NOT NULL,
  scanned_barcode VARCHAR(128),
  qty_base NUMERIC(14, 4),
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  idempotency_key VARCHAR(128) UNIQUE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_pw_event_type CHECK (
    event_type IN (
      'assigned', 'scan_placed', 'wrong_compartment', 'over_quantity',
      'unexpected_item', 'shortage_reported', 'damaged_reported',
      'completed', 'released_to_pack'
    )
  )
);

-- 5. Carton Types Catalog (3D Internal Dimensions & Weight Limits)
CREATE TABLE IF NOT EXISTS carton_types (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  carton_code VARCHAR(48) NOT NULL,
  name VARCHAR(120) NOT NULL,
  internal_length_cm NUMERIC(10, 2) NOT NULL CHECK (internal_length_cm > 0),
  internal_width_cm NUMERIC(10, 2) NOT NULL CHECK (internal_width_cm > 0),
  internal_height_cm NUMERIC(10, 2) NOT NULL CHECK (internal_height_cm > 0),
  max_weight_kg NUMERIC(10, 3) NOT NULL CHECK (max_weight_kg > 0),
  tare_weight_kg NUMERIC(10, 3) NOT NULL DEFAULT 0.200 CHECK (tare_weight_kg >= 0),
  buffer_percent NUMERIC(5, 2) NOT NULL DEFAULT 5.00 CHECK (buffer_percent >= 0 AND buffer_percent <= 40),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_carton_type_wh_code UNIQUE (warehouse_id, carton_code)
);

-- 6. 3D Cartonization Plans (Auditability & Accept/Override Decisions)
CREATE TABLE IF NOT EXISTS cartonization_plans (
  id UUID PRIMARY KEY,
  plan_number VARCHAR(64) NOT NULL UNIQUE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  order_id UUID REFERENCES outbound_orders(id) ON DELETE SET NULL,
  pack_task_id UUID REFERENCES pack_tasks(id) ON DELETE SET NULL,
  total_items_count INT NOT NULL DEFAULT 0,
  total_weight_kg NUMERIC(12, 4) NOT NULL DEFAULT 0,
  total_item_volume_cm3 NUMERIC(14, 2) NOT NULL DEFAULT 0,
  recommended_cartons_count INT NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'recommended',
  selected_carton_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  plan_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  rejection_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  override_reason TEXT,
  decided_by UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_carton_plan_status CHECK (status IN ('recommended', 'accepted', 'overridden', 'failed'))
);
