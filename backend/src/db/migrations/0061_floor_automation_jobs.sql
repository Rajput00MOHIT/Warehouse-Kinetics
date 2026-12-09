-- Migration 0061: Floor automation scheduled jobs (Order Promise, Auto-Wave Release, Auto-Slotting)

INSERT INTO scheduled_jobs (job_key, description, interval_ms, enabled, next_run_at)
VALUES
  (
    'wh08.auto_promise_eval',
    'Re-evaluate capacity-deferred outbound orders across active warehouses',
    600000,
    true,
    NOW()
  ),
  (
    'wh09.auto_wave_release',
    'Auto-group allocated un-waved outbound orders into pick waves and release',
    900000,
    true,
    NOW()
  ),
  (
    'wh07.auto_slotting_rebalance',
    'Run daily 30-day velocity slotting analysis across active warehouses',
    86400000,
    true,
    NOW()
  )
ON CONFLICT (job_key) DO NOTHING;
