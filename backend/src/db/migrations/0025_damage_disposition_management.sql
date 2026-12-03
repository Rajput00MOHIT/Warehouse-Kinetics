-- ============================================================================
-- Migration: 0025_damage_disposition_management.sql
-- Module: WMS-DAMAGE01 — Damage & Disposition Management
-- ============================================================================

-- 1. Damage Incidents Table
CREATE TABLE IF NOT EXISTS damage_incidents (
  id UUID PRIMARY KEY,
  incident_number VARCHAR(64) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  target_location_id UUID REFERENCES locations(id) ON DELETE RESTRICT,
  source_workflow VARCHAR(32) NOT NULL,
  source_reference_id VARCHAR(128),
  damage_category VARCHAR(32) NOT NULL,
  damage_severity VARCHAR(24) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'reported',
  qty_damaged_base NUMERIC(14, 4) NOT NULL,
  qty_dispositioned_base NUMERIC(14, 4) NOT NULL DEFAULT 0,
  batch_number VARCHAR(64),
  serial_number VARCHAR(128),
  expiry_date DATE,
  reason_description TEXT NOT NULL,
  reported_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  quarantine_ledger_entry_id UUID REFERENCES inventory_ledger_entries(id) ON DELETE SET NULL,

  -- Quality Assessment / Inspection
  inspected_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  inspected_at TIMESTAMPTZ,
  condition_grade VARCHAR(24),
  inspection_notes TEXT,
  recommended_disposition VARCHAR(32),

  -- Disposition Approval
  approved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  approval_status VARCHAR(24) DEFAULT 'pending',
  approval_notes TEXT,
  approved_disposition VARCHAR(32),

  -- Disposition Execution
  dispositioned_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  dispositioned_at TIMESTAMPTZ,
  disposition_ledger_entry_id UUID REFERENCES inventory_ledger_entries(id) ON DELETE SET NULL,
  disposition_notes TEXT,

  estimated_loss_amount NUMERIC(14, 2) DEFAULT 0,
  currency VARCHAR(3) DEFAULT 'USD',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT uq_damage_incidents_number UNIQUE (warehouse_id, incident_number),
  CONSTRAINT fk_damage_incidents_client_wh FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT fk_damage_incidents_product_client FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT fk_damage_incidents_loc_wh FOREIGN KEY (location_id, warehouse_id)
    REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_damage_qty CHECK (qty_damaged_base > 0 AND qty_dispositioned_base >= 0),
  CONSTRAINT chk_damage_source_workflow CHECK (
    source_workflow IN (
      'receiving', 'storage', 'picking', 'packing',
      'internal_movement', 'equipment_incident', 'customer_return',
      'cycle_count', 'other'
    )
  ),
  CONSTRAINT chk_damage_category CHECK (
    damage_category IN (
      'inbound_transit', 'handling_accident', 'equipment_impact',
      'water_environmental', 'packaging_crush', 'expired_spoiled',
      'manufacturing_defect', 'infestation_contamination', 'other'
    )
  ),
  CONSTRAINT chk_damage_severity CHECK (
    damage_severity IN ('minor', 'moderate', 'severe', 'total_loss')
  ),
  CONSTRAINT chk_damage_status CHECK (
    status IN (
      'reported', 'inspecting', 'pending_approval',
      'approved', 'rejected', 'dispositioned', 'cancelled'
    )
  ),
  CONSTRAINT chk_damage_condition_grade CHECK (
    condition_grade IS NULL OR condition_grade IN (
      'grade_a_minor', 'grade_b_reworkable', 'grade_c_damaged', 'grade_d_scrap'
    )
  ),
  CONSTRAINT chk_damage_disposition CHECK (
    recommended_disposition IS NULL OR recommended_disposition IN (
      'return_to_stock', 'repair_refurbish', 'supplier_return', 'scrap_dispose', 'reclassify_grade'
    )
  ),
  CONSTRAINT chk_damage_approved_disposition CHECK (
    approved_disposition IS NULL OR approved_disposition IN (
      'return_to_stock', 'repair_refurbish', 'supplier_return', 'scrap_dispose', 'reclassify_grade'
    )
  ),
  CONSTRAINT chk_damage_approval_status CHECK (
    approval_status IS NULL OR approval_status IN ('pending', 'approved', 'rejected')
  )
);

CREATE INDEX IF NOT EXISTS idx_damage_incidents_wh_status ON damage_incidents(warehouse_id, status);
CREATE INDEX IF NOT EXISTS idx_damage_incidents_client ON damage_incidents(client_id);
CREATE INDEX IF NOT EXISTS idx_damage_incidents_product ON damage_incidents(product_id);
CREATE INDEX IF NOT EXISTS idx_damage_incidents_location ON damage_incidents(location_id);
CREATE INDEX IF NOT EXISTS idx_damage_incidents_reported_at ON damage_incidents(reported_at);

-- 2. Damage Evidence / Photos / Attachments Table
CREATE TABLE IF NOT EXISTS damage_evidence (
  id UUID PRIMARY KEY,
  incident_id UUID NOT NULL REFERENCES damage_incidents(id) ON DELETE CASCADE,
  evidence_type VARCHAR(24) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  file_url TEXT NOT NULL,
  mime_type VARCHAR(128),
  file_size_bytes INTEGER,
  caption TEXT,
  uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT chk_damage_evidence_type CHECK (
    evidence_type IN ('photo', 'document', 'inspection_report', 'vendor_claim', 'other')
  )
);

CREATE INDEX IF NOT EXISTS idx_damage_evidence_incident ON damage_evidence(incident_id);

-- 3. Damage Audit Timeline Table
CREATE TABLE IF NOT EXISTS damage_audit_timeline (
  id UUID PRIMARY KEY,
  incident_id UUID NOT NULL REFERENCES damage_incidents(id) ON DELETE CASCADE,
  action VARCHAR(32) NOT NULL,
  from_status VARCHAR(32),
  to_status VARCHAR(32),
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  actor_role VARCHAR(32) NOT NULL,
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT chk_damage_timeline_action CHECK (
    action IN (
      'incident_reported', 'quarantined', 'inspection_started',
      'inspection_submitted', 'approval_submitted', 'approval_rejected',
      'disposition_executed', 'evidence_added', 'incident_cancelled'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_damage_timeline_incident ON damage_audit_timeline(incident_id, created_at);
