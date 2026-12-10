-- Migration 0064: Operational Guidance first-login orientation acknowledgement timestamp
-- Rollback: ALTER TABLE users DROP COLUMN IF EXISTS orientation_acknowledged_at;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS orientation_acknowledged_at TIMESTAMPTZ;
