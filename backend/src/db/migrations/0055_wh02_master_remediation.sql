-- WH-02 Master Remediation Migration
-- Preserves all existing clients (including BOAT-IN), allocations, contracts, and rate_card_rules.

-- 1. Optional commercial & SLA metadata on clients
ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS registered_address TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS payment_terms_days INTEGER CHECK (payment_terms_days IS NULL OR payment_terms_days >= 0),
  ADD COLUMN IF NOT EXISTS sla_config JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2. Optional effective window & notes on client_warehouse_allocations
ALTER TABLE client_warehouse_allocations
  ADD COLUMN IF NOT EXISTS effective_from DATE,
  ADD COLUMN IF NOT EXISTS effective_to DATE,
  ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE client_warehouse_allocations
  DROP CONSTRAINT IF EXISTS chk_allocation_dates;
ALTER TABLE client_warehouse_allocations
  ADD CONSTRAINT chk_allocation_dates CHECK (
    effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from
  );

-- Reversibility reference:
-- ALTER TABLE client_warehouse_allocations DROP CONSTRAINT IF EXISTS chk_allocation_dates;
-- ALTER TABLE client_warehouse_allocations DROP COLUMN IF EXISTS notes, DROP COLUMN IF EXISTS effective_to, DROP COLUMN IF EXISTS effective_from;
-- ALTER TABLE clients DROP COLUMN IF EXISTS sla_config, DROP COLUMN IF EXISTS payment_terms_days, DROP COLUMN IF EXISTS description, DROP COLUMN IF EXISTS registered_address;
