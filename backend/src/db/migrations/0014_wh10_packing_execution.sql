-- WH-10: Packing & Cartonization
-- Target: PostgreSQL 16+

-- 1. Pack Tasks (1 active pack task per outbound_order)
CREATE TABLE IF NOT EXISTS pack_tasks (
  id UUID PRIMARY KEY,
  task_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  order_id UUID NOT NULL,
  pick_task_id UUID NOT NULL REFERENCES pick_tasks(id) ON DELETE RESTRICT,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  staging_location_id UUID,
  assigned_to UUID REFERENCES users(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pack_tasks_order_tenant FOREIGN KEY (order_id, warehouse_id, client_id)
    REFERENCES outbound_orders(id, warehouse_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_pack_tasks_warehouse FOREIGN KEY (warehouse_id)
    REFERENCES warehouses(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pack_tasks_staging_loc FOREIGN KEY (staging_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT uq_pack_tasks_wh_num UNIQUE (warehouse_id, task_number),
  CONSTRAINT chk_pack_tasks_status CHECK (
    status IN ('pending', 'assigned', 'in_progress', 'packed', 'exception_hold', 'cancelled')
  ),
  CONSTRAINT chk_pack_tasks_priority CHECK (
    priority IN ('normal', 'high', 'urgent')
  ),
  CONSTRAINT chk_pack_tasks_assigned CHECK (
    status NOT IN ('assigned', 'in_progress') OR (assigned_to IS NOT NULL AND assigned_at IS NOT NULL)
  ),
  CONSTRAINT chk_pack_tasks_cancel CHECK (
    status <> 'cancelled'
    OR (cancel_reason IS NOT NULL AND LENGTH(TRIM(cancel_reason)) > 0
        AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
  ),
  CONSTRAINT chk_pack_tasks_completed CHECK (
    status <> 'packed' OR completed_at IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pack_tasks_active_order
  ON pack_tasks(order_id)
  WHERE status NOT IN ('cancelled');

CREATE INDEX IF NOT EXISTS idx_pack_tasks_wh_queue
  ON pack_tasks(warehouse_id, status, priority, created_at);

CREATE INDEX IF NOT EXISTS idx_pack_tasks_assignee
  ON pack_tasks(assigned_to, status)
  WHERE assigned_to IS NOT NULL;

-- 2. Pack Task Lines (1 active line per picked pick_task_line)
CREATE TABLE IF NOT EXISTS pack_task_lines (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES pack_tasks(id) ON DELETE RESTRICT,
  pick_task_line_id UUID NOT NULL REFERENCES pick_task_lines(id) ON DELETE RESTRICT,
  order_allocation_id UUID NOT NULL REFERENCES order_allocations(id) ON DELETE RESTRICT,
  order_line_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  base_uom VARCHAR(16) NOT NULL,
  picked_base_qty NUMERIC(14, 4) NOT NULL,
  packed_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pack_lines_order_line_tenant FOREIGN KEY (order_line_id, warehouse_id, client_id)
    REFERENCES outbound_order_lines(id, warehouse_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_pack_lines_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT chk_pack_lines_uom CHECK (base_uom IN ('unit', 'kg', 'litre')),
  CONSTRAINT chk_pack_lines_qtys CHECK (
    picked_base_qty > 0
    AND packed_base_qty >= 0
    AND packed_base_qty <= picked_base_qty
  ),
  CONSTRAINT chk_pack_lines_status CHECK (
    status IN ('pending', 'in_progress', 'packed', 'short_closed', 'cancelled')
  ),
  CONSTRAINT chk_pack_lines_serial_qty CHECK (
    serial_number IS NULL OR picked_base_qty = 1
  ),
  CONSTRAINT chk_pack_lines_packed_status CHECK (
    status <> 'packed' OR packed_base_qty = picked_base_qty
  )
);

CREATE INDEX IF NOT EXISTS idx_pack_lines_task
  ON pack_task_lines(task_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pack_lines_active_pick_line
  ON pack_task_lines(pick_task_line_id)
  WHERE status NOT IN ('cancelled');

-- 3. Pack Packages / Cartons (1:N per pack_task)
CREATE TABLE IF NOT EXISTS pack_packages (
  id UUID PRIMARY KEY,
  package_number VARCHAR(48) NOT NULL,
  lpn_code VARCHAR(64) NOT NULL,
  task_id UUID NOT NULL REFERENCES pack_tasks(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  order_id UUID NOT NULL,
  carton_type_code VARCHAR(48),
  status VARCHAR(24) NOT NULL DEFAULT 'open',
  weight_kg NUMERIC(12, 4),
  length_cm NUMERIC(10, 2),
  width_cm NUMERIC(10, 2),
  height_cm NUMERIC(10, 2),
  sealed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  sealed_at TIMESTAMPTZ,
  voided_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  voided_at TIMESTAMPTZ,
  void_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pack_pkg_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_pack_pkg_order_tenant FOREIGN KEY (order_id, warehouse_id, client_id)
    REFERENCES outbound_orders(id, warehouse_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT uq_pack_pkg_wh_num UNIQUE (warehouse_id, package_number),
  CONSTRAINT uq_pack_pkg_wh_lpn UNIQUE (warehouse_id, lpn_code),
  CONSTRAINT chk_pack_pkg_status CHECK (status IN ('open', 'sealed', 'voided')),
  CONSTRAINT chk_pack_pkg_weight CHECK (weight_kg IS NULL OR weight_kg > 0),
  CONSTRAINT chk_pack_pkg_dims CHECK (
    (length_cm IS NULL OR length_cm > 0)
    AND (width_cm IS NULL OR width_cm > 0)
    AND (height_cm IS NULL OR height_cm > 0)
  ),
  CONSTRAINT chk_pack_pkg_sealed CHECK (
    status <> 'sealed' OR (sealed_by IS NOT NULL AND sealed_at IS NOT NULL)
  ),
  CONSTRAINT chk_pack_pkg_voided CHECK (
    status <> 'voided'
    OR (voided_by IS NOT NULL AND voided_at IS NOT NULL
        AND void_reason IS NOT NULL AND LENGTH(TRIM(void_reason)) > 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_pack_pkg_task
  ON pack_packages(task_id, status);

CREATE INDEX IF NOT EXISTS idx_pack_pkg_wh_dispatch
  ON pack_packages(warehouse_id, status, order_id)
  WHERE status = 'sealed';

-- 4. Pack Package Items (Item-to-Package Assignment & Idempotent Confirmation)
CREATE TABLE IF NOT EXISTS pack_package_items (
  id UUID PRIMARY KEY,
  package_id UUID NOT NULL REFERENCES pack_packages(id) ON DELETE RESTRICT,
  task_id UUID NOT NULL REFERENCES pack_tasks(id) ON DELETE RESTRICT,
  task_line_id UUID NOT NULL REFERENCES pack_task_lines(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  base_uom VARCHAR(16) NOT NULL,
  packed_qty_base NUMERIC(14, 4) NOT NULL,
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  is_voided BOOLEAN NOT NULL DEFAULT false,
  idempotency_key VARCHAR(128) NOT NULL,
  request_fingerprint VARCHAR(64) NOT NULL,
  packed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  packed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pack_item_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT chk_pack_item_uom CHECK (base_uom IN ('unit', 'kg', 'litre')),
  CONSTRAINT chk_pack_item_qty CHECK (packed_qty_base > 0),
  CONSTRAINT chk_pack_item_serial_qty CHECK (serial_number IS NULL OR packed_qty_base = 1),
  CONSTRAINT chk_pack_item_fingerprint CHECK (LENGTH(request_fingerprint) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pack_items_idempotency
  ON pack_package_items(warehouse_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_pack_items_pkg
  ON pack_package_items(package_id)
  WHERE is_voided = false;

-- 5. Pack Exceptions & Non-Self Resolution
CREATE TABLE IF NOT EXISTS pack_exceptions (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES pack_tasks(id) ON DELETE RESTRICT,
  task_line_id UUID REFERENCES pack_task_lines(id) ON DELETE RESTRICT,
  package_id UUID REFERENCES pack_packages(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  exception_type VARCHAR(32) NOT NULL,
  affected_qty_base NUMERIC(14, 4) NOT NULL,
  reason TEXT NOT NULL,
  resolution_status VARCHAR(32) NOT NULL DEFAULT 'open',
  resolution_action VARCHAR(32),
  reported_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  resolved_at TIMESTAMPTZ,
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_pack_exc_type CHECK (
    exception_type IN ('damaged_at_pack', 'missing_from_tote', 'excess_item', 'sku_mismatch', 'other')
  ),
  CONSTRAINT chk_pack_exc_qty CHECK (affected_qty_base > 0),
  CONSTRAINT chk_pack_exc_status CHECK (
    resolution_status IN ('open', 'short_closed', 'reopened', 'cancelled')
  ),
  CONSTRAINT chk_pack_exc_action CHECK (
    resolution_action IS NULL OR resolution_action IN ('short_close', 'reopen', 'cancel')
  ),
  CONSTRAINT chk_pack_exc_non_self CHECK (
    resolved_by IS NULL OR resolved_by <> reported_by
  ),
  CONSTRAINT chk_pack_exc_resolved CHECK (
    resolution_status = 'open'
    OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL
        AND resolution_notes IS NOT NULL AND LENGTH(TRIM(resolution_notes)) > 0
        AND resolution_action IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_pack_exc_wh_status
  ON pack_exceptions(warehouse_id, resolution_status, created_at);

CREATE INDEX IF NOT EXISTS idx_pack_exc_task
  ON pack_exceptions(task_id, created_at);

-- 6. Immutability Triggers
CREATE OR REPLACE FUNCTION prevent_terminal_pack_task_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('packed', 'cancelled') THEN
    RAISE EXCEPTION 'Terminal pack tasks (packed, cancelled) are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pack_tasks_terminal_immutable ON pack_tasks;
CREATE TRIGGER trg_pack_tasks_terminal_immutable
BEFORE UPDATE OR DELETE ON pack_tasks
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_pack_task_mutation();

CREATE OR REPLACE FUNCTION prevent_voided_pack_package_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Pack packages cannot be deleted.';
  END IF;
  IF OLD.status = 'voided' THEN
    RAISE EXCEPTION 'Voided pack packages are strictly immutable.';
  END IF;
  IF OLD.status = 'sealed' AND NEW.status <> 'voided' THEN
    RAISE EXCEPTION 'Sealed pack packages can only transition to voided before dispatch.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pack_packages_voided_immutable ON pack_packages;
CREATE TRIGGER trg_pack_packages_voided_immutable
BEFORE UPDATE OR DELETE ON pack_packages
FOR EACH ROW EXECUTE FUNCTION prevent_voided_pack_package_mutation();

CREATE OR REPLACE FUNCTION prevent_pack_package_item_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Pack package items cannot be deleted.';
  END IF;
  IF OLD.is_voided = false
     AND NEW.is_voided = true
     AND NEW.package_id = OLD.package_id
     AND NEW.task_id = OLD.task_id
     AND NEW.task_line_id = OLD.task_line_id
     AND NEW.product_id = OLD.product_id
     AND NEW.packed_qty_base = OLD.packed_qty_base
     AND NEW.idempotency_key = OLD.idempotency_key THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Pack package item records are immutable except when voiding their parent package.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pack_package_items_immutable ON pack_package_items;
CREATE TRIGGER trg_pack_package_items_immutable
BEFORE UPDATE OR DELETE ON pack_package_items
FOR EACH ROW EXECUTE FUNCTION prevent_pack_package_item_mutation();
