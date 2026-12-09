-- Migration 0063: Kitting BOMs & Value-Added Services (VAS) Work Orders

CREATE TABLE IF NOT EXISTS kit_boms (
  id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  parent_product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  name VARCHAR(160) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_kit_boms_client_parent UNIQUE (client_id, parent_product_id)
);

CREATE TABLE IF NOT EXISTS kit_bom_components (
  id UUID PRIMARY KEY,
  bom_id UUID NOT NULL REFERENCES kit_boms(id) ON DELETE CASCADE,
  component_product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty_per_kit NUMERIC(14, 4) NOT NULL CHECK (qty_per_kit > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_kit_bom_component UNIQUE (bom_id, component_product_id)
);

CREATE TABLE IF NOT EXISTS vas_work_orders (
  id UUID PRIMARY KEY,
  work_order_number VARCHAR(48) NOT NULL UNIQUE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  work_type VARCHAR(32) NOT NULL CHECK (work_type IN ('kit_assembly', 'relabeling', 'bundling', 'custom_vas')),
  parent_product_id UUID REFERENCES products(id) ON DELETE RESTRICT,
  target_location_id UUID REFERENCES locations(id) ON DELETE RESTRICT,
  quantity NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
  status VARCHAR(24) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_progress', 'completed', 'cancelled')),
  notes TEXT,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  completed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_vas_work_orders_wh_status ON vas_work_orders (warehouse_id, status, created_at DESC);
