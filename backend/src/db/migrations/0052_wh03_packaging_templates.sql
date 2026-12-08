-- WH-03 Step 1: Reusable Packaging UOM Templates (Global & Client-Scoped)
-- Note: Reuses existing product_barcodes table (which already supports INTERNAL, EAN13, UPC, GTIN14, CODE128, ISBN, SSCC).
-- Does not modify any existing products, product_uoms, or product_barcodes records.

CREATE TABLE IF NOT EXISTS packaging_templates (
  id UUID PRIMARY KEY,
  scope VARCHAR(16) NOT NULL CHECK (scope IN ('global', 'client')),
  client_id UUID REFERENCES clients(id) ON DELETE CASCADE,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(240),
  uom_code VARCHAR(24) NOT NULL CHECK (uom_code IN ('inner_pack', 'carton', 'pallet')),
  base_quantity_multiplier NUMERIC(14, 4) NOT NULL CHECK (
    base_quantity_multiplier > 0 AND base_quantity_multiplier <= 1000000
  ),
  weight_kg NUMERIC(12, 4) CHECK (weight_kg IS NULL OR weight_kg > 0),
  length_cm NUMERIC(10, 2) CHECK (length_cm IS NULL OR length_cm > 0),
  width_cm NUMERIC(10, 2) CHECK (width_cm IS NULL OR width_cm > 0),
  height_cm NUMERIC(10, 2) CHECK (height_cm IS NULL OR height_cm > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_packaging_templates_scope CHECK (
    (scope = 'global' AND client_id IS NULL)
    OR (scope = 'client' AND client_id IS NOT NULL)
  ),
  CONSTRAINT chk_packaging_templates_dims_complete CHECK (
    (length_cm IS NULL AND width_cm IS NULL AND height_cm IS NULL)
    OR (length_cm IS NOT NULL AND width_cm IS NOT NULL AND height_cm IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_packaging_templates_global_name
  ON packaging_templates (LOWER(name))
  WHERE client_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_packaging_templates_client_name
  ON packaging_templates (client_id, LOWER(name))
  WHERE client_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_packaging_templates_scope_active
  ON packaging_templates (scope, client_id, is_active);

-- Reversibility reference (manual rollback if needed):
-- DROP INDEX IF EXISTS idx_packaging_templates_scope_active;
-- DROP INDEX IF EXISTS uq_packaging_templates_client_name;
-- DROP INDEX IF EXISTS uq_packaging_templates_global_name;
-- DROP TABLE IF EXISTS packaging_templates;
