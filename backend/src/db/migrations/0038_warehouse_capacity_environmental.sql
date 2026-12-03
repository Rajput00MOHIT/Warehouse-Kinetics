-- Task #45 (Backlog 06 · R02, DM-01, DM-05, DM-17): Warehouse Capacity & Environmental Rules

ALTER TABLE zones
  ADD COLUMN IF NOT EXISTS env_temp_min_c NUMERIC(8, 2) NULL,
  ADD COLUMN IF NOT EXISTS env_temp_max_c NUMERIC(8, 2) NULL,
  ADD COLUMN IF NOT EXISTS env_target_temp_c NUMERIC(8, 2) NULL,
  ADD COLUMN IF NOT EXISTS env_humidity_min_pct NUMERIC(5, 2) NULL CHECK (env_humidity_min_pct IS NULL OR (env_humidity_min_pct >= 0 AND env_humidity_min_pct <= 100)),
  ADD COLUMN IF NOT EXISTS env_humidity_max_pct NUMERIC(5, 2) NULL CHECK (env_humidity_max_pct IS NULL OR (env_humidity_max_pct >= 0 AND env_humidity_max_pct <= 100)),
  ADD COLUMN IF NOT EXISTS is_food_grade BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_secure_storage BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS allowed_segregation_groups JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE zones
  DROP CONSTRAINT IF EXISTS chk_zones_env_temp_range;
ALTER TABLE zones
  ADD CONSTRAINT chk_zones_env_temp_range CHECK (
    env_temp_min_c IS NULL OR env_temp_max_c IS NULL OR env_temp_min_c <= env_temp_max_c
  );

ALTER TABLE zones
  DROP CONSTRAINT IF EXISTS chk_zones_env_humidity_range;
ALTER TABLE zones
  ADD CONSTRAINT chk_zones_env_humidity_range CHECK (
    env_humidity_min_pct IS NULL OR env_humidity_max_pct IS NULL OR env_humidity_min_pct <= env_humidity_max_pct
  );

ALTER TABLE locations
  ADD COLUMN IF NOT EXISTS usable_capacity_pct NUMERIC(5, 2) NOT NULL DEFAULT 100.00 CHECK (usable_capacity_pct > 0 AND usable_capacity_pct <= 100),
  ADD COLUMN IF NOT EXISTS max_pallets INTEGER NULL CHECK (max_pallets IS NULL OR max_pallets >= 1),
  ADD COLUMN IF NOT EXISTS max_cases INTEGER NULL CHECK (max_cases IS NULL OR max_cases >= 1),
  ADD COLUMN IF NOT EXISTS max_stack_height_cm NUMERIC(10, 2) NULL CHECK (max_stack_height_cm IS NULL OR max_stack_height_cm > 0),
  ADD COLUMN IF NOT EXISTS max_stack_layers INTEGER NULL CHECK (max_stack_layers IS NULL OR max_stack_layers >= 1),
  ADD COLUMN IF NOT EXISTS is_mixed_sku_allowed BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS env_temp_min_c NUMERIC(8, 2) NULL,
  ADD COLUMN IF NOT EXISTS env_temp_max_c NUMERIC(8, 2) NULL,
  ADD COLUMN IF NOT EXISTS env_target_temp_c NUMERIC(8, 2) NULL,
  ADD COLUMN IF NOT EXISTS env_humidity_min_pct NUMERIC(5, 2) NULL CHECK (env_humidity_min_pct IS NULL OR (env_humidity_min_pct >= 0 AND env_humidity_min_pct <= 100)),
  ADD COLUMN IF NOT EXISTS env_humidity_max_pct NUMERIC(5, 2) NULL CHECK (env_humidity_max_pct IS NULL OR (env_humidity_max_pct >= 0 AND env_humidity_max_pct <= 100)),
  ADD COLUMN IF NOT EXISTS is_food_grade BOOLEAN NULL,
  ADD COLUMN IF NOT EXISTS is_secure_storage BOOLEAN NULL,
  ADD COLUMN IF NOT EXISTS allowed_segregation_groups JSONB NULL;

ALTER TABLE locations
  DROP CONSTRAINT IF EXISTS chk_locations_env_temp_range;
ALTER TABLE locations
  ADD CONSTRAINT chk_locations_env_temp_range CHECK (
    env_temp_min_c IS NULL OR env_temp_max_c IS NULL OR env_temp_min_c <= env_temp_max_c
  );

CREATE TABLE IF NOT EXISTS environmental_readings (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  zone_id UUID NULL REFERENCES zones(id),
  location_id UUID NULL REFERENCES locations(id),
  source_system VARCHAR(60) NOT NULL DEFAULT 'manual',
  device_id VARCHAR(120) NULL,
  recorded_temp_c NUMERIC(8, 2) NULL,
  recorded_humidity_pct NUMERIC(5, 2) NULL CHECK (recorded_humidity_pct IS NULL OR (recorded_humidity_pct >= 0 AND recorded_humidity_pct <= 100)),
  reading_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_env_reading_target CHECK (zone_id IS NOT NULL OR location_id IS NOT NULL),
  CONSTRAINT chk_env_reading_value CHECK (recorded_temp_c IS NOT NULL OR recorded_humidity_pct IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_env_readings_wh_time
  ON environmental_readings (warehouse_id, reading_at DESC);

CREATE TABLE IF NOT EXISTS environmental_violations (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  zone_id UUID NULL REFERENCES zones(id),
  location_id UUID NULL REFERENCES locations(id),
  reading_id UUID NOT NULL REFERENCES environmental_readings(id) ON DELETE CASCADE,
  violation_type VARCHAR(40) NOT NULL CHECK (
    violation_type IN ('temperature_high', 'temperature_low', 'humidity_high', 'humidity_low')
  ),
  measured_value NUMERIC(8, 2) NOT NULL,
  threshold_min NUMERIC(8, 2) NULL,
  threshold_max NUMERIC(8, 2) NULL,
  affected_sku_count INTEGER NOT NULL DEFAULT 0,
  affected_qty_base NUMERIC(14, 4) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'acknowledged', 'investigating', 'resolved', 'closed')
  ),
  acknowledged_by UUID NULL REFERENCES users(id),
  acknowledged_at TIMESTAMPTZ NULL,
  resolved_by UUID NULL REFERENCES users(id),
  resolved_at TIMESTAMPTZ NULL,
  resolution_notes TEXT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_env_violations_wh_status
  ON environmental_violations (warehouse_id, status, created_at DESC);
