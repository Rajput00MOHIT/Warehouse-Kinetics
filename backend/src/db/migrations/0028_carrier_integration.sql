-- WMS-CARRIER01: Carrier Integration, Shipment Booking & Tracking Synchronization
-- Target: PostgreSQL 16+

-- 1. Carrier Account Configuration (Warehouse-Scoped, AES-256-GCM Encrypted Credentials)
CREATE TABLE IF NOT EXISTS carrier_accounts (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  connector_id UUID REFERENCES integration_connectors(id) ON DELETE SET NULL,
  provider_code VARCHAR(32) NOT NULL,
  account_name VARCHAR(120) NOT NULL,
  account_code VARCHAR(48) NOT NULL,
  environment VARCHAR(16) NOT NULL DEFAULT 'sandbox',
  encrypted_credentials TEXT,
  iv_b64 VARCHAR(32),
  auth_tag_b64 VARCHAR(32),
  masked_hint VARCHAR(32),
  webhook_secret_ciphertext TEXT,
  webhook_secret_iv VARCHAR(32),
  webhook_secret_tag VARCHAR(32),
  default_service_code VARCHAR(64),
  supported_services JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_carrier_acct_wh_code UNIQUE (warehouse_id, account_code),
  CONSTRAINT chk_carrier_provider CHECK (
    provider_code IN ('shiprocket', 'delhivery', 'bluedart', 'dhl', 'fedex')
  ),
  CONSTRAINT chk_carrier_env CHECK (environment IN ('sandbox', 'production'))
);

CREATE INDEX IF NOT EXISTS idx_carrier_accounts_wh ON carrier_accounts(warehouse_id, is_active);

-- 2. Carrier Shipment Bookings (1 active booking per shipment, idempotent)
CREATE TABLE IF NOT EXISTS carrier_bookings (
  id UUID PRIMARY KEY,
  shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL,
  carrier_account_id UUID NOT NULL REFERENCES carrier_accounts(id) ON DELETE RESTRICT,
  provider_code VARCHAR(32) NOT NULL,
  service_code VARCHAR(64) NOT NULL,
  execution_mode VARCHAR(24) NOT NULL DEFAULT 'sandbox_fixture',
  carrier_order_ref VARCHAR(128),
  carrier_shipment_ref VARCHAR(128),
  awb_tracking_number VARCHAR(128),
  booking_status VARCHAR(24) NOT NULL DEFAULT 'booked',
  carrier_tracking_status VARCHAR(32) NOT NULL DEFAULT 'shipment_created',
  label_url TEXT,
  label_format VARCHAR(16),
  label_payload TEXT,
  quoted_rate NUMERIC(12, 2),
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  idempotency_key VARCHAR(128) NOT NULL,
  raw_response JSONB,
  error_message TEXT,
  booked_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  booked_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_at TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_carrier_booking_idem UNIQUE (warehouse_id, idempotency_key),
  CONSTRAINT chk_carrier_booking_status CHECK (
    booking_status IN ('booked', 'label_ready', 'cancelled', 'failed')
  ),
  CONSTRAINT chk_carrier_tracking_status CHECK (
    carrier_tracking_status IN (
      'shipment_created', 'picked_up', 'in_transit', 'arrived_at_facility',
      'out_for_delivery', 'delivered', 'delivery_attempted',
      'delivery_exception', 'returned_to_origin', 'cancelled'
    )
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_carrier_booking_active_shipment
  ON carrier_bookings(shipment_id)
  WHERE booking_status IN ('booked', 'label_ready');

CREATE INDEX IF NOT EXISTS idx_carrier_bookings_wh_status
  ON carrier_bookings(warehouse_id, booking_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_carrier_bookings_awb
  ON carrier_bookings(awb_tracking_number)
  WHERE awb_tracking_number IS NOT NULL;

-- 3. Normalized Carrier Tracking Events (Deduplicated by provider_event_id)
CREATE TABLE IF NOT EXISTS carrier_tracking_events (
  id UUID PRIMARY KEY,
  booking_id UUID NOT NULL REFERENCES carrier_bookings(id) ON DELETE CASCADE,
  shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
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
  CONSTRAINT uq_carrier_event_dedup UNIQUE (booking_id, provider_event_id),
  CONSTRAINT chk_carrier_event_status CHECK (
    canonical_status IN (
      'shipment_created', 'picked_up', 'in_transit', 'arrived_at_facility',
      'out_for_delivery', 'delivered', 'delivery_attempted',
      'delivery_exception', 'returned_to_origin', 'cancelled'
    )
  ),
  CONSTRAINT chk_carrier_event_source CHECK (
    source IN ('booking', 'webhook', 'poll', 'manual')
  )
);

CREATE INDEX IF NOT EXISTS idx_carrier_events_shipment
  ON carrier_tracking_events(shipment_id, event_timestamp DESC);
