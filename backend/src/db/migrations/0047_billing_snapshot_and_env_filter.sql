-- 0047_billing_snapshot_and_env_filter.sql
-- Track billed storage snapshots per billing run and persist environment_filter on billable events.

ALTER TABLE billing_storage_snapshots
  ADD COLUMN IF NOT EXISTS billing_run_id UUID REFERENCES billing_runs(id);

CREATE INDEX IF NOT EXISTS idx_billing_storage_snapshots_unbilled
  ON billing_storage_snapshots(warehouse_id, client_id, snapshot_date_utc)
  WHERE billing_run_id IS NULL AND is_billable_state = true;

ALTER TABLE billable_events
  ADD COLUMN IF NOT EXISTS environment_filter VARCHAR(32);
