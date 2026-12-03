-- WH-01: Warehouse & Location Setup
-- Target: PostgreSQL 16+

CREATE TABLE IF NOT EXISTS warehouses (
  id UUID PRIMARY KEY,
  code VARCHAR(48) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  warehouse_type VARCHAR(40) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  working_days JSONB NOT NULL,
  shifts JSONB NOT NULL DEFAULT '[]'::jsonb,
  address_line1 VARCHAR(200) NOT NULL,
  address_line2 VARCHAR(200),
  city VARCHAR(80) NOT NULL,
  state VARCHAR(80) NOT NULL,
  postal_code VARCHAR(20) NOT NULL,
  country VARCHAR(2) NOT NULL DEFAULT 'IN',
  dock_count INTEGER NOT NULL DEFAULT 0 CHECK (dock_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_warehouses_status CHECK (status IN ('draft', 'active', 'maintenance', 'inactive'))
);

CREATE TABLE IF NOT EXISTS zones (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  code VARCHAR(48) NOT NULL,
  name VARCHAR(120) NOT NULL,
  environment_type VARCHAR(32) NOT NULL DEFAULT 'ambient',
  hazard_class VARCHAR(32) NOT NULL DEFAULT 'non_hazardous',
  client_allocation_mode VARCHAR(16) NOT NULL DEFAULT 'shared',
  default_client_id VARCHAR(64),
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  block_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_zones_warehouse_code UNIQUE (warehouse_id, code),
  CONSTRAINT uq_zones_warehouse_id UNIQUE (warehouse_id, id),
  CONSTRAINT chk_zones_status CHECK (status IN ('active', 'blocked', 'inactive')),
  CONSTRAINT chk_zones_client_mode CHECK (
    (client_allocation_mode = 'dedicated' AND default_client_id IS NOT NULL)
    OR (client_allocation_mode = 'shared' AND default_client_id IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS locations (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  zone_id UUID NOT NULL,
  parent_location_id UUID,
  location_code VARCHAR(64) NOT NULL,
  barcode_value VARCHAR(128) NOT NULL,
  qr_payload VARCHAR(256) NOT NULL,
  level_type VARCHAR(24) NOT NULL,
  location_type VARCHAR(24) NOT NULL DEFAULT 'storage',
  is_leaf_storable BOOLEAN NOT NULL DEFAULT true,
  is_putaway_eligible BOOLEAN NOT NULL DEFAULT true,
  is_picking_eligible BOOLEAN NOT NULL DEFAULT true,
  is_replenishment_eligible BOOLEAN NOT NULL DEFAULT true,
  is_receiving_eligible BOOLEAN NOT NULL DEFAULT false,
  is_dispatch_eligible BOOLEAN NOT NULL DEFAULT false,
  capacity_enforcement VARCHAR(16) NOT NULL DEFAULT 'advisory',
  max_weight NUMERIC(12, 3),
  weight_unit VARCHAR(8),
  max_volume NUMERIC(12, 4),
  volume_unit VARCHAR(8),
  max_units INTEGER,
  unit_of_measure VARCHAR(16),
  length_val NUMERIC(10, 2),
  width_val NUMERIC(10, 2),
  height_val NUMERIC(10, 2),
  dimension_unit VARCHAR(8),
  client_allocation_override VARCHAR(16) NOT NULL DEFAULT 'inherit',
  override_client_id VARCHAR(64),
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  block_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_locations_zone_warehouse FOREIGN KEY (warehouse_id, zone_id) REFERENCES zones(warehouse_id, id) ON DELETE RESTRICT,
  CONSTRAINT uq_locations_wh_zone_id UNIQUE (warehouse_id, zone_id, id),
  CONSTRAINT fk_locations_parent_same_wh_zone FOREIGN KEY (warehouse_id, zone_id, parent_location_id) REFERENCES locations(warehouse_id, zone_id, id) ON DELETE RESTRICT,
  CONSTRAINT uq_locations_wh_code UNIQUE (warehouse_id, location_code),
  CONSTRAINT uq_locations_wh_barcode UNIQUE (warehouse_id, barcode_value),
  CONSTRAINT chk_locations_not_self_parent CHECK (parent_location_id IS NULL OR parent_location_id <> id),
  CONSTRAINT chk_locations_structural_not_storable CHECK (
    (level_type IN ('zone_area', 'aisle', 'rack', 'shelf') AND is_leaf_storable = false)
    OR (level_type IN ('bin', 'floor_bay', 'dock', 'staging_bay') AND is_leaf_storable = true)
  ),
  CONSTRAINT chk_locations_status CHECK (status IN ('active', 'blocked', 'inactive')),
  CONSTRAINT chk_locations_capacity_positive CHECK (
    (max_weight IS NULL OR max_weight > 0)
    AND (max_volume IS NULL OR max_volume > 0)
    AND (max_units IS NULL OR max_units > 0)
    AND (length_val IS NULL OR length_val > 0)
    AND (width_val IS NULL OR width_val > 0)
    AND (height_val IS NULL OR height_val > 0)
  ),
  CONSTRAINT chk_locations_capacity_units CHECK (
    (max_weight IS NULL OR weight_unit IS NOT NULL)
    AND (max_volume IS NULL OR volume_unit IS NOT NULL)
    AND (max_units IS NULL OR unit_of_measure IS NOT NULL)
  ),
  CONSTRAINT chk_locations_dimensions_complete CHECK (
    (length_val IS NULL AND width_val IS NULL AND height_val IS NULL AND dimension_unit IS NULL)
    OR (length_val IS NOT NULL AND width_val IS NOT NULL AND height_val IS NOT NULL AND dimension_unit IS NOT NULL)
  ),
  CONSTRAINT chk_locations_client_override CHECK (
    (client_allocation_override = 'dedicated' AND override_client_id IS NOT NULL)
    OR (client_allocation_override IN ('inherit', 'shared') AND override_client_id IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY,
  entity_type VARCHAR(32) NOT NULL,
  entity_id UUID NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  action VARCHAR(48) NOT NULL,
  actor_id VARCHAR(64) NOT NULL,
  actor_role VARCHAR(48) NOT NULL,
  source_system VARCHAR(48) NOT NULL DEFAULT 'web_api',
  request_id VARCHAR(128) NOT NULL,
  previous_value JSONB,
  new_value JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_zones_warehouse ON zones(warehouse_id);
CREATE INDEX IF NOT EXISTS idx_locations_wh_zone ON locations(warehouse_id, zone_id);
CREATE INDEX IF NOT EXISTS idx_locations_parent ON locations(parent_location_id);
CREATE INDEX IF NOT EXISTS idx_locations_type_status ON locations(warehouse_id, location_type, status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_wh_created ON audit_logs(warehouse_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
