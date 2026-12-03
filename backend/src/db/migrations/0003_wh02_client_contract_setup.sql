-- WH-02: Client & Contract Setup
-- Target: PostgreSQL 16+

CREATE TABLE IF NOT EXISTS clients (
  id UUID PRIMARY KEY,
  code VARCHAR(48) NOT NULL UNIQUE,
  legal_name VARCHAR(160) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'onboarding',
  tax_country VARCHAR(2),
  tax_id_type VARCHAR(32),
  tax_identifier VARCHAR(64),
  billing_email VARCHAR(160) NOT NULL,
  billing_address TEXT NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'INR',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_clients_status CHECK (status IN ('onboarding', 'active', 'suspended', 'offboarded'))
);

CREATE TABLE IF NOT EXISTS client_contacts (
  id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  role VARCHAR(32) NOT NULL,
  email VARCHAR(160) NOT NULL,
  phone VARCHAR(32),
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_client_contacts_role CHECK (role IN ('operations', 'billing', 'admin'))
);

CREATE TABLE IF NOT EXISTS client_warehouse_allocations (
  id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  ownership_rule VARCHAR(24) NOT NULL DEFAULT 'shared_allowed',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_client_wh_allocation UNIQUE (client_id, warehouse_id),
  CONSTRAINT chk_allocation_ownership_rule CHECK (ownership_rule IN ('dedicated_only', 'shared_allowed'))
);

CREATE TABLE IF NOT EXISTS client_contracts (
  id UUID PRIMARY KEY,
  client_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  contract_number VARCHAR(64) NOT NULL UNIQUE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  effective_date DATE NOT NULL,
  expiry_date DATE,
  billing_frequency VARCHAR(24) NOT NULL DEFAULT 'monthly',
  free_storage_days INTEGER NOT NULL DEFAULT 0 CHECK (free_storage_days >= 0),
  minimum_billing_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (minimum_billing_amount >= 0),
  created_by VARCHAR(64) NOT NULL,
  approved_by VARCHAR(64),
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  termination_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_contract_allocation FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_contract_status CHECK (
    status IN ('draft', 'pending_approval', 'active', 'superseded', 'expired', 'terminated')
  ),
  CONSTRAINT chk_contract_dates CHECK (expiry_date IS NULL OR expiry_date >= effective_date),
  CONSTRAINT chk_contract_billing_freq CHECK (
    billing_frequency IN ('weekly', 'biweekly', 'monthly', 'custom_cycle')
  ),
  CONSTRAINT chk_contract_creator_not_approver CHECK (
    approved_by IS NULL OR approved_by <> created_by
  ),
  CONSTRAINT chk_contract_active_requires_approval CHECK (
    status <> 'active' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS rate_card_rules (
  id UUID PRIMARY KEY,
  contract_id UUID NOT NULL REFERENCES client_contracts(id) ON DELETE CASCADE,
  charge_category VARCHAR(24) NOT NULL,
  activity_type VARCHAR(48) NOT NULL,
  billing_unit VARCHAR(24) NOT NULL,
  rate_amount NUMERIC(12, 4) NOT NULL CHECK (rate_amount >= 0),
  environment_filter VARCHAR(32),
  scope_key VARCHAR(160) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_rate_card_rule_scope UNIQUE (contract_id, scope_key),
  CONSTRAINT chk_rate_charge_category CHECK (
    charge_category IN ('storage', 'handling', 'packaging', 'special')
  )
);

ALTER TABLE audit_logs ALTER COLUMN warehouse_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_clients_status ON clients(status);
CREATE INDEX IF NOT EXISTS idx_client_allocations_wh ON client_warehouse_allocations(warehouse_id, client_id);
CREATE INDEX IF NOT EXISTS idx_contracts_client_wh_status ON client_contracts(client_id, warehouse_id, status);
CREATE INDEX IF NOT EXISTS idx_rate_rules_contract ON rate_card_rules(contract_id);
