-- WMS-ROUTE01: Warehouse Spatial Mapping & Optimized Pick-Path Routing
-- Target: PostgreSQL 16+
-- Coordinate convention: Warehouse-local Cartesian meters (m), origin (0,0), X >= 0, Y >= 0, optional Z >= 0.

-- 1. Warehouse Pathway Graph Nodes
CREATE TABLE IF NOT EXISTS warehouse_pathway_nodes (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  node_code VARCHAR(48) NOT NULL,
  node_type VARCHAR(24) NOT NULL DEFAULT 'waypoint',
  zone_id UUID REFERENCES zones(id) ON DELETE SET NULL,
  aisle_code VARCHAR(32),
  coord_x NUMERIC(10, 3) NOT NULL,
  coord_y NUMERIC(10, 3) NOT NULL,
  is_start_point BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_pathway_node_wh_code UNIQUE (warehouse_id, node_code),
  CONSTRAINT uq_pathway_node_wh_id UNIQUE (warehouse_id, id),
  CONSTRAINT chk_pathway_node_type CHECK (
    node_type IN ('aisle_entry', 'intersection', 'staging', 'packing_station', 'dock', 'waypoint')
  ),
  CONSTRAINT chk_pathway_node_coords CHECK (coord_x >= 0 AND coord_y >= 0)
);

CREATE INDEX IF NOT EXISTS idx_pathway_nodes_wh
  ON warehouse_pathway_nodes(warehouse_id, is_active);

-- 2. Warehouse Pathway Graph Edges (Warehouse-Scoped via Composite FKs)
CREATE TABLE IF NOT EXISTS warehouse_pathway_edges (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  from_node_id UUID NOT NULL,
  to_node_id UUID NOT NULL,
  distance_m NUMERIC(10, 3) NOT NULL,
  is_bidirectional BOOLEAN NOT NULL DEFAULT true,
  is_blocked BOOLEAN NOT NULL DEFAULT false,
  block_reason TEXT,
  penalty_factor NUMERIC(6, 2) NOT NULL DEFAULT 1.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_edge_from_node FOREIGN KEY (warehouse_id, from_node_id)
    REFERENCES warehouse_pathway_nodes(warehouse_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_edge_to_node FOREIGN KEY (warehouse_id, to_node_id)
    REFERENCES warehouse_pathway_nodes(warehouse_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_edge_not_self CHECK (from_node_id <> to_node_id),
  CONSTRAINT chk_edge_distance_pos CHECK (distance_m > 0),
  CONSTRAINT chk_edge_penalty CHECK (penalty_factor >= 1.00),
  CONSTRAINT uq_pathway_edge_pair UNIQUE (warehouse_id, from_node_id, to_node_id)
);

CREATE INDEX IF NOT EXISTS idx_pathway_edges_wh
  ON warehouse_pathway_edges(warehouse_id, is_blocked);

-- 3. Additive Spatial Columns on WH-01 locations (reusing authoritative location master)
ALTER TABLE locations
  ADD COLUMN IF NOT EXISTS aisle_code VARCHAR(32),
  ADD COLUMN IF NOT EXISTS coord_x NUMERIC(10, 3),
  ADD COLUMN IF NOT EXISTS coord_y NUMERIC(10, 3),
  ADD COLUMN IF NOT EXISTS coord_z NUMERIC(10, 3),
  ADD COLUMN IF NOT EXISTS coord_unit VARCHAR(8) NOT NULL DEFAULT 'm',
  ADD COLUMN IF NOT EXISTS facing_direction VARCHAR(16),
  ADD COLUMN IF NOT EXISTS spatial_node_id UUID REFERENCES warehouse_pathway_nodes(id) ON DELETE SET NULL;

-- 4. Additive Spatial Route Snapshot on WMS-WAVE01 pick_waves (Active Task Safety)
ALTER TABLE pick_waves
  ADD COLUMN IF NOT EXISTS route_mode VARCHAR(24) NOT NULL DEFAULT 'fallback_code_order',
  ADD COLUMN IF NOT EXISTS route_distance_m NUMERIC(12, 3),
  ADD COLUMN IF NOT EXISTS route_snapshot JSONB;

-- 5. Additive Spatial Distance Comparison Columns on WMS-SLOT01 slotting_recommendations
ALTER TABLE slotting_recommendations
  ADD COLUMN IF NOT EXISTS current_distance_m NUMERIC(10, 3),
  ADD COLUMN IF NOT EXISTS proposed_distance_m NUMERIC(10, 3),
  ADD COLUMN IF NOT EXISTS distance_reduction_m NUMERIC(10, 3);
