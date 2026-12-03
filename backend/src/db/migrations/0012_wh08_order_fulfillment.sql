-- WH-08: Order & Fulfillment
-- Target: PostgreSQL 16+

-- 1. Outbound Orders
CREATE TABLE IF NOT EXISTS outbound_orders (
  id UUID PRIMARY KEY,
  order_number VARCHAR(48) NOT NULL,
  order_reference VARCHAR(64) NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  allow_partial_allocation BOOLEAN NOT NULL DEFAULT true,
  shipping_notes TEXT,
  cancel_reason TEXT,
  cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_at TIMESTAMPTZ,
  released_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  released_at TIMESTAMPTZ,
  idempotency_key VARCHAR(128),
  request_fingerprint VARCHAR(64),
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_outbound_orders_wh_num UNIQUE (warehouse_id, order_number),
  CONSTRAINT uq_outbound_orders_wh_client_ref UNIQUE (warehouse_id, client_id, order_reference),
  CONSTRAINT uq_outbound_orders_id_wh_client UNIQUE (id, warehouse_id, client_id),
  CONSTRAINT fk_outbound_orders_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_outbound_orders_status CHECK (
    status IN ('draft', 'confirmed', 'allocated', 'partially_allocated', 'backordered', 'released_to_picking', 'cancelled')
  ),
  CONSTRAINT chk_outbound_orders_priority CHECK (
    priority IN ('normal', 'high', 'urgent')
  ),
  CONSTRAINT chk_outbound_orders_cancel CHECK (
    status <> 'cancelled'
    OR (cancel_reason IS NOT NULL AND LENGTH(TRIM(cancel_reason)) > 0 AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
  ),
  CONSTRAINT chk_outbound_orders_released CHECK (
    status <> 'released_to_picking'
    OR (released_by IS NOT NULL AND released_at IS NOT NULL)
  ),
  CONSTRAINT chk_outbound_orders_fingerprint CHECK (
    idempotency_key IS NULL OR request_fingerprint IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_outbound_orders_idempotency
  ON outbound_orders(warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_outbound_orders_wh_status
  ON outbound_orders(warehouse_id, status, priority, created_at);

-- 2. Outbound Order Lines
CREATE TABLE IF NOT EXISTS outbound_order_lines (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL,
  line_number INTEGER NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  ordered_uom_code VARCHAR(24) NOT NULL,
  uom_multiplier_snapshot NUMERIC(14, 4) NOT NULL,
  ordered_qty NUMERIC(14, 4) NOT NULL,
  ordered_base_qty NUMERIC(14, 4) NOT NULL,
  allocated_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  requested_batch_number VARCHAR(100),
  requested_serial_number VARCHAR(128),
  line_status VARCHAR(24) NOT NULL DEFAULT 'open',
  shelf_life_override_requested_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  shelf_life_override_requested_at TIMESTAMPTZ,
  shelf_life_override_approved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  shelf_life_override_approved_at TIMESTAMPTZ,
  shelf_life_override_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_outbound_lines_order_num UNIQUE (order_id, line_number),
  CONSTRAINT uq_outbound_lines_id_wh_client UNIQUE (id, warehouse_id, client_id),
  CONSTRAINT fk_outbound_lines_order_tenant FOREIGN KEY (order_id, warehouse_id, client_id)
    REFERENCES outbound_orders(id, warehouse_id, client_id) ON DELETE CASCADE,
  CONSTRAINT fk_outbound_lines_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_outbound_lines_uom FOREIGN KEY (product_id, ordered_uom_code)
    REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT,
  CONSTRAINT chk_outbound_lines_qtys CHECK (
    uom_multiplier_snapshot > 0
    AND ordered_qty > 0
    AND ordered_base_qty > 0
    AND allocated_base_qty >= 0
    AND allocated_base_qty <= ordered_base_qty
  ),
  CONSTRAINT chk_outbound_lines_status CHECK (
    line_status IN ('open', 'allocated', 'partially_allocated', 'backordered', 'released', 'cancelled')
  ),
  CONSTRAINT chk_outbound_line_non_self_override CHECK (
    shelf_life_override_approved_by IS NULL OR shelf_life_override_approved_by <> shelf_life_override_requested_by
  ),
  CONSTRAINT chk_outbound_line_override_complete CHECK (
    shelf_life_override_approved_by IS NULL
    OR (
      shelf_life_override_requested_by IS NOT NULL
      AND shelf_life_override_approved_at IS NOT NULL
      AND shelf_life_override_reason IS NOT NULL
      AND LENGTH(TRIM(shelf_life_override_reason)) > 0
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_outbound_lines_sku_status
  ON outbound_order_lines(warehouse_id, client_id, product_id, line_status);

-- 3. Order Allocations
CREATE TABLE IF NOT EXISTS order_allocations (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL,
  order_line_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
  balance_id UUID NOT NULL REFERENCES inventory_balances(id) ON DELETE RESTRICT,
  stock_state VARCHAR(16) NOT NULL DEFAULT 'available',
  batch_number VARCHAR(100),
  serial_number VARCHAR(128),
  expiry_date DATE,
  allocated_base_qty NUMERIC(14, 4) NOT NULL,
  picked_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'reserved',
  allocated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  allocated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  released_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  released_at TIMESTAMPTZ,
  CONSTRAINT fk_order_alloc_order_tenant FOREIGN KEY (order_id, warehouse_id, client_id)
    REFERENCES outbound_orders(id, warehouse_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_alloc_line_tenant FOREIGN KEY (order_line_id, warehouse_id, client_id)
    REFERENCES outbound_order_lines(id, warehouse_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_alloc_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_alloc_location FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_order_alloc_state_avail CHECK (stock_state = 'available'),
  CONSTRAINT chk_order_alloc_qtys CHECK (
    allocated_base_qty > 0
    AND picked_base_qty >= 0
    AND picked_base_qty <= allocated_base_qty
  ),
  CONSTRAINT chk_order_alloc_serial_qty CHECK (
    serial_number IS NULL OR allocated_base_qty = 1
  ),
  CONSTRAINT chk_order_alloc_status CHECK (
    status IN ('reserved', 'unreserved', 'released_to_picking', 'partially_picked', 'picked', 'short_closed')
  ),
  CONSTRAINT chk_order_alloc_unreserved CHECK (
    status <> 'unreserved' OR (released_by IS NOT NULL AND released_at IS NOT NULL AND picked_base_qty = 0)
  ),
  CONSTRAINT chk_order_alloc_picked_status CHECK (
    status <> 'picked' OR picked_base_qty = allocated_base_qty
  )
);

CREATE INDEX IF NOT EXISTS idx_order_alloc_order_status
  ON order_allocations(order_id, status);

CREATE INDEX IF NOT EXISTS idx_order_alloc_balance_active
  ON order_allocations(balance_id)
  WHERE status IN ('reserved', 'released_to_picking', 'partially_picked');

CREATE UNIQUE INDEX IF NOT EXISTS uq_order_alloc_active_serial
  ON order_allocations(client_id, product_id, serial_number)
  WHERE serial_number IS NOT NULL AND status IN ('reserved', 'released_to_picking', 'partially_picked');

-- 4. Immutable Reservation Events
CREATE TABLE IF NOT EXISTS reservation_events (
  id UUID PRIMARY KEY,
  event_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL,
  client_id UUID NOT NULL,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
  balance_id UUID NOT NULL REFERENCES inventory_balances(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES outbound_orders(id) ON DELETE RESTRICT,
  order_line_id UUID NOT NULL REFERENCES outbound_order_lines(id) ON DELETE RESTRICT,
  allocation_id UUID NOT NULL REFERENCES order_allocations(id) ON DELETE RESTRICT,
  event_type VARCHAR(16) NOT NULL,
  qty_delta_base NUMERIC(14, 4) NOT NULL,
  reserved_after_base NUMERIC(14, 4) NOT NULL,
  reason_notes TEXT,
  idempotency_key VARCHAR(128),
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  actor_role VARCHAR(48) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_res_events_wh_num UNIQUE (warehouse_id, event_number),
  CONSTRAINT chk_res_events_signed_delta CHECK (
    (event_type = 'allocate' AND qty_delta_base > 0)
    OR (event_type = 'release' AND qty_delta_base < 0)
  ),
  CONSTRAINT chk_res_events_after_non_neg CHECK (reserved_after_base >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_res_events_wh_idempotency
  ON reservation_events(warehouse_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_res_events_order
  ON reservation_events(order_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_res_events_balance
  ON reservation_events(balance_id, created_at ASC);

-- 5. Immutability Triggers
CREATE OR REPLACE FUNCTION prevent_terminal_outbound_order_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('released_to_picking', 'cancelled') THEN
    RAISE EXCEPTION 'Terminal or released outbound orders (released_to_picking, cancelled) are immutable in WH-08.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_outbound_orders_terminal_immutable ON outbound_orders;
CREATE TRIGGER trg_outbound_orders_terminal_immutable
BEFORE UPDATE OR DELETE ON outbound_orders
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_outbound_order_mutation();

CREATE OR REPLACE FUNCTION prevent_terminal_order_allocation_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('unreserved', 'picked', 'short_closed') THEN
    RAISE EXCEPTION 'Terminal order allocations (unreserved, picked, short_closed) are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_order_allocations_terminal_immutable ON order_allocations;
CREATE TRIGGER trg_order_allocations_terminal_immutable
BEFORE UPDATE OR DELETE ON order_allocations
FOR EACH ROW EXECUTE FUNCTION prevent_terminal_order_allocation_mutation();

CREATE OR REPLACE FUNCTION prevent_reservation_event_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Reservation events are strictly append-only and immutable.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_reservation_events_immutable ON reservation_events;
CREATE TRIGGER trg_reservation_events_immutable
BEFORE UPDATE OR DELETE ON reservation_events
FOR EACH ROW EXECUTE FUNCTION prevent_reservation_event_mutation();
