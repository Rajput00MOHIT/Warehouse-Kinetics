-- WH-03: Product & Master Data
-- Target: PostgreSQL 16+

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  sku_code VARCHAR(64) NOT NULL,
  client_sku VARCHAR(64),
  name VARCHAR(200) NOT NULL,
  description TEXT,
  category VARCHAR(80),
  base_uom VARCHAR(16) NOT NULL DEFAULT 'unit',
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  environment_type VARCHAR(32) NOT NULL DEFAULT 'ambient',
  hazard_class VARCHAR(32) NOT NULL DEFAULT 'non_hazardous',
  picking_rule VARCHAR(16) NOT NULL DEFAULT 'FIFO',
  track_batch BOOLEAN NOT NULL DEFAULT false,
  track_serial BOOLEAN NOT NULL DEFAULT false,
  track_expiry BOOLEAN NOT NULL DEFAULT false,
  shelf_life_days INTEGER,
  min_remaining_shelf_life_days INTEGER,
  weight_kg NUMERIC(12, 4),
  length_cm NUMERIC(10, 2),
  width_cm NUMERIC(10, 2),
  height_cm NUMERIC(10, 2),
  discontinuation_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_products_client_sku UNIQUE (client_id, sku_code),
  CONSTRAINT uq_products_id_client UNIQUE (id, client_id),
  CONSTRAINT chk_products_base_uom CHECK (base_uom IN ('unit', 'kg', 'litre')),
  CONSTRAINT chk_products_status CHECK (status IN ('draft', 'active', 'discontinued')),
  CONSTRAINT chk_products_env_type CHECK (
    environment_type IN ('ambient', 'chilled', 'frozen', 'climate_controlled')
  ),
  CONSTRAINT chk_products_hazard_class CHECK (
    hazard_class IN ('non_hazardous', 'flammable', 'corrosive', 'fragile', 'high_value')
  ),
  CONSTRAINT chk_products_picking_rule CHECK (picking_rule IN ('FIFO', 'FEFO', 'LIFO')),
  CONSTRAINT chk_products_serial_unit_only CHECK (NOT track_serial OR base_uom = 'unit'),
  CONSTRAINT chk_products_fefo_expiry CHECK (picking_rule <> 'FEFO' OR track_expiry = true),
  CONSTRAINT chk_products_shelf_life_positive CHECK (
    shelf_life_days IS NULL OR (shelf_life_days > 0 AND track_expiry = true)
  ),
  CONSTRAINT chk_products_min_shelf_life CHECK (
    min_remaining_shelf_life_days IS NULL OR (min_remaining_shelf_life_days >= 0 AND track_expiry = true)
  ),
  CONSTRAINT chk_products_shelf_life_bounds CHECK (
    min_remaining_shelf_life_days IS NULL
    OR shelf_life_days IS NULL
    OR min_remaining_shelf_life_days <= shelf_life_days
  ),
  CONSTRAINT chk_products_weight_positive CHECK (weight_kg IS NULL OR weight_kg > 0),
  CONSTRAINT chk_products_dims_positive CHECK (
    (length_cm IS NULL OR length_cm > 0)
    AND (width_cm IS NULL OR width_cm > 0)
    AND (height_cm IS NULL OR height_cm > 0)
  ),
  CONSTRAINT chk_products_dims_complete CHECK (
    (length_cm IS NULL AND width_cm IS NULL AND height_cm IS NULL)
    OR (length_cm IS NOT NULL AND width_cm IS NOT NULL AND height_cm IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS product_uoms (
  id UUID PRIMARY KEY,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  uom_code VARCHAR(24) NOT NULL,
  base_quantity_multiplier NUMERIC(14, 4) NOT NULL,
  weight_kg NUMERIC(12, 4),
  length_cm NUMERIC(10, 2),
  width_cm NUMERIC(10, 2),
  height_cm NUMERIC(10, 2),
  is_base BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_product_uoms_product_code UNIQUE (product_id, uom_code),
  CONSTRAINT chk_product_uoms_code CHECK (
    uom_code IN ('unit', 'kg', 'litre', 'inner_pack', 'carton', 'pallet')
  ),
  CONSTRAINT chk_product_uoms_multiplier CHECK (
    base_quantity_multiplier > 0 AND base_quantity_multiplier <= 1000000
  ),
  CONSTRAINT chk_product_uoms_base_multiplier CHECK (
    NOT is_base OR base_quantity_multiplier = 1
  ),
  CONSTRAINT chk_product_uoms_weight_positive CHECK (weight_kg IS NULL OR weight_kg > 0),
  CONSTRAINT chk_product_uoms_dims_positive CHECK (
    (length_cm IS NULL OR length_cm > 0)
    AND (width_cm IS NULL OR width_cm > 0)
    AND (height_cm IS NULL OR height_cm > 0)
  ),
  CONSTRAINT chk_product_uoms_dims_complete CHECK (
    (length_cm IS NULL AND width_cm IS NULL AND height_cm IS NULL)
    OR (length_cm IS NOT NULL AND width_cm IS NOT NULL AND height_cm IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS product_barcodes (
  id UUID PRIMARY KEY,
  product_id UUID NOT NULL,
  client_id UUID NOT NULL,
  uom_code VARCHAR(24) NOT NULL,
  barcode_value VARCHAR(128) NOT NULL,
  barcode_type VARCHAR(24) NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_product_barcodes_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE CASCADE,
  CONSTRAINT fk_product_barcodes_uom FOREIGN KEY (product_id, uom_code)
    REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT,
  CONSTRAINT uq_product_barcodes_client_value UNIQUE (client_id, barcode_value),
  CONSTRAINT chk_product_barcodes_type CHECK (
    barcode_type IN ('EAN13', 'UPC', 'GTIN14', 'CODE128', 'INTERNAL')
  )
);

CREATE INDEX IF NOT EXISTS idx_products_client_status ON products(client_id, status);
CREATE INDEX IF NOT EXISTS idx_products_env_hazard ON products(environment_type, hazard_class);
CREATE INDEX IF NOT EXISTS idx_product_uoms_product ON product_uoms(product_id);
CREATE INDEX IF NOT EXISTS idx_product_barcodes_value ON product_barcodes(barcode_value);
CREATE INDEX IF NOT EXISTS idx_product_barcodes_product ON product_barcodes(product_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_barcodes_one_primary
  ON product_barcodes(product_id, uom_code)
  WHERE is_primary = true;
