-- WMS-WAVE01: Wave Management & Batch/Cluster Picking
-- Target: PostgreSQL 16+

-- 1. Picking Waves Header
CREATE TABLE IF NOT EXISTS pick_waves (
  id UUID PRIMARY KEY,
  wave_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  wave_type VARCHAR(24) NOT NULL DEFAULT 'batch',
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  cutoff_at TIMESTAMPTZ,
  assigned_to UUID REFERENCES users(id) ON DELETE RESTRICT,
  notes TEXT,
  released_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  released_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_pick_waves_wh_num UNIQUE (warehouse_id, wave_number),
  CONSTRAINT chk_pick_waves_type CHECK (
    wave_type IN ('batch', 'cluster', 'priority', 'carrier_cutoff')
  ),
  CONSTRAINT chk_pick_waves_status CHECK (
    status IN ('draft', 'released', 'in_progress', 'completed', 'cancelled')
  ),
  CONSTRAINT chk_pick_waves_priority CHECK (
    priority IN ('normal', 'high', 'urgent')
  ),
  CONSTRAINT chk_pick_waves_cancel CHECK (
    status <> 'cancelled'
    OR (cancel_reason IS NOT NULL AND LENGTH(TRIM(cancel_reason)) > 0
        AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_pick_waves_wh_status
  ON pick_waves(warehouse_id, status, created_at DESC);

-- 2. Wave-to-Order Association (1 active non-cancelled wave per order)
CREATE TABLE IF NOT EXISTS pick_wave_orders (
  id UUID PRIMARY KEY,
  wave_id UUID NOT NULL REFERENCES pick_waves(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES outbound_orders(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  tote_code VARCHAR(32),
  pick_task_id UUID REFERENCES pick_tasks(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  added_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_pick_wave_order_pair UNIQUE (wave_id, order_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pick_wave_active_order
  ON pick_wave_orders(order_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_pick_wave_orders_wave
  ON pick_wave_orders(wave_id);

-- 3. Additive wave_id link on WH-09 pick_tasks
ALTER TABLE pick_tasks
  ADD COLUMN IF NOT EXISTS wave_id UUID REFERENCES pick_waves(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_pick_tasks_wave
  ON pick_tasks(wave_id)
  WHERE wave_id IS NOT NULL;
