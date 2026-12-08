-- WH-01 Master Remediation Migration
-- 1. Optional external GLN (GS1 13-digit), description, and contact metadata on warehouses
ALTER TABLE warehouses
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS gln VARCHAR(13),
  ADD COLUMN IF NOT EXISTS contact_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS contact_email VARCHAR(160),
  ADD COLUMN IF NOT EXISTS contact_phone VARCHAR(40);

CREATE UNIQUE INDEX IF NOT EXISTS uq_warehouses_gln
  ON warehouses (gln)
  WHERE gln IS NOT NULL;

-- 2. Optional zone_group, operational_purpose, and description on zones
ALTER TABLE zones
  ADD COLUMN IF NOT EXISTS zone_group VARCHAR(48),
  ADD COLUMN IF NOT EXISTS operational_purpose VARCHAR(48),
  ADD COLUMN IF NOT EXISTS description TEXT;

CREATE INDEX IF NOT EXISTS idx_zones_wh_group
  ON zones (warehouse_id, zone_group)
  WHERE zone_group IS NOT NULL;

-- 3. Optional building_code, floor_code, and external GLN on locations
ALTER TABLE locations
  ADD COLUMN IF NOT EXISTS building_code VARCHAR(32),
  ADD COLUMN IF NOT EXISTS floor_code VARCHAR(32),
  ADD COLUMN IF NOT EXISTS gln VARCHAR(13);

CREATE UNIQUE INDEX IF NOT EXISTS uq_locations_wh_gln
  ON locations (warehouse_id, gln)
  WHERE gln IS NOT NULL;

-- Reversibility reference:
-- DROP INDEX IF EXISTS uq_locations_wh_gln;
-- ALTER TABLE locations DROP COLUMN IF EXISTS gln, DROP COLUMN IF EXISTS floor_code, DROP COLUMN IF EXISTS building_code;
-- DROP INDEX IF EXISTS idx_zones_wh_group;
-- ALTER TABLE zones DROP COLUMN IF EXISTS description, DROP COLUMN IF EXISTS operational_purpose, DROP COLUMN IF EXISTS zone_group;
-- DROP INDEX IF EXISTS uq_warehouses_gln;
-- ALTER TABLE warehouses DROP COLUMN IF EXISTS contact_phone, DROP COLUMN IF EXISTS contact_email, DROP COLUMN IF EXISTS contact_name, DROP COLUMN IF EXISTS gln, DROP COLUMN IF EXISTS description;
