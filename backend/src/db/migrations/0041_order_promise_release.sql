-- Task #48 (Backlog 09 · R05, DM-08): Order Promise & Release Optimization
-- Additive migration extending WH-08 without mutating closed inventory/allocation ownership

-- 1. Extend outbound_orders with delivery commitments, cutoff, and promise status
ALTER TABLE outbound_orders
  ADD COLUMN IF NOT EXISTS requested_delivery_date DATE,
  ADD COLUMN IF NOT EXISTS promised_delivery_date DATE,
  ADD COLUMN IF NOT EXISTS cutoff_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS promise_status VARCHAR(32) NOT NULL DEFAULT 'not_evaluated',
  ADD COLUMN IF NOT EXISTS last_promise_evaluated_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_outbound_orders_promise_status'
  ) THEN
    ALTER TABLE outbound_orders
      ADD CONSTRAINT chk_outbound_orders_promise_status CHECK (
        promise_status IN (
          'not_evaluated',
          'eligible',
          'partial_eligible',
          'blocked_inventory',
          'blocked_shelf_life',
          'blocked_hold',
          'deferred_capacity'
        )
      );
  END IF;
END $$;

-- 2. Client & SKU-specific Minimum Remaining Shelf-Life (MRSL) Rules
CREATE TABLE IF NOT EXISTS client_shelf_life_rules (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  product_id UUID REFERENCES products(id) ON DELETE RESTRICT,
  min_remaining_shelf_life_days INTEGER CHECK (min_remaining_shelf_life_days IS NULL OR min_remaining_shelf_life_days >= 0),
  min_remaining_shelf_life_pct NUMERIC(5, 2) CHECK (
    min_remaining_shelf_life_pct IS NULL
    OR (min_remaining_shelf_life_pct >= 0 AND min_remaining_shelf_life_pct <= 100)
  ),
  allow_missing_expiry BOOLEAN NOT NULL DEFAULT false,
  allow_override BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_csl_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_csl_has_threshold CHECK (
    min_remaining_shelf_life_days IS NOT NULL OR min_remaining_shelf_life_pct IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_csl_client_default_active
  ON client_shelf_life_rules(warehouse_id, client_id)
  WHERE product_id IS NULL AND is_active = true;

CREATE UNIQUE INDEX IF NOT EXISTS uq_csl_client_product_active
  ON client_shelf_life_rules(warehouse_id, client_id, product_id)
  WHERE product_id IS NOT NULL AND is_active = true;

-- 3. Order Release & Cutoff Throttling Policies
CREATE TABLE IF NOT EXISTS order_release_policies (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID REFERENCES clients(id) ON DELETE RESTRICT,
  policy_name VARCHAR(120) NOT NULL,
  cutoff_time_local VARCHAR(5),
  approach_window_minutes INTEGER NOT NULL DEFAULT 120 CHECK (approach_window_minutes > 0),
  max_active_pick_tasks INTEGER CHECK (max_active_pick_tasks IS NULL OR max_active_pick_tasks >= 0),
  max_active_pack_tasks INTEGER CHECK (max_active_pack_tasks IS NULL OR max_active_pack_tasks >= 0),
  max_pending_release_orders INTEGER CHECK (max_pending_release_orders IS NULL OR max_pending_release_orders >= 0),
  allow_urgent_bypass_capacity BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_orp_cutoff_format CHECK (
    cutoff_time_local IS NULL OR cutoff_time_local ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_orp_wh_default_active
  ON order_release_policies(warehouse_id)
  WHERE client_id IS NULL AND is_active = true;

CREATE UNIQUE INDEX IF NOT EXISTS uq_orp_wh_client_active
  ON order_release_policies(warehouse_id, client_id)
  WHERE client_id IS NOT NULL AND is_active = true;

-- 4. Order Promise Evaluation Snapshots
CREATE TABLE IF NOT EXISTS order_promise_evaluations (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES outbound_orders(id) ON DELETE CASCADE,
  order_version INTEGER NOT NULL,
  promise_status VARCHAR(32) NOT NULL,
  priority_tier VARCHAR(24) NOT NULL,
  priority_reason TEXT NOT NULL,
  cutoff_status VARCHAR(24) NOT NULL,
  cutoff_at TIMESTAMPTZ,
  total_ordered_qty NUMERIC(14, 4) NOT NULL,
  total_eligible_qty NUMERIC(14, 4) NOT NULL,
  total_shortfall_qty NUMERIC(14, 4) NOT NULL,
  shelf_life_passed BOOLEAN NOT NULL,
  capacity_passed BOOLEAN NOT NULL,
  blocking_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  line_evaluations JSONB NOT NULL DEFAULT '[]'::jsonb,
  evaluated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_ope_priority_tier CHECK (
    priority_tier IN ('urgent', 'due_today', 'approaching_cutoff', 'standard', 'blocked')
  ),
  CONSTRAINT chk_ope_cutoff_status CHECK (
    cutoff_status IN ('missed', 'approaching', 'on_track', 'not_configured')
  )
);

CREATE INDEX IF NOT EXISTS idx_ope_order_eval
  ON order_promise_evaluations(warehouse_id, order_id, evaluated_at DESC);

-- 5. Auditable Release Decision History
CREATE TABLE IF NOT EXISTS order_release_decisions (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES outbound_orders(id) ON DELETE CASCADE,
  evaluation_id UUID REFERENCES order_promise_evaluations(id) ON DELETE SET NULL,
  decision VARCHAR(32) NOT NULL,
  priority_tier VARCHAR(24) NOT NULL,
  priority_reason TEXT NOT NULL,
  shelf_life_result VARCHAR(32) NOT NULL,
  capacity_result VARCHAR(32) NOT NULL,
  cutoff_status VARCHAR(24) NOT NULL,
  blocking_condition TEXT,
  workload_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  actor_role VARCHAR(48) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_ord_decision CHECK (
    decision IN (
      'released',
      'deferred_capacity',
      'blocked_inventory',
      'blocked_shelf_life',
      'blocked_cutoff',
      'blocked_hold',
      're_evaluated_ready'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_ord_wh_created
  ON order_release_decisions(warehouse_id, created_at DESC);
