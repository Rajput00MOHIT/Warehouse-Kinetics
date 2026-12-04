-- Migration 0048: Postgres-backed background job scheduler state

CREATE TABLE IF NOT EXISTS scheduled_jobs (
  job_key TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  interval_ms INTEGER NOT NULL CHECK (interval_ms >= 1000),
  enabled BOOLEAN NOT NULL DEFAULT true,
  next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_run_at TIMESTAMPTZ,
  last_status TEXT CHECK (last_status IN ('succeeded', 'failed')),
  last_error TEXT,
  last_duration_ms INTEGER,
  last_result JSONB,
  locked_by TEXT,
  locked_until TIMESTAMPTZ,
  run_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_due
  ON scheduled_jobs (enabled, next_run_at)
  WHERE enabled = true;

INSERT INTO scheduled_jobs (job_key, description, interval_ms, enabled, next_run_at)
VALUES
  ('wh15.outbox_dispatch', 'Deliver pending outbound webhook events and retry failed deliveries', 60000, true, NOW()),
  ('wh13.storage_snapshot', 'Capture daily storage utilization snapshots for active warehouses', 86400000, true, NOW()),
  ('wh07.replenishment_scan', 'Evaluate pick-face replenishment thresholds across active warehouses', 900000, true, NOW()),
  ('wh06.count_policy_check', 'Check active cycle-count policies and record due count reminders', 3600000, true, NOW()),
  ('gate.dwell_alerts', 'Detect vehicles exceeding dock/yard dwell threshold (4 hours)', 900000, true, NOW()),
  ('wh05.expiry_warnings', 'Scan inventory balances expiring within 30 days', 21600000, true, NOW())
ON CONFLICT (job_key) DO NOTHING;
