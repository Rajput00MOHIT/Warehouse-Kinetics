-- WMS-WORK01: Unified Warehouse Work Orchestration & Labor Dispatch
-- Target: PostgreSQL 16+

-- 1. Unified Work Items (References authoritative source module records; never duplicates domain data)
CREATE TABLE IF NOT EXISTS work_items (
  id UUID PRIMARY KEY,
  work_number VARCHAR(64) NOT NULL UNIQUE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  zone_id UUID REFERENCES zones(id) ON DELETE SET NULL,
  work_category VARCHAR(32) NOT NULL,
  source_module VARCHAR(24) NOT NULL,
  source_entity_type VARCHAR(48) NOT NULL,
  source_entity_id UUID NOT NULL,
  source_reference VARCHAR(128) NOT NULL,
  required_skill VARCHAR(64),
  priority VARCHAR(24) NOT NULL DEFAULT 'normal',
  priority_score NUMERIC(10, 2) NOT NULL DEFAULT 25,
  priority_explanation TEXT NOT NULL DEFAULT '',
  priority_override_reason TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'available',
  assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
  assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  due_at TIMESTAMPTZ,
  blocked_reason TEXT,
  cancel_reason TEXT,
  estimated_minutes INT NOT NULL DEFAULT 15,
  source_status_snapshot VARCHAR(48),
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_work_item_source UNIQUE (source_entity_type, source_entity_id),
  CONSTRAINT chk_work_category CHECK (
    work_category IN (
      'receiving', 'putaway', 'replenishment', 'internal_movement',
      'cycle_count', 'picking', 'wave_picking', 'packing',
      'dispatch', 'returns', 'damage_inspection', 'gate_yard', 'equipment'
    )
  ),
  CONSTRAINT chk_work_priority CHECK (
    priority IN ('low', 'normal', 'high', 'urgent', 'emergency')
  ),
  CONSTRAINT chk_work_status CHECK (
    status IN (
      'available', 'queued', 'assigned', 'accepted',
      'in_progress', 'blocked', 'completed', 'cancelled', 'failed'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_work_items_wh_status
  ON work_items(warehouse_id, status, priority_score DESC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_work_items_assigned
  ON work_items(assigned_to, status)
  WHERE assigned_to IS NOT NULL;

-- 2. Work Item Dependencies (Prevents circular/unsafe dispatch)
CREATE TABLE IF NOT EXISTS work_item_dependencies (
  id UUID PRIMARY KEY,
  work_item_id UUID NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
  depends_on_work_item_id UUID NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
  dependency_type VARCHAR(48) NOT NULL DEFAULT 'blocking',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_work_dep_not_self CHECK (work_item_id <> depends_on_work_item_id),
  CONSTRAINT uq_work_dep_pair UNIQUE (work_item_id, depends_on_work_item_id)
);

-- 3. Work Assignment & Lifecycle History
CREATE TABLE IF NOT EXISTS work_assignment_history (
  id UUID PRIMARY KEY,
  work_item_id UUID NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
  action VARCHAR(32) NOT NULL,
  from_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  to_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  from_status VARCHAR(24),
  to_status VARCHAR(24),
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_work_history_item
  ON work_assignment_history(work_item_id, created_at DESC);
