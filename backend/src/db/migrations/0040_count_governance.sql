-- Task #47 (Backlog 08 · R04, DM-06): Advanced Inventory Count Governance

CREATE TABLE IF NOT EXISTS count_policies (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  client_id UUID NULL REFERENCES clients(id),
  policy_name VARCHAR(120) NOT NULL,
  policy_type VARCHAR(30) NOT NULL CHECK (policy_type IN ('abc_periodic', 'event_triggered', 'wall_to_wall')),
  abc_class VARCHAR(10) NOT NULL DEFAULT 'ALL' CHECK (abc_class IN ('A', 'B', 'C', 'ALL')),
  trigger_event VARCHAR(40) NULL CHECK (
    trigger_event IS NULL OR trigger_event IN (
      'zero_pick_confirmation', 'pick_discrepancy', 'location_variance', 'damage_reported', 'manual'
    )
  ),
  frequency_days INTEGER NULL CHECK (frequency_days IS NULL OR frequency_days >= 1),
  is_blind BOOLEAN NOT NULL DEFAULT TRUE,
  dual_count_required BOOLEAN NOT NULL DEFAULT FALSE,
  variance_threshold_pct NUMERIC(6, 2) NOT NULL DEFAULT 5.00 CHECK (variance_threshold_pct >= 0),
  variance_threshold_qty NUMERIC(14, 4) NOT NULL DEFAULT 10.0000 CHECK (variance_threshold_qty >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_run_at TIMESTAMPTZ NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (warehouse_id, policy_name)
);

CREATE TABLE IF NOT EXISTS count_freezes (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  zone_id UUID NULL REFERENCES zones(id),
  freeze_scope VARCHAR(20) NOT NULL CHECK (freeze_scope IN ('warehouse', 'zone')),
  reason TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released')),
  frozen_by UUID NOT NULL REFERENCES users(id),
  frozen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_by UUID NULL REFERENCES users(id),
  released_at TIMESTAMPTZ NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_count_freezes_wh_status
  ON count_freezes (warehouse_id, status);

CREATE TABLE IF NOT EXISTS count_trigger_events (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  policy_id UUID NULL REFERENCES count_policies(id) ON DELETE SET NULL,
  trigger_type VARCHAR(40) NOT NULL,
  product_id UUID NOT NULL REFERENCES products(id),
  location_id UUID NOT NULL REFERENCES locations(id),
  reference_type VARCHAR(40) NULL,
  reference_id UUID NULL,
  cycle_count_session_id UUID NULL REFERENCES cycle_count_sessions(id) ON DELETE SET NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'triggered' CHECK (
    status IN ('triggered', 'session_created', 'skipped', 'failed')
  ),
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_count_triggers_wh_time
  ON count_trigger_events (warehouse_id, created_at DESC);

CREATE TABLE IF NOT EXISTS count_dual_verifications (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  session_id UUID NOT NULL REFERENCES cycle_count_sessions(id) ON DELETE CASCADE,
  cycle_count_line_id UUID NOT NULL UNIQUE REFERENCES cycle_count_lines(id) ON DELETE CASCADE,
  counter_one_id UUID NOT NULL REFERENCES users(id),
  counter_one_qty_base NUMERIC(14, 4) NOT NULL CHECK (counter_one_qty_base >= 0),
  counter_one_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  counter_two_id UUID NULL REFERENCES users(id),
  counter_two_qty_base NUMERIC(14, 4) NULL CHECK (counter_two_qty_base IS NULL OR counter_two_qty_base >= 0),
  counter_two_at TIMESTAMPTZ NULL,
  discrepancy_detected BOOLEAN NOT NULL DEFAULT FALSE,
  reconciled_qty_base NUMERIC(14, 4) NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'awaiting_second_count' CHECK (
    status IN ('awaiting_second_count', 'matched', 'discrepancy_escalated', 'reconciled')
  ),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_dual_count_distinct_counters CHECK (counter_two_id IS NULL OR counter_two_id <> counter_one_id)
);
