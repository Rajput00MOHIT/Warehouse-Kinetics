-- WH-11: Dispatch / Shipping
-- Target: PostgreSQL 16+

-- 1. Optional Dispatch Loads / Manifests (1:N shipments per load)
CREATE TABLE IF NOT EXISTS dispatch_loads (
  id UUID PRIMARY KEY,
  load_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  dispatch_location_id UUID,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  carrier_name VARCHAR(120),
  service_level VARCHAR(64),
  vehicle_number VARCHAR(64),
  driver_name VARCHAR(120),
  tracking_reference VARCHAR(120),
  handover_notes TEXT,
  dispatched_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  dispatched_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  idempotency_key VARCHAR(128),
  request_fingerprint VARCHAR(64),
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_dispatch_loads_loc FOREIGN KEY (dispatch_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT uq_dispatch_loads_wh_num UNIQUE (warehouse_id, load_number),
  CONSTRAINT chk_dispatch_loads_status CHECK (
    status IN ('draft', 'loading', 'dispatched', 'cancelled')
  ),
  CONSTRAINT chk_dispatch_loads_dispatched CHECK (
    status <> 'dispatched' OR (dispatched_by IS NOT NULL AND dispatched_at IS NOT NULL)
  ),
  CONSTRAINT chk_dispatch_loads_cancel CHECK (
    status <> 'cancelled'
    OR (cancel_reason IS NOT NULL AND LENGTH(TRIM(cancel_reason)) > 0
        AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
  ),
  CONSTRAINT chk_dispatch_loads_fingerprint CHECK (
    idempotency_key IS NULL OR request_fingerprint IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_dispatch_loads_wh_status
  ON dispatch_loads(warehouse_id, status, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS uq_dispatch_loads_idempotency
  ON dispatch_loads(warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2. Shipments (1:1 active shipment per outbound_order)
CREATE TABLE IF NOT EXISTS shipments (
  id UUID PRIMARY KEY,
  shipment_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  order_id UUID NOT NULL,
  pack_task_id UUID NOT NULL REFERENCES pack_tasks(id) ON DELETE RESTRICT,
  load_id UUID REFERENCES dispatch_loads(id) ON DELETE RESTRICT,
  dispatch_location_id UUID,
  status VARCHAR(24) NOT NULL DEFAULT 'staged',
  consignee_name VARCHAR(160),
  consignee_phone VARCHAR(40),
  consignee_email VARCHAR(160),
  delivery_address_line1 VARCHAR(200),
  delivery_address_line2 VARCHAR(200),
  delivery_city VARCHAR(100),
  delivery_state VARCHAR(100),
  delivery_postal_code VARCHAR(32),
  delivery_country VARCHAR(64),
  carrier_name VARCHAR(120),
  service_level VARCHAR(64),
  tracking_number VARCHAR(128),
  vehicle_number VARCHAR(64),
  driver_name VARCHAR(120),
  handover_notes TEXT,
  assigned_to UUID REFERENCES users(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  dispatched_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  dispatched_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  idempotency_key VARCHAR(128),
  request_fingerprint VARCHAR(64),
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_shipments_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_shipments_order_tenant FOREIGN KEY (order_id, warehouse_id, client_id)
    REFERENCES outbound_orders(id, warehouse_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_shipments_loc FOREIGN KEY (dispatch_location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT uq_shipments_wh_num UNIQUE (warehouse_id, shipment_number),
  CONSTRAINT chk_shipments_status CHECK (
    status IN ('staged', 'loading', 'dispatched', 'exception_hold', 'cancelled')
  ),
  CONSTRAINT chk_shipments_dispatched CHECK (
    status <> 'dispatched' OR (dispatched_by IS NOT NULL AND dispatched_at IS NOT NULL)
  ),
  CONSTRAINT chk_shipments_cancel CHECK (
    status <> 'cancelled'
    OR (cancel_reason IS NOT NULL AND LENGTH(TRIM(cancel_reason)) > 0
        AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
  ),
  CONSTRAINT chk_shipments_fingerprint CHECK (
    idempotency_key IS NULL OR request_fingerprint IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_shipments_active_order
  ON shipments(order_id)
  WHERE status <> 'cancelled';

CREATE INDEX IF NOT EXISTS idx_shipments_wh_status
  ON shipments(warehouse_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_shipments_load
  ON shipments(load_id)
  WHERE load_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_shipments_idempotency
  ON shipments(warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 3. Shipment Packages (1:N sealed packages per shipment; max 1 active shipment per package)
CREATE TABLE IF NOT EXISTS shipment_packages (
  id UUID PRIMARY KEY,
  shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT,
  package_id UUID NOT NULL REFERENCES pack_packages(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  lpn_code VARCHAR(64) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  verified_lpn_code VARCHAR(64),
  verified_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_shipment_pkg_pair UNIQUE (shipment_id, package_id),
  CONSTRAINT chk_shipment_pkg_verified CHECK (
    verified_by IS NULL OR (verified_at IS NOT NULL AND verified_lpn_code IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_shipment_pkg_active
  ON shipment_packages(package_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_shipment_pkg_shipment
  ON shipment_packages(shipment_id, is_active);

-- 4. Dispatch Exceptions & Non-Self Resolution
CREATE TABLE IF NOT EXISTS dispatch_exceptions (
  id UUID PRIMARY KEY,
  shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT,
  package_id UUID REFERENCES pack_packages(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  exception_type VARCHAR(32) NOT NULL,
  reason TEXT NOT NULL,
  resolution_status VARCHAR(32) NOT NULL DEFAULT 'open',
  resolution_action VARCHAR(32),
  reported_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  resolved_at TIMESTAMPTZ,
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_dispatch_exc_type CHECK (
    exception_type IN ('damaged_at_dock', 'missing_package', 'lpn_mismatch', 'carrier_no_show', 'failed_handover', 'other')
  ),
  CONSTRAINT chk_dispatch_exc_status CHECK (
    resolution_status IN ('open', 'reopened', 'cancelled')
  ),
  CONSTRAINT chk_dispatch_exc_action CHECK (
    resolution_action IS NULL OR resolution_action IN ('reopen', 'cancel')
  ),
  CONSTRAINT chk_dispatch_exc_non_self CHECK (
    resolved_by IS NULL OR resolved_by <> reported_by
  ),
  CONSTRAINT chk_dispatch_exc_resolved CHECK (
    resolution_status = 'open'
    OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL
        AND resolution_notes IS NOT NULL AND LENGTH(TRIM(resolution_notes)) > 0
        AND resolution_action IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_dispatch_exc_wh_status
  ON dispatch_exceptions(warehouse_id, resolution_status, created_at);

CREATE INDEX IF NOT EXISTS idx_dispatch_exc_shipment
  ON dispatch_exceptions(shipment_id, created_at);

-- 5. Immutability Triggers
CREATE OR REPLACE FUNCTION prevent_terminal_shipment_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('dispatched', 'cancelled') THEN
    RAISE EXCEPTION 'Terminal shipments (dispatched, cancelled) are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_shipments_terminal_immutable ON shipments;
CREATE TRIGGER trg_shipments_terminal_immutable
BEFORE UPDATE OR DELETE ON shipments
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_shipment_mutation();

CREATE OR REPLACE FUNCTION prevent_terminal_dispatch_load_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('dispatched', 'cancelled') THEN
    RAISE EXCEPTION 'Terminal dispatch loads (dispatched, cancelled) are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_dispatch_loads_terminal_immutable ON dispatch_loads;
CREATE TRIGGER trg_dispatch_loads_terminal_immutable
BEFORE UPDATE OR DELETE ON dispatch_loads
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_dispatch_load_mutation();

CREATE OR REPLACE FUNCTION prevent_shipment_package_mutation()
RETURNS TRIGGER AS $$
DECLARE
  parent_status VARCHAR(24);
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Shipment package records cannot be deleted.';
  END IF;
  IF OLD.is_active = false THEN
    RAISE EXCEPTION 'Inactive shipment package records are immutable.';
  END IF;
  SELECT status INTO parent_status FROM shipments WHERE id = OLD.shipment_id;
  IF parent_status = 'dispatched' THEN
    RAISE EXCEPTION 'Dispatched shipment package records are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_shipment_packages_immutable ON shipment_packages;
CREATE TRIGGER trg_shipment_packages_immutable
BEFORE UPDATE OR DELETE ON shipment_packages
FOR EACH ROW EXECUTE FUNCTION prevent_shipment_package_mutation();
