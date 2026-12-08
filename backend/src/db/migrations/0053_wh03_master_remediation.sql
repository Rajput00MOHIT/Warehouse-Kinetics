-- WH-03 Master Remediation Migration
-- 1. Link product_packaging_levels to product_uoms (single source of truth)
ALTER TABLE product_packaging_levels
  ADD COLUMN IF NOT EXISTS linked_uom_code VARCHAR(24) CHECK (
    linked_uom_code IS NULL OR linked_uom_code IN ('unit', 'kg', 'litre', 'inner_pack', 'carton', 'pallet')
  ),
  ADD COLUMN IF NOT EXISTS uom_source VARCHAR(24) NOT NULL DEFAULT 'manual' CHECK (
    uom_source IN ('uom_derived', 'manual')
  );

-- 2. Track data_source on products and validation_status + data_source on product_barcodes
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS data_source VARCHAR(32) NOT NULL DEFAULT 'manual' CHECK (
    data_source IN ('manual', 'csv_import', 'erp_api', 'manufacturer', 'internal_generated', 'scan_onboard')
  );

ALTER TABLE product_barcodes
  ADD COLUMN IF NOT EXISTS validation_status VARCHAR(24) NOT NULL DEFAULT 'valid' CHECK (
    validation_status IN ('valid', 'needs_review', 'inactive')
  ),
  ADD COLUMN IF NOT EXISTS validation_message TEXT,
  ADD COLUMN IF NOT EXISTS data_source VARCHAR(32) NOT NULL DEFAULT 'manual' CHECK (
    data_source IN ('manual', 'csv_import', 'erp_api', 'manufacturer', 'internal_generated', 'scan_onboard')
  );

-- 3. Flag existing malformed GTIN/EAN/UPC barcodes as needs_review without deleting or fabricating values
UPDATE product_barcodes
SET
  validation_status = 'needs_review',
  validation_message = CASE
    WHEN barcode_type = 'EAN13' AND barcode_value !~ '^\d{13}$' THEN 'Malformed EAN13: must be exactly 13 numeric digits.'
    WHEN barcode_type = 'UPC' AND barcode_value !~ '^\d{12}$' THEN 'Malformed UPC: must be exactly 12 numeric digits.'
    WHEN barcode_type = 'GTIN14' AND barcode_value !~ '^\d{14}$' THEN 'Malformed GTIN14: must be exactly 14 numeric digits.'
    ELSE validation_message
  END
WHERE (
  (barcode_type = 'EAN13' AND barcode_value !~ '^\d{13}$')
  OR (barcode_type = 'UPC' AND barcode_value !~ '^\d{12}$')
  OR (barcode_type = 'GTIN14' AND barcode_value !~ '^\d{14}$')
)
AND validation_status = 'valid';

-- 4. Backfill data_source = 'internal_generated' for existing INTERNAL barcodes
UPDATE product_barcodes
SET data_source = 'internal_generated'
WHERE barcode_type = 'INTERNAL'
  AND data_source = 'manual';

-- Reversibility reference:
-- ALTER TABLE product_barcodes DROP COLUMN IF EXISTS data_source, DROP COLUMN IF EXISTS validation_message, DROP COLUMN IF EXISTS validation_status;
-- ALTER TABLE products DROP COLUMN IF EXISTS data_source;
-- ALTER TABLE product_packaging_levels DROP COLUMN IF EXISTS uom_source, DROP COLUMN IF EXISTS linked_uom_code;
