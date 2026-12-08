-- Step D01: Add causation_id and correlation/causation index to integration_outbound_outbox
ALTER TABLE integration_outbound_outbox
  ADD COLUMN IF NOT EXISTS causation_id VARCHAR(128);

CREATE INDEX IF NOT EXISTS idx_wh15_out_correlation
  ON integration_outbound_outbox (correlation_id, causation_id);
