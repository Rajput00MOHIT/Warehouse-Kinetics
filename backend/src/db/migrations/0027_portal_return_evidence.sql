-- WMS-PORTAL-CLOSURE (Task #32): Client Return Evidence Attachments
-- Target: PostgreSQL 16+
-- Additive migration: adds rma_evidence for client-uploaded return photos & documents.

CREATE TABLE IF NOT EXISTS rma_evidence (
  id UUID PRIMARY KEY,
  rma_id UUID NOT NULL REFERENCES rma_requests(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  evidence_type VARCHAR(24) NOT NULL DEFAULT 'photo',
  file_name VARCHAR(255) NOT NULL,
  file_url TEXT NOT NULL,
  mime_type VARCHAR(128) NOT NULL,
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760),
  caption VARCHAR(255),
  uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_rma_evidence_type CHECK (
    evidence_type IN ('photo', 'document', 'packaging_label', 'other')
  )
);

CREATE INDEX IF NOT EXISTS idx_rma_evidence_rma ON rma_evidence(rma_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rma_evidence_client ON rma_evidence(client_id);
