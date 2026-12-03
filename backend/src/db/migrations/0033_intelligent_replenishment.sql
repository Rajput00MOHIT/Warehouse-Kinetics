-- WMS-REPLENISH01: Intelligent Replenishment & Forward-Pick Optimization
-- Target: PostgreSQL 16+

-- 1. Configurable Replenishment Policies (extends WH-07 without duplicating WH-06/WH-08)
CREATE TABLE IF NOT EXISTS replenishment_policies (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  pick_location_id UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  policy_type VARCHAR(32) NOT NULL DEFAULT 'min_max',
  min_qty_base NUMERIC(18, 4) NOT NULL DEFAULT 0,
  max_qty_base NUMERIC(18, 4) NOT NULL DEFAULT 0,
  fixed_qty_base NUMERIC(18, 4),
  lead_time_hours INT NOT NULL DEFAULT 4,
  is_active BOOLEAN NOT NULL DEFAULT true,
  version INT NOT NULL DEFAULT 1,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_replenish_policy_type CHECK (
    policy_type IN ('min_max', 'fixed_qty', 'demand_triggered', 'wave_triggered', 'priority', 'emergency')
  ),
  CONSTRAINT chk_replenish_min_nonneg CHECK (min_qty_base >= 0),
  CONSTRAINT chk_replenish_max_nonneg CHECK (max_qty_base >= 0),
  CONSTRAINT chk_replenish_max_gte_min CHECK (max_qty_base >= min_qty_base),
  CONSTRAINT chk_replenish_fixed_pos CHECK (fixed_qty_base IS NULL OR fixed_qty_base > 0),
  CONSTRAINT chk_replenish_lead_nonneg CHECK (lead_time_hours >= 0),
  CONSTRAINT uq_replenish_policy UNIQUE (warehouse_id, client_id, product_id, pick_location_id, policy_type)
);

CREATE INDEX IF NOT EXISTS idx_replenish_policies_wh_active
  ON replenishment_policies(warehouse_id, is_active, policy_type);

-- 2. Intelligent Replenishment Recommendations & Execution Lifecycle
CREATE TABLE IF NOT EXISTS replenishment_recommendations (
  id UUID PRIMARY KEY,
  recommendation_number VARCHAR(64) NOT NULL UNIQUE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  policy_id UUID REFERENCES replenishment_policies(id) ON DELETE SET NULL,
  wave_id UUID REFERENCES pick_waves(id) ON DELETE SET NULL,
  destination_location_id UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  suggested_source_location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
  actual_source_location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
  stock_state VARCHAR(32) NOT NULL DEFAULT 'available',
  batch_number VARCHAR(128),
  expiry_date DATE,
  current_pick_qty_base NUMERIC(18, 4) NOT NULL DEFAULT 0,
  reserved_pick_qty_base NUMERIC(18, 4) NOT NULL DEFAULT 0,
  outstanding_demand_qty_base NUMERIC(18, 4) NOT NULL DEFAULT 0,
  pick_count_30d INT NOT NULL DEFAULT 0,
  abc_class VARCHAR(4) NOT NULL DEFAULT 'C',
  recommended_qty_base NUMERIC(18, 4) NOT NULL,
  moved_qty_base NUMERIC(18, 4) NOT NULL DEFAULT 0,
  remaining_qty_base NUMERIC(18, 4) NOT NULL DEFAULT 0,
  priority VARCHAR(24) NOT NULL DEFAULT 'normal',
  status VARCHAR(32) NOT NULL DEFAULT 'suggested',
  assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
  source_distance_m NUMERIC(10, 3),
  calculation_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  explanation TEXT NOT NULL DEFAULT '',
  failure_reason TEXT,
  cancel_reason TEXT,
  movement_execution_id UUID REFERENCES internal_movement_executions(id) ON DELETE SET NULL,
  idempotency_key VARCHAR(128) UNIQUE,
  version INT NOT NULL DEFAULT 1,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_replenish_rec_qty_pos CHECK (recommended_qty_base > 0),
  CONSTRAINT chk_replenish_moved_nonneg CHECK (moved_qty_base >= 0),
  CONSTRAINT chk_replenish_remaining_nonneg CHECK (remaining_qty_base >= 0),
  CONSTRAINT chk_replenish_priority CHECK (
    priority IN ('low', 'normal', 'high', 'urgent', 'emergency')
  ),
  CONSTRAINT chk_replenish_status CHECK (
    status IN (
      'suggested',
      'planned',
      'assigned',
      'in_progress',
      'completed',
      'partially_completed',
      'cancelled',
      'failed'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_replenish_rec_wh_status
  ON replenishment_recommendations(warehouse_id, status, priority, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_replenish_rec_wave
  ON replenishment_recommendations(wave_id)
  WHERE wave_id IS NOT NULL;
