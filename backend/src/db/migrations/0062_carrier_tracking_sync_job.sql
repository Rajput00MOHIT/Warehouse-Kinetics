-- Migration 0062: Automated carrier tracking sync scheduled job

INSERT INTO scheduled_jobs (job_key, description, interval_ms, enabled, next_run_at)
VALUES (
  'carrier.tracking_sync',
  'Poll active carrier bookings and sync live shipment tracking milestones',
  1800000,
  true,
  NOW()
)
ON CONFLICT (job_key) DO NOTHING;
