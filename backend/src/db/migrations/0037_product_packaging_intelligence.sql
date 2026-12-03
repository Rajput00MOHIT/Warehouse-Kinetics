-- Task #44 (Backlog 05 · R01, DM-02): Product & Packaging Intelligence
-- Additive extensions to WH-03 products, product_barcodes, and multi-level product_packaging_levels.

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS brand VARCHAR(120) NULL,
  ADD COLUMN IF NOT EXISTS product_type VARCHAR(30) NOT NULL DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS parent_product_id UUID NULL REFERENCES products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS variant_attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS external_identifiers JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS net_weight_kg NUMERIC(12, 4) NULL CHECK (net_weight_kg IS NULL OR net_weight_kg > 0),
  ADD COLUMN IF NOT EXISTS gross_weight_kg NUMERIC(12, 4) NULL CHECK (gross_weight_kg IS NULL OR gross_weight_kg > 0),
  ADD COLUMN IF NOT EXISTS crush_resistance_kg NUMERIC(12, 4) NULL CHECK (crush_resistance_kg IS NULL OR crush_resistance_kg > 0),
  ADD COLUMN IF NOT EXISTS is_nestable BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_heavy BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_oversized BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS keep_upright BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS do_not_stack BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS max_stack_layers INTEGER NULL CHECK (max_stack_layers IS NULL OR max_stack_layers >= 1),
  ADD COLUMN IF NOT EXISTS is_liquid BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_leak_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_temperature_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_moisture_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_light_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_high_value BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_restricted_handling BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS storage_temp_min_c NUMERIC(8, 2) NULL,
  ADD COLUMN IF NOT EXISTS storage_temp_max_c NUMERIC(8, 2) NULL,
  ADD COLUMN IF NOT EXISTS humidity_min_pct NUMERIC(5, 2) NULL CHECK (humidity_min_pct IS NULL OR (humidity_min_pct >= 0 AND humidity_min_pct <= 100)),
  ADD COLUMN IF NOT EXISTS humidity_max_pct NUMERIC(5, 2) NULL CHECK (humidity_max_pct IS NULL OR (humidity_max_pct >= 0 AND humidity_max_pct <= 100)),
  ADD COLUMN IF NOT EXISTS is_food_grade BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS requires_secure_storage BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS segregation_group VARCHAR(64) NULL;

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS chk_products_type;
ALTER TABLE products
  ADD CONSTRAINT chk_products_type CHECK (product_type IN ('standard', 'variant', 'kit', 'catch_weight'));

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS chk_products_temp_range;
ALTER TABLE products
  ADD CONSTRAINT chk_products_temp_range CHECK (
    storage_temp_min_c IS NULL OR storage_temp_max_c IS NULL OR storage_temp_min_c <= storage_temp_max_c
  );

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS chk_products_humidity_range;
ALTER TABLE products
  ADD CONSTRAINT chk_products_humidity_range CHECK (
    humidity_min_pct IS NULL OR humidity_max_pct IS NULL OR humidity_min_pct <= humidity_max_pct
  );

ALTER TABLE product_barcodes
  DROP CONSTRAINT IF EXISTS chk_product_barcodes_type;
ALTER TABLE product_barcodes
  ADD CONSTRAINT chk_product_barcodes_type CHECK (
    barcode_type IN ('EAN13', 'UPC', 'GTIN14', 'CODE128', 'INTERNAL', 'ISBN', 'SSCC')
  );

CREATE TABLE IF NOT EXISTS product_packaging_levels (
  id UUID PRIMARY KEY,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id),
  packaging_level VARCHAR(30) NOT NULL CHECK (
    packaging_level IN ('each', 'inner_pack', 'bundle', 'case', 'master_carton', 'pallet', 'container')
  ),
  parent_packaging_id UUID NULL REFERENCES product_packaging_levels(id) ON DELETE RESTRICT,
  child_qty NUMERIC(14, 4) NOT NULL CHECK (child_qty > 0),
  total_base_qty NUMERIC(14, 4) NOT NULL CHECK (total_base_qty > 0),
  ti_per_layer INTEGER NULL CHECK (ti_per_layer IS NULL OR ti_per_layer >= 1),
  hi_layers INTEGER NULL CHECK (hi_layers IS NULL OR hi_layers >= 1),
  length_cm NUMERIC(10, 2) NULL CHECK (length_cm IS NULL OR length_cm > 0),
  width_cm NUMERIC(10, 2) NULL CHECK (width_cm IS NULL OR width_cm > 0),
  height_cm NUMERIC(10, 2) NULL CHECK (height_cm IS NULL OR height_cm > 0),
  weight_kg NUMERIC(12, 4) NULL CHECK (weight_kg IS NULL OR weight_kg > 0),
  packaging_material VARCHAR(80) NULL,
  barcode_value VARCHAR(128) NULL,
  is_stackable BOOLEAN NOT NULL DEFAULT TRUE,
  keep_upright BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_packaging_levels_product
  ON product_packaging_levels (product_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_packaging_levels_barcode
  ON product_packaging_levels (client_id, barcode_value)
  WHERE barcode_value IS NOT NULL AND status = 'active';
