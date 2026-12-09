-- Migration 0060: Contract default tax rate, auto-billing toggle, and WH-13 automation jobs

ALTER TABLE client_contracts
  ADD COLUMN IF NOT EXISTS default_tax_rate_percent NUMERIC(6, 4),
  ADD COLUMN IF NOT EXISTS auto_billing_enabled BOOLEAN NOT NULL DEFAULT true;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_contract_default_tax_pct'
  ) THEN
    ALTER TABLE client_contracts
      ADD CONSTRAINT chk_contract_default_tax_pct
      CHECK (default_tax_rate_percent IS NULL OR (default_tax_rate_percent >= 0 AND default_tax_rate_percent <= 100));
  END IF;
END $$;

INSERT INTO scheduled_jobs (job_key, description, interval_ms, enabled, next_run_at)
VALUES
  (
    'wh13.auto_rerate_held',
    'Automatically re-rate held_missing_rate billable events once matching rate rules exist',
    900000,
    true,
    NOW()
  ),
  (
    'wh13.auto_billing_run',
    'Automatically prepare monthly draft billing runs and statements for active contracts',
    86400000,
    true,
    NOW()
  )
ON CONFLICT (job_key) DO NOTHING;
