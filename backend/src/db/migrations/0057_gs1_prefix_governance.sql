-- Step E03: Licensed Customer GS1 Company Prefix Governance & SSCC Sequence Tracking
CREATE TABLE IF NOT EXISTS client_gs1_prefixes (
  id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  gs1_company_prefix VARCHAR(12) NOT NULL CHECK (gs1_company_prefix ~ '^\d{6,12}$'),
  extension_digit CHAR(1) NOT NULL DEFAULT '0' CHECK (extension_digit ~ '^\d$'),
  next_serial_seq BIGINT NOT NULL DEFAULT 1 CHECK (next_serial_seq >= 1),
  license_reference VARCHAR(120),
  valid_from DATE,
  valid_until DATE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_client_gs1_prefix UNIQUE (client_id, gs1_company_prefix),
  CONSTRAINT chk_gs1_prefix_dates CHECK (
    valid_from IS NULL OR valid_until IS NULL OR valid_from <= valid_until
  )
);

CREATE INDEX IF NOT EXISTS idx_client_gs1_prefixes_active
  ON client_gs1_prefixes (client_id, is_active);
