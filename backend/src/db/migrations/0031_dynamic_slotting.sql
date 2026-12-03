-- WMS-SLOT01: Dynamic Slotting & Intelligent Re-slotting
-- Target: PostgreSQL 16+

-- 1. Slotting Analysis Runs
CREATE TABLE IF NOT EXISTS slotting_analysis_runs (
  id UUID PRIMARY KEY,
  run_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  status VARCHAR(24) NOT NULL DEFAULT 'completed',
  skus_analyzed INTEGER NOT NULL DEFAULT 0,
  locations_analyzed INTEGER NOT NULL DEFAULT 0,
  recommendations_generated INTEGER NOT NULL DEFAULT 0,
  over_capacity_count INTEGER NOT NULL DEFAULT 0,
  incompatible_count INTEGER NOT NULL DEFAULT 0,
  velocity_mismatch_count INTEGER NOT NULL DEFAULT 0,
  consolidation_count INTEGER NOT NULL DEFAULT 0,
  run_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_slotting_run_wh_num UNIQUE (warehouse_id, run_number),
  CONSTRAINT chk_slotting_run_status CHECK (status IN ('completed', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_slotting_runs_wh
  ON slotting_analysis_runs(warehouse_id, created_at DESC);

-- 2. Re-slotting Recommendations (Lifecycle + Authoritative WH-07 Execution Link)
CREATE TABLE IF NOT EXISTS slotting_recommendations (
  id UUID PRIMARY KEY,
  recommendation_number VARCHAR(48) NOT NULL,
  run_id UUID NOT NULL REFERENCES slotting_analysis_runs(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  from_location_id UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  to_location_id UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  stock_state VARCHAR(24) NOT NULL DEFAULT 'available',
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  recommended_qty_base NUMERIC(14, 4) NOT NULL,
  reason_code VARCHAR(32) NOT NULL,
  abc_class VARCHAR(1) NOT NULL DEFAULT 'C',
  pick_count_30d INTEGER NOT NULL DEFAULT 0,
  priority VARCHAR(16) NOT NULL DEFAULT 'medium',
  explanation TEXT NOT NULL,
  expected_benefit TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  reviewed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  executed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  executed_at TIMESTAMPTZ,
  movement_execution_id UUID,
  failure_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_slotting_rec_wh_num UNIQUE (warehouse_id, recommendation_number),
  CONSTRAINT chk_slotting_rec_qty CHECK (recommended_qty_base > 0),
  CONSTRAINT chk_slotting_rec_reason CHECK (
    reason_code IN ('zone_mismatch', 'over_capacity', 'velocity_mismatch', 'consolidation')
  ),
  CONSTRAINT chk_slotting_rec_abc CHECK (abc_class IN ('A', 'B', 'C')),
  CONSTRAINT chk_slotting_rec_prio CHECK (priority IN ('high', 'medium', 'low')),
  CONSTRAINT chk_slotting_rec_status CHECK (
    status IN ('draft', 'approved', 'rejected', 'executed', 'failed', 'stale')
  ),
  CONSTRAINT chk_slotting_rec_diff_locs CHECK (from_location_id <> to_location_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_slotting_active_rec
  ON slotting_recommendations(warehouse_id, product_id, from_location_id, to_location_id)
  WHERE status IN ('draft', 'approved');

CREATE INDEX IF NOT EXISTS idx_slotting_recs_wh_status
  ON slotting_recommendations(warehouse_id, status, priority, created_at DESC);
