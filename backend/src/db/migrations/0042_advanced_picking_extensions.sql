-- Task #49 (Backlog 10 · R06, DM-09): Advanced Picking Extensions
-- Additive schema extending WH-09 & WMS-WAVE01 without duplicating pick/wave/route engines

-- 1. Rule-Based Picking Strategy Configuration
CREATE TABLE IF NOT EXISTS pick_strategy_rules (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID REFERENCES clients(id) ON DELETE RESTRICT,
  rule_name VARCHAR(120) NOT NULL,
  strategy_type VARCHAR(24) NOT NULL,
  min_lines INTEGER NOT NULL DEFAULT 1 CHECK (min_lines >= 1),
  max_lines INTEGER CHECK (max_lines IS NULL OR max_lines >= min_lines),
  require_multi_zone BOOLEAN NOT NULL DEFAULT false,
  max_orders_per_batch INTEGER NOT NULL DEFAULT 10 CHECK (max_orders_per_batch >= 1),
  priority_order INTEGER NOT NULL DEFAULT 100 CHECK (priority_order >= 1),
  is_active BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_psr_strategy_type CHECK (
    strategy_type IN ('discrete', 'batch', 'cluster', 'zone_parallel', 'zone_pick_and_pass')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_psr_wh_priority_active
  ON pick_strategy_rules(warehouse_id, priority_order)
  WHERE is_active = true;

-- 2. Zone Picking & Pick-and-Pass Segments
CREATE TABLE IF NOT EXISTS pick_task_zone_segments (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  pick_task_id UUID NOT NULL REFERENCES pick_tasks(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL REFERENCES zones(id) ON DELETE RESTRICT,
  sequence_order INTEGER NOT NULL DEFAULT 1 CHECK (sequence_order >= 1),
  execution_mode VARCHAR(24) NOT NULL DEFAULT 'parallel',
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  tote_code VARCHAR(48),
  assigned_to UUID REFERENCES users(id) ON DELETE RESTRICT,
  started_at TIMESTAMPTZ,
  handed_off_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_ptzs_task_zone UNIQUE (pick_task_id, zone_id),
  CONSTRAINT chk_ptzs_mode CHECK (execution_mode IN ('parallel', 'pick_and_pass')),
  CONSTRAINT chk_ptzs_status CHECK (
    status IN ('pending', 'locked', 'in_progress', 'handed_off', 'completed', 'cancelled')
  )
);

CREATE INDEX IF NOT EXISTS idx_ptzs_wh_status
  ON pick_task_zone_segments(warehouse_id, status, sequence_order);

-- 3. Additive zone_segment_id on WH-09 pick_task_lines
ALTER TABLE pick_task_lines
  ADD COLUMN IF NOT EXISTS zone_segment_id UUID REFERENCES pick_task_zone_segments(id) ON DELETE SET NULL;
