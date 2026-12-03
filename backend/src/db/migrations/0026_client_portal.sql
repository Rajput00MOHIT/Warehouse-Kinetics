-- WMS-PORTAL01: Client Portal Expansion & Self-Service Capability
-- Target: PostgreSQL 16+
-- Additive migration: extends user_roles constraint with 'client_user',
-- adds user_client_scopes for multi-tenant client membership isolation,
-- and adds client_notifications for self-service operational alerts.

-- 1. Extend canonical user_roles CHECK constraint to allow 'client_user'
ALTER TABLE user_roles DROP CONSTRAINT IF EXISTS chk_user_roles_valid;
ALTER TABLE user_roles ADD CONSTRAINT chk_user_roles_valid CHECK (
  role IN (
    'warehouse_admin',
    'warehouse_owner',
    'warehouse_manager',
    'finance_manager',
    'operations_supervisor',
    'inventory_controller',
    'receiving_operator',
    'picking_operator',
    'viewer',
    'client_user'
  )
);

-- 2. User-to-Client Membership Scope Table
CREATE TABLE IF NOT EXISTS user_client_scopes (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  client_role VARCHAR(32) NOT NULL DEFAULT 'member',
  is_active BOOLEAN NOT NULL DEFAULT true,
  assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_user_client_scope UNIQUE (user_id, client_id),
  CONSTRAINT chk_user_client_role CHECK (client_role IN ('admin', 'member', 'viewer'))
);

CREATE INDEX IF NOT EXISTS idx_user_client_scopes_user ON user_client_scopes(user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_user_client_scopes_client ON user_client_scopes(client_id, is_active);

-- 3. Client Portal Notifications Table
CREATE TABLE IF NOT EXISTS client_notifications (
  id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(32) NOT NULL,
  severity VARCHAR(16) NOT NULL DEFAULT 'info',
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  entity_type VARCHAR(48),
  entity_id UUID,
  is_read BOOLEAN NOT NULL DEFAULT false,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_client_notif_category CHECK (
    category IN ('order', 'receiving', 'shipment', 'return', 'damage', 'billing', 'account', 'system')
  ),
  CONSTRAINT chk_client_notif_severity CHECK (
    severity IN ('info', 'success', 'warning', 'critical')
  )
);

CREATE INDEX IF NOT EXISTS idx_client_notif_client_unread
  ON client_notifications(client_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_notif_user_unread
  ON client_notifications(user_id, is_read, created_at DESC);
