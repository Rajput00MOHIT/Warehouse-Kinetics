-- WH-15: External Integrations & Automation
-- Additive schema for connectors, encrypted credentials, inbound events,
-- PostgreSQL transactional outbox, and delivery/retry attempt logs.

CREATE TABLE IF NOT EXISTS integration_connectors (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID,
  connector_code VARCHAR(48) NOT NULL,
  name VARCHAR(120) NOT NULL,
  connector_type VARCHAR(24) NOT NULL,
  auth_mode VARCHAR(24) NOT NULL,
  endpoint_url TEXT,
  subscribed_events JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  config_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  disabled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_wh15_conn_wh_code UNIQUE (warehouse_id, connector_code),
  CONSTRAINT fk_wh15_conn_alloc FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_wh15_conn_type CHECK (
    connector_type IN ('inbound_webhook', 'outbound_webhook', 'bidirectional')
  ),
  CONSTRAINT chk_wh15_conn_auth CHECK (
    auth_mode IN ('hmac_sha256', 'api_key', 'hmac_and_api_key')
  ),
  CONSTRAINT chk_wh15_conn_status CHECK (
    status IN ('draft', 'active', 'paused', 'disabled', 'retired')
  ),
  CONSTRAINT chk_wh15_conn_outbound_url CHECK (
    connector_type = 'inbound_webhook' OR (endpoint_url IS NOT NULL AND LENGTH(endpoint_url) > 0)
  )
);

CREATE TABLE IF NOT EXISTS integration_credentials (
  id UUID PRIMARY KEY,
  connector_id UUID NOT NULL REFERENCES integration_connectors(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  credential_kind VARCHAR(24) NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  masked_hint VARCHAR(24) NOT NULL,
  api_key_hash VARCHAR(64),
  encrypted_ciphertext TEXT,
  iv_b64 VARCHAR(32),
  auth_tag_b64 VARCHAR(32),
  master_key_id VARCHAR(32) NOT NULL DEFAULT 'env_v1',
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_wh15_cred_conn_kind_ver UNIQUE (connector_id, credential_kind, key_version),
  CONSTRAINT chk_wh15_cred_kind CHECK (credential_kind IN ('signing_secret', 'api_key')),
  CONSTRAINT chk_wh15_cred_status CHECK (status IN ('active', 'rotating_grace', 'revoked'))
);

CREATE TABLE IF NOT EXISTS integration_inbound_events (
  id UUID PRIMARY KEY,
  connector_id UUID NOT NULL REFERENCES integration_connectors(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID,
  external_event_id VARCHAR(128) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  request_fingerprint VARCHAR(64) NOT NULL,
  signature_status VARCHAR(24) NOT NULL,
  processing_status VARCHAR(24) NOT NULL,
  sanitized_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload JSONB,
  payload_purged_at TIMESTAMPTZ,
  purge_after_at TIMESTAMPTZ NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ,
  target_module VARCHAR(16),
  target_entity_id UUID,
  error_code VARCHAR(48),
  error_message TEXT,
  correlation_id VARCHAR(128) NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at TIMESTAMPTZ,
  replayed_at TIMESTAMPTZ,
  replayed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT uq_wh15_inb_idem UNIQUE (connector_id, external_event_id),
  CONSTRAINT chk_wh15_inb_sig CHECK (signature_status IN ('verified', 'failed_auth', 'failed_replay')),
  CONSTRAINT chk_wh15_inb_proc CHECK (
    processing_status IN ('received', 'accepted', 'processed', 'failed_retryable', 'dead_letter', 'duplicate_ignored')
  )
);

CREATE TABLE IF NOT EXISTS integration_outbound_outbox (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID,
  connector_id UUID NOT NULL REFERENCES integration_connectors(id) ON DELETE RESTRICT,
  event_type VARCHAR(64) NOT NULL,
  event_version INTEGER NOT NULL DEFAULT 1,
  aggregate_type VARCHAR(48) NOT NULL,
  aggregate_id UUID NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  payload JSONB,
  payload_purged_at TIMESTAMPTZ,
  purge_after_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  locked_by VARCHAR(64),
  locked_until TIMESTAMPTZ,
  last_http_status INTEGER,
  last_error TEXT,
  correlation_id VARCHAR(128) NOT NULL,
  delivered_at TIMESTAMPTZ,
  replayed_at TIMESTAMPTZ,
  replayed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_wh15_out_conn_idem UNIQUE (connector_id, idempotency_key),
  CONSTRAINT chk_wh15_out_status CHECK (
    status IN ('pending', 'processing', 'delivered', 'failed_retryable', 'dead_letter')
  ),
  CONSTRAINT chk_wh15_out_attempts CHECK (attempt_count >= 0 AND max_attempts BETWEEN 1 AND 10)
);

CREATE TABLE IF NOT EXISTS integration_delivery_attempts (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  direction VARCHAR(16) NOT NULL,
  event_ref_id UUID NOT NULL,
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  outcome VARCHAR(24) NOT NULL,
  http_status INTEGER,
  error_code VARCHAR(48),
  error_message TEXT,
  duration_ms INTEGER,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_wh15_att_dir CHECK (direction IN ('inbound', 'outbound')),
  CONSTRAINT chk_wh15_att_outcome CHECK (outcome IN ('success', 'transient_failure', 'permanent_failure'))
);

CREATE INDEX IF NOT EXISTS idx_wh15_conn_wh_status
  ON integration_connectors(warehouse_id, status);

CREATE INDEX IF NOT EXISTS idx_wh15_cred_api_hash
  ON integration_credentials(api_key_hash)
  WHERE api_key_hash IS NOT NULL AND status <> 'revoked';

CREATE INDEX IF NOT EXISTS idx_wh15_inb_wh_status
  ON integration_inbound_events(warehouse_id, processing_status, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_wh15_inb_purge
  ON integration_inbound_events(purge_after_at)
  WHERE payload IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_wh15_out_claim
  ON integration_outbound_outbox(next_attempt_at, created_at)
  WHERE status IN ('pending', 'failed_retryable');

CREATE INDEX IF NOT EXISTS idx_wh15_out_wh_status
  ON integration_outbound_outbox(warehouse_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wh15_out_purge
  ON integration_outbound_outbox(purge_after_at)
  WHERE payload IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_wh15_att_ref
  ON integration_delivery_attempts(direction, event_ref_id, attempt_number);
