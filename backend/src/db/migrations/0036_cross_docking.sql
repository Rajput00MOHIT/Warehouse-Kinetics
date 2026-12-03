-- Task #43 (Backlog 04 · DM04-02): Opportunistic & Planned Cross-Docking
-- Target: PostgreSQL 16+

CREATE TABLE IF NOT EXISTS cross_dock_plans (
  id UUID PRIMARY KEY,
  plan_number VARCHAR(64) NOT NULL UNIQUE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  mode VARCHAR(24) NOT NULL CHECK (mode IN ('planned', 'opportunistic')),
  inbound_order_id UUID NOT NULL REFERENCES inbound_orders(id) ON DELETE RESTRICT,
  inbound_line_id UUID NOT NULL REFERENCES inbound_lines(id) ON DELETE RESTRICT,
  receipt_id UUID REFERENCES receipts(id) ON DELETE SET NULL,
  receipt_line_id UUID REFERENCES receipt_lines(id) ON DELETE SET NULL,
  outbound_order_id UUID NOT NULL REFERENCES outbound_orders(id) ON DELETE RESTRICT,
  outbound_line_id UUID NOT NULL REFERENCES outbound_order_lines(id) ON DELETE RESTRICT,
  source_location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
  staging_location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
  planned_qty_base NUMERIC(18, 4) NOT NULL CHECK (planned_qty_base > 0),
  received_qty_base NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (received_qty_base >= 0),
  staged_qty_base NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (staged_qty_base >= 0),
  dispatched_qty_base NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (dispatched_qty_base >= 0),
  status VARCHAR(32) NOT NULL DEFAULT 'proposed_match',
  eligibility_status VARCHAR(32) NOT NULL DEFAULT 'eligible',
  explanation TEXT NOT NULL DEFAULT '',
  exception_reason TEXT,
  cancel_reason TEXT,
  movement_execution_id UUID REFERENCES internal_movement_executions(id) ON DELETE SET NULL,
  idempotency_key VARCHAR(128) UNIQUE,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  executed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  executed_at TIMESTAMPTZ,
  version INT NOT NULL DEFAULT 1,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_cd_status CHECK (
    status IN (
      'proposed_match', 'confirmed', 'staged', 'partially_fulfilled',
      'ready_for_dispatch', 'completed', 'cancelled', 'exception_hold'
    )
  ),
  CONSTRAINT chk_cd_eligibility CHECK (
    eligibility_status IN ('eligible', 'partially_eligible', 'ineligible')
  )
);

CREATE INDEX IF NOT EXISTS idx_cd_plans_wh_status
  ON cross_dock_plans(warehouse_id, status, mode, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cd_plans_inbound
  ON cross_dock_plans(inbound_line_id, status);

CREATE INDEX IF NOT EXISTS idx_cd_plans_outbound
  ON cross_dock_plans(outbound_line_id, status);

CREATE TABLE IF NOT EXISTS cross_dock_events (
  id UUID PRIMARY KEY,
  plan_id UUID NOT NULL REFERENCES cross_dock_plans(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  event_type VARCHAR(32) NOT NULL,
  from_status VARCHAR(32),
  to_status VARCHAR(32),
  qty_base NUMERIC(18, 4),
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_cd_events_plan
  ON cross_dock_events(plan_id, created_at DESC);
