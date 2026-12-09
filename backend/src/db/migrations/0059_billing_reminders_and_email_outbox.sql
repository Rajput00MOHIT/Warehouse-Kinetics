-- Migration 0059: Billing statement payment tracking & overdue reminder scheduler job

ALTER TABLE billing_statements
  ADD COLUMN IF NOT EXISTS payment_status VARCHAR(24) NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS due_date_utc TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_reminder_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminder_count INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_bill_stmt_payment_status'
  ) THEN
    ALTER TABLE billing_statements
      ADD CONSTRAINT chk_bill_stmt_payment_status
      CHECK (payment_status IN ('unpaid', 'partially_paid', 'paid'));
  END IF;
END $$;

UPDATE billing_statements
SET due_date_utc = COALESCE(finalized_at, period_end_utc) + INTERVAL '15 days'
WHERE status = 'finalized' AND due_date_utc IS NULL;

INSERT INTO scheduled_jobs (job_key, description, interval_ms, enabled, next_run_at)
VALUES (
  'wh13.overdue_invoice_reminders',
  'Send escalating email and portal reminders for finalized unpaid statements past due date',
  86400000,
  true,
  NOW()
)
ON CONFLICT (job_key) DO NOTHING;
