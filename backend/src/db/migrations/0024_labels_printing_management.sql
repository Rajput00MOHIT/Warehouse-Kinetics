-- 0024_labels_printing_management.sql
-- WMS-LABEL01: Labels & Printing Management Capability Development

CREATE TABLE IF NOT EXISTS label_templates (
  id UUID PRIMARY KEY,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE CASCADE,
  name VARCHAR(128) NOT NULL,
  code VARCHAR(64) NOT NULL,
  entity_type VARCHAR(32) NOT NULL CHECK (entity_type IN ('location', 'product', 'package', 'equipment', 'gate_pass')),
  label_size VARCHAR(16) NOT NULL CHECK (label_size IN ('4x6', '4x2', '2x1')),
  format VARCHAR(16) NOT NULL CHECK (format IN ('svg', 'zpl', 'html')),
  content_template TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_label_templates_wh_code
  ON label_templates (COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid), code);

CREATE INDEX IF NOT EXISTS idx_label_templates_entity_size
  ON label_templates (entity_type, label_size, is_default, is_active);

CREATE TABLE IF NOT EXISTS label_print_logs (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  template_id UUID REFERENCES label_templates(id) ON DELETE SET NULL,
  entity_type VARCHAR(32) NOT NULL CHECK (entity_type IN ('location', 'product', 'package', 'equipment', 'gate_pass')),
  entity_id VARCHAR(128) NOT NULL,
  entity_reference VARCHAR(128) NOT NULL,
  format VARCHAR(16) NOT NULL CHECK (format IN ('svg', 'zpl', 'html')),
  label_size VARCHAR(16) NOT NULL CHECK (label_size IN ('4x6', '4x2', '2x1')),
  copies INT NOT NULL DEFAULT 1 CHECK (copies >= 1 AND copies <= 100),
  printed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  is_reprint BOOLEAN NOT NULL DEFAULT false,
  reprint_reason VARCHAR(64) CHECK (reprint_reason IS NULL OR reprint_reason IN ('damaged_label', 'scuffed_barcode', 'printer_jam', 'packaging_change', 'lost_label', 'quality_reinspection', 'other')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_label_print_logs_wh_date
  ON label_print_logs (warehouse_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_label_print_logs_entity
  ON label_print_logs (entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_label_print_logs_user
  ON label_print_logs (printed_by);

-- Seed System Default Templates
INSERT INTO label_templates (id, warehouse_id, name, code, entity_type, label_size, format, content_template, is_default, is_active)
VALUES
  (
    '00000000-0000-0000-0000-000000000001',
    NULL,
    'Standard Location Bin Rack Label (4x2)',
    'SYS-LOC-4X2',
    'location',
    '4x2',
    'svg',
    '{"title": "{{locationCode}}", "barcode": "{{barcodeValue}}", "qr": "{{qrPayload}}", "zone": "{{zoneCode}}", "aisle": "{{aisle}}", "rack": "{{rack}}", "shelf": "{{shelf}}", "bin": "{{bin}}"}',
    true,
    true
  ),
  (
    '00000000-0000-0000-0000-000000000002',
    NULL,
    'Standard Location Shelf Label (2x1)',
    'SYS-LOC-2X1',
    'location',
    '2x1',
    'svg',
    '{"title": "{{locationCode}}", "barcode": "{{barcodeValue}}", "qr": "{{qrPayload}}", "zone": "{{zoneCode}}"}',
    false,
    true
  ),
  (
    '00000000-0000-0000-0000-000000000003',
    NULL,
    'Standard Product SKU Label (4x2)',
    'SYS-SKU-4X2',
    'product',
    '4x2',
    'svg',
    '{"sku": "{{skuCode}}", "name": "{{productName}}", "barcode": "{{barcodeValue}}", "barcodeType": "{{barcodeType}}", "uom": "{{uomCode}}", "client": "{{clientCode}}"}',
    true,
    true
  ),
  (
    '00000000-0000-0000-0000-000000000004',
    NULL,
    'Small SKU Item Barcode Label (2x1)',
    'SYS-SKU-2X1',
    'product',
    '2x1',
    'svg',
    '{"sku": "{{skuCode}}", "barcode": "{{barcodeValue}}", "uom": "{{uomCode}}"}',
    false,
    true
  ),
  (
    '00000000-0000-0000-0000-000000000005',
    NULL,
    'Standard Shipping Carton & LPN Label (4x6)',
    'SYS-PKG-4X6',
    'package',
    '4x6',
    'svg',
    '{"packageNumber": "{{packageNumber}}", "orderNumber": "{{orderNumber}}", "carrier": "{{carrierCode}}", "tracking": "{{trackingNumber}}", "weight": "{{weightKg}}", "recipient": "{{recipientName}}", "address": "{{recipientAddress}}"}',
    true,
    true
  ),
  (
    '00000000-0000-0000-0000-000000000006',
    NULL,
    'Standard Equipment Asset Barcode Tag (4x2)',
    'SYS-EQ-4X2',
    'equipment',
    '4x2',
    'svg',
    '{"assetTag": "{{assetTag}}", "name": "{{equipmentName}}", "category": "{{category}}", "serial": "{{serialNumber}}", "hours": "{{operatingHours}}"}',
    true,
    true
  ),
  (
    '00000000-0000-0000-0000-000000000007',
    NULL,
    'Standard Gate Entry Vehicle Pass Badge (4x6)',
    'SYS-GATE-4X6',
    'gate_pass',
    '4x6',
    'svg',
    '{"passNumber": "{{passNumber}}", "vehicle": "{{vehicleNumber}}", "driver": "{{driverName}}", "carrier": "{{carrierName}}", "dock": "{{dockName}}", "direction": "{{direction}}", "qr": "{{qrPayload}}"}',
    true,
    true
  )
ON CONFLICT DO NOTHING;
