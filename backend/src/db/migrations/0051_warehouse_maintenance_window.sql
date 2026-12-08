-- Add maintenance window metadata to warehouses
ALTER TABLE warehouses
  ADD COLUMN IF NOT EXISTS maintenance_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS maintenance_reason TEXT;
