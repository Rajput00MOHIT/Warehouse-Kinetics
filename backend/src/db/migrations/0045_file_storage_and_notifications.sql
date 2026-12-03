-- GAP-05 & GAP-06: Reusable Binary File Storage & Notification Delivery Outbox
-- Target: PostgreSQL 16+

CREATE TABLE IF NOT EXISTS stored_files (
  id UUID PRIMARY KEY,
  storage_provider VARCHAR(32) NOT NULL DEFAULT 'local' CHECK (storage_provider IN ('local', 's3')),
  object_key VARCHAR(512) NOT NULL UNIQUE,
  original_filename VARCHAR(255) NOT NULL,
  sanitized_filename VARCHAR(255) NOT NULL,
  mime_type VARCHAR(128) NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256 VARCHAR(64) NOT NULL,
  entity_type VARCHAR(64) NOT NULL CHECK (
    entity_type IN (
      'product_media',
      'damage_evidence',
      'rma_evidence',
      'client_document',
      'receiving_photo',
      'operational_attachment'
    )
  ),
  entity_id UUID,
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'stored' CHECK (status IN ('stored', 'deleted', 'failed')),
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_stored_files_entity ON stored_files(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_stored_files_scope ON stored_files(client_id, warehouse_id);

CREATE TABLE IF NOT EXISTS notification_templates (
  id UUID PRIMARY KEY,
  event_type VARCHAR(64) NOT NULL,
  channel VARCHAR(24) NOT NULL CHECK (channel IN ('in_app', 'email', 'sms', 'push')),
  subject_template TEXT,
  body_template TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (event_type, channel)
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type VARCHAR(64) NOT NULL,
  channel VARCHAR(24) NOT NULL CHECK (channel IN ('in_app', 'email', 'sms', 'push')),
  enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, event_type, channel)
);

CREATE TABLE IF NOT EXISTS notification_outbox (
  id UUID PRIMARY KEY,
  idempotency_key VARCHAR(160) NOT NULL UNIQUE,
  event_type VARCHAR(64) NOT NULL,
  channel VARCHAR(24) NOT NULL CHECK (channel IN ('in_app', 'email', 'sms', 'push')),
  recipient_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  recipient_address VARCHAR(255),
  subject TEXT,
  body TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'sent', 'failed', 'skipped_unconfigured')
  ),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  next_retry_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_status ON notification_outbox(status, next_retry_at);

CREATE TABLE IF NOT EXISTS notification_delivery_attempts (
  id UUID PRIMARY KEY,
  outbox_id UUID NOT NULL REFERENCES notification_outbox(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  provider VARCHAR(64) NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('sent', 'failed', 'skipped_unconfigured')),
  response_code VARCHAR(32),
  error_message TEXT,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
