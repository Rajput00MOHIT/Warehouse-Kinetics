-- WMS-REVERSE01: Carrier-Linked Reverse Logistics, Return Pickup & Tracking
-- Target: PostgreSQL 16+

-- 1. Link Gate Passes to RMA requests (additive, nullable)
ALTER TABLE gate_passes
  ADD COLUMN IF NOT EXISTS rma_id UUID REFERENCES rma_requests(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_gate_passes_rma
  ON gate_passes(rma_id)
  WHERE rma_id IS NOT NULL;

-- 2. Reverse Shipments (connects authorized RMA to carrier pickup & warehouse arrival)
CREATE TABLE IF NOT EXISTS reverse_shipments (
  id UUID PRIMARY KEY,
  reverse_shipment_number VARCHAR(48) NOT NULL,
  rma_id UUID NOT NULL REFERENCES rma_requests(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  order_id UUID REFERENCES outbound_orders(id) ON DELETE SET NULL,
  carrier_account_id UUID REFERENCES carrier_accounts(id) ON DELETE RESTRICT,
  provider_code VARCHAR(32) NOT NULL,
  service_code VARCHAR(64) NOT NULL,
  execution_mode VARCHAR(24) NOT NULL DEFAULT 'sandbox_fixture',
  carrier_order_ref VARCHAR(128),
  carrier_shipment_ref VARCHAR(128),
  awb_tracking_number VARCHAR(128),
  booking_status VARCHAR(24) NOT NULL DEFAULT 'booked',
  pickup_status VARCHAR(32) NOT NULL DEFAULT 'pickup_requested',
  warehouse_arrival_status VARCHAR(24) NOT NULL DEFAULT 'not_arrived',
  gate_pass_id UUID REFERENCES gate_passes(id) ON DELETE SET NULL,
  pickup_contact_name VARCHAR(120) NOT NULL,
  pickup_contact_phone VARCHAR(32),
  pickup_address_line1 TEXT NOT NULL,
  pickup_city VARCHAR(80) NOT NULL,
  pickup_state VARCHAR(80) NOT NULL,
  pickup_postal_code VARCHAR(24) NOT NULL,
  pickup_country VARCHAR(8) NOT NULL DEFAULT 'IN',
  package_count INTEGER NOT NULL DEFAULT 1,
  weight_kg NUMERIC(10, 3) NOT NULL DEFAULT 1.000,
  length_cm NUMERIC(10, 2),
  width_cm NUMERIC(10, 2),
  height_cm NUMERIC(10, 2),
  scheduled_pickup_date DATE,
  label_format VARCHAR(16),
  label_payload TEXT,
  label_url TEXT,
  label_reprint_count INTEGER NOT NULL DEFAULT 0,
  quoted_rate NUMERIC(12, 2),
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  idempotency_key VARCHAR(128) NOT NULL,
  raw_response JSONB,
  error_message TEXT,
  booked_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  booked_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_reverse_ship_wh_num UNIQUE (warehouse_id, reverse_shipment_number),
  CONSTRAINT uq_reverse_ship_idem UNIQUE (warehouse_id, idempotency_key),
  CONSTRAINT chk_reverse_booking_status CHECK (
    booking_status IN ('draft', 'booked', 'label_ready', 'cancelled', 'failed')
  ),
  CONSTRAINT chk_reverse_pickup_status CHECK (
    pickup_status IN (
      'pending',
      'pickup_requested',
      'pickup_scheduled',
      'pickup_assigned',
      'picked_up',
      'in_transit',
      'arrived_at_facility',
      'out_for_delivery',
      'delivered_to_warehouse',
      'pickup_failed',
      'delivery_failed',
      'returned_to_origin',
      'cancelled'
    )
  ),
  CONSTRAINT chk_reverse_arrival_status CHECK (
    warehouse_arrival_status IN (
      'not_arrived',
      'carrier_delivered',
      'gate_checked_in',
      'receiving_started',
      'received'
    )
  ),
  CONSTRAINT chk_reverse_pkg_weight CHECK (package_count > 0 AND weight_kg > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_reverse_ship_active_rma
  ON reverse_shipments(rma_id)
  WHERE booking_status IN ('draft', 'booked', 'label_ready');

CREATE INDEX IF NOT EXISTS idx_reverse_ship_wh_status
  ON reverse_shipments(warehouse_id, pickup_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reverse_ship_awb
  ON reverse_shipments(awb_tracking_number)
  WHERE awb_tracking_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reverse_ship_client
  ON reverse_shipments(client_id, created_at DESC);

-- 3. Normalized Reverse Tracking Events (Deduplicated by provider_event_id)
CREATE TABLE IF NOT EXISTS reverse_tracking_events (
  id UUID PRIMARY KEY,
  reverse_shipment_id UUID NOT NULL REFERENCES reverse_shipments(id) ON DELETE CASCADE,
  rma_id UUID NOT NULL REFERENCES rma_requests(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  provider_code VARCHAR(32) NOT NULL,
  provider_event_id VARCHAR(128) NOT NULL,
  canonical_status VARCHAR(32) NOT NULL,
  raw_status VARCHAR(64) NOT NULL,
  location_text VARCHAR(160),
  description TEXT,
  event_timestamp TIMESTAMPTZ NOT NULL,
  source VARCHAR(24) NOT NULL,
  raw_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_reverse_event_dedup UNIQUE (reverse_shipment_id, provider_event_id),
  CONSTRAINT chk_reverse_event_status CHECK (
    canonical_status IN (
      'pending',
      'pickup_requested',
      'pickup_scheduled',
      'pickup_assigned',
      'picked_up',
      'in_transit',
      'arrived_at_facility',
      'out_for_delivery',
      'delivered_to_warehouse',
      'pickup_failed',
      'delivery_failed',
      'returned_to_origin',
      'cancelled'
    )
  ),
  CONSTRAINT chk_reverse_event_source CHECK (
    source IN ('booking', 'webhook', 'poll', 'manual')
  )
);

CREATE INDEX IF NOT EXISTS idx_reverse_events_ship
  ON reverse_tracking_events(reverse_shipment_id, event_timestamp DESC);
