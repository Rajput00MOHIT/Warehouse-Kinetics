# WH15-C01 — Schema & Migration Design

**Module:** WH-15 — External Integrations & Automation  
**Checkpoint:** `WH15-C01` — Schema & Migration Design  
**Execution Mode:** Design and documentation only (zero SQL migration files created or executed)  
**Locked Baseline:** `WH15-B02` (`10 LOCKED`, all Option A)  
**Readiness Verdict:** `WH15-C01 COMPLETE — SCHEMA DESIGN READY FOR REVIEW`

---

## 1. Preflight Evidence & Source Files Inspected

- **Canonical Roadmap:** `docs/roadmap/phase-status-and-roadmap.md` (`WH15-B02` complete; `WH15-C01` next).
- **WH-15 Research & Decision Lock:**
  - `docs/research/wh-15/wh15-a01-domain-research-and-existing-state-audit.md`
  - `docs/research/wh-15/wh15-b01-workflows-and-business-rules-proposal.md`
  - `docs/research/wh-15/wh15-b02-product-owner-decision-lock.md` (`OQ-WH15-01`–`10` all `LOCKED — PRODUCT OWNER APPROVED` Option A)
- **Database, Auth & Module Boundaries Inspected:**
  - `backend/src/db/migrations/` (`0001` through `0018_wh14_reporting_indexes.sql` confirmed latest; **`0019` confirmed next**)
  - `backend/src/db/migrator.ts` (sequential transactional execution with SHA-256 `schema_migrations`)
  - `0001_wh01_warehouse_location_setup.sql` (`audit_logs` schema: `warehouse_id NOT NULL`, `actor_id VARCHAR(64)`, `actor_role VARCHAR(48)`, `source_system VARCHAR(48)`)
  - `packages/contracts/src/common/roles.ts` & `docs/governance/RBAC_MATRIX.md`
  - `backend/src/modules/wh04/wh04.service.ts`, `wh08/wh08.service.ts`, `wh11/wh11.service.ts`

---

## 2. Existing Database Conventions Discovered

1. **Primary Keys:** `UUID PRIMARY KEY` (app-generated UUIDv4).
2. **Warehouse & Client Isolation:** `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`; optional `client_id UUID` paired with composite `FOREIGN KEY (client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id)`.
3. **Audit Reuse:** `audit_logs` (`0001`/`0002`) is append-only with immutability triggers, `warehouse_id NOT NULL`, and `actor_id VARCHAR(64)` (non-FK), supporting both human users and machine/worker actors (`wh15_webhook`, `wh15_worker`) without a parallel audit table.
4. **Idempotency:** `(scope_id, idempotency_key) + request_fingerprint VARCHAR(64)` (`409 Conflict` on mismatch).
5. **Migration Runner:** `migrator.ts` wraps each `.sql` file in `withTransaction`; DDL must be idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`).

---

## 3. WH-15 Schema Overview & Entity Relationship Diagram

```mermaid
erDiagram
    warehouses ||--o{ integration_connectors : scopes
    client_warehouse_allocations ||--o{ integration_connectors : optional_client
    integration_connectors ||--o{ integration_credentials : owns
    integration_connectors ||--o{ integration_inbound_events : receives
    integration_connectors ||--o{ integration_outbound_outbox : dispatches
    integration_outbound_outbox ||--o{ integration_delivery_attempts : logs
    integration_inbound_events ||--o{ integration_delivery_attempts : logs
```

---

## 4. Proposed Table-by-Table Design *(Design Sketches Only — Not Executable Migrations)*

### Table 1: `integration_connectors`
Represents external integration endpoints/subscriptions scoped to a warehouse (and optionally a client).

```sql
-- DESIGN SKETCH ONLY (NOT AN EXECUTABLE MIGRATION)
CREATE TABLE IF NOT EXISTS integration_connectors (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID,
  connector_code VARCHAR(48) NOT NULL,
  name VARCHAR(120) NOT NULL,
  connector_type VARCHAR(24) NOT NULL, -- 'inbound_webhook' | 'outbound_webhook' | 'bidirectional'
  auth_mode VARCHAR(24) NOT NULL,      -- 'hmac_sha256' | 'api_key' | 'hmac_and_api_key'
  endpoint_url TEXT,                   -- HTTPS required when outbound/bidirectional
  subscribed_events JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'draft', -- 'draft' | 'active' | 'paused' | 'disabled' | 'retired'
  config_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  disabled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_wh15_conn_wh_code UNIQUE (warehouse_id, connector_code),
  CONSTRAINT fk_wh15_conn_alloc FOREIGN KEY (client_id, warehouse_id)
    REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT,
  CONSTRAINT chk_wh15_conn_type CHECK (connector_type IN ('inbound_webhook', 'outbound_webhook', 'bidirectional')),
  CONSTRAINT chk_wh15_conn_auth CHECK (auth_mode IN ('hmac_sha256', 'api_key', 'hmac_and_api_key')),
  CONSTRAINT chk_wh15_conn_status CHECK (status IN ('draft', 'active', 'paused', 'disabled', 'retired')),
  CONSTRAINT chk_wh15_conn_outbound_url CHECK (
    connector_type = 'inbound_webhook' OR (endpoint_url IS NOT NULL AND LENGTH(endpoint_url) > 0)
  )
);
```

### Table 2: `integration_credentials`
Stores AES-256-GCM encrypted signing/outbound secrets and SHA-256 hashed inbound API keys with rotation metadata. **Never stores plaintext `INTEGRATION_SECRET_KEY` or plaintext secrets.**

```sql
-- DESIGN SKETCH ONLY (NOT AN EXECUTABLE MIGRATION)
CREATE TABLE IF NOT EXISTS integration_credentials (
  id UUID PRIMARY KEY,
  connector_id UUID NOT NULL REFERENCES integration_connectors(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  credential_kind VARCHAR(24) NOT NULL, -- 'signing_secret' | 'api_key'
  key_version INTEGER NOT NULL DEFAULT 1,
  masked_hint VARCHAR(24) NOT NULL,     -- e.g. 'whsec_...4f9a'
  api_key_hash VARCHAR(64),             -- SHA-256 hex for O(1) API-key lookup (nullable for signing_secret)
  encrypted_ciphertext TEXT,            -- Base64 AES-256-GCM ciphertext
  iv_b64 VARCHAR(32),                   -- Base64 12-byte GCM IV
  auth_tag_b64 VARCHAR(32),             -- Base64 16-byte GCM auth tag
  master_key_id VARCHAR(32) NOT NULL DEFAULT 'env_v1',
  status VARCHAR(24) NOT NULL DEFAULT 'active', -- 'active' | 'rotating_grace' | 'revoked'
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_wh15_cred_conn_kind_ver UNIQUE (connector_id, credential_kind, key_version),
  CONSTRAINT chk_wh15_cred_kind CHECK (credential_kind IN ('signing_secret', 'api_key')),
  CONSTRAINT chk_wh15_cred_status CHECK (status IN ('active', 'rotating_grace', 'revoked'))
);
```

### Table 3: `integration_inbound_events`
Persists incoming webhooks/events, signature verification outcomes, idempotency fingerprints, and 90-day purgeable payloads.

```sql
-- DESIGN SKETCH ONLY (NOT AN EXECUTABLE MIGRATION)
CREATE TABLE IF NOT EXISTS integration_inbound_events (
  id UUID PRIMARY KEY,
  connector_id UUID NOT NULL REFERENCES integration_connectors(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID,
  external_event_id VARCHAR(128) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  request_fingerprint VARCHAR(64) NOT NULL,
  signature_status VARCHAR(24) NOT NULL,   -- 'verified' | 'failed_auth' | 'failed_replay'
  processing_status VARCHAR(24) NOT NULL,  -- 'received' | 'accepted' | 'processed' | 'failed_retryable' | 'dead_letter' | 'duplicate_ignored'
  sanitized_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload JSONB,                           -- Nulled upon 90-day purge; metadata retained
  payload_purged_at TIMESTAMPTZ,
  purge_after_at TIMESTAMPTZ NOT NULL,     -- created_at + INTERVAL '90 days'
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ,
  target_module VARCHAR(16),               -- 'wh04' | 'wh08' | 'wh11'
  target_entity_id UUID,
  error_code VARCHAR(48),
  error_message TEXT,
  correlation_id VARCHAR(128) NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at TIMESTAMPTZ,
  replayed_at TIMESTAMPTZ,
  replayed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT uq_wh15_inb_idem UNIQUE (connector_id, external_event_id),
  CONSTRAINT chk_wh15_inb_sig CHECK (signature_status IN ('verified', 'failed_auth', 'failed_replay')),
  CONSTRAINT chk_wh15_inb_proc CHECK (
    processing_status IN ('received', 'accepted', 'processed', 'failed_retryable', 'dead_letter', 'duplicate_ignored')
  )
);
```

### Table 4: `integration_outbound_outbox`
PostgreSQL transactional outbox claimed concurrently via `FOR UPDATE SKIP LOCKED` (`OQ-WH15-03`).

```sql
-- DESIGN SKETCH ONLY (NOT AN EXECUTABLE MIGRATION)
CREATE TABLE IF NOT EXISTS integration_outbound_outbox (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  client_id UUID,
  connector_id UUID NOT NULL REFERENCES integration_connectors(id) ON DELETE RESTRICT,
  event_type VARCHAR(64) NOT NULL,
  event_version INTEGER NOT NULL DEFAULT 1,
  aggregate_type VARCHAR(48) NOT NULL,
  aggregate_id UUID NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  payload JSONB,                           -- Nulled upon 90-day purge
  payload_purged_at TIMESTAMPTZ,
  purge_after_at TIMESTAMPTZ NOT NULL,     -- created_at + INTERVAL '90 days'
  status VARCHAR(24) NOT NULL DEFAULT 'pending', -- 'pending' | 'processing' | 'delivered' | 'failed_retryable' | 'dead_letter'
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  locked_by VARCHAR(64),
  locked_until TIMESTAMPTZ,
  last_http_status INTEGER,
  last_error TEXT,
  correlation_id VARCHAR(128) NOT NULL,
  delivered_at TIMESTAMPTZ,
  replayed_at TIMESTAMPTZ,
  replayed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_wh15_out_conn_idem UNIQUE (connector_id, idempotency_key),
  CONSTRAINT chk_wh15_out_status CHECK (
    status IN ('pending', 'processing', 'delivered', 'failed_retryable', 'dead_letter')
  ),
  CONSTRAINT chk_wh15_out_attempts CHECK (attempt_count >= 0 AND max_attempts BETWEEN 1 AND 10)
);
```

### Table 5: `integration_delivery_attempts`
Append-only attempt audit log for both outbound deliveries and inbound processing retries.

```sql
-- DESIGN SKETCH ONLY (NOT AN EXECUTABLE MIGRATION)
CREATE TABLE IF NOT EXISTS integration_delivery_attempts (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  direction VARCHAR(16) NOT NULL,          -- 'inbound' | 'outbound'
  event_ref_id UUID NOT NULL,
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  outcome VARCHAR(24) NOT NULL,            -- 'success' | 'transient_failure' | 'permanent_failure'
  http_status INTEGER,
  error_code VARCHAR(48),
  error_message TEXT,
  duration_ms INTEGER,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_wh15_att_dir CHECK (direction IN ('inbound', 'outbound')),
  CONSTRAINT chk_wh15_att_outcome CHECK (outcome IN ('success', 'transient_failure', 'permanent_failure'))
);
```

---

## 5. Index Design & Query Patterns

| Index Name | Table & Columns | Supported Query Pattern |
| --- | --- | --- |
| `idx_wh15_conn_wh_status` | `integration_connectors(warehouse_id, status)` | List active/paused connectors per warehouse |
| `idx_wh15_cred_api_hash` | `integration_credentials(api_key_hash) WHERE api_key_hash IS NOT NULL AND status <> 'revoked'` | O(1) inbound API-key lookup |
| `idx_wh15_inb_wh_status` | `integration_inbound_events(warehouse_id, processing_status, received_at DESC)` | Monitor DLQ & recent inbound events |
| `idx_wh15_inb_purge` | `integration_inbound_events(purge_after_at) WHERE payload IS NOT NULL` | 90-day payload purge job |
| `idx_wh15_out_claim` | `integration_outbound_outbox(next_attempt_at, created_at) WHERE status IN ('pending', 'failed_retryable')` | `FOR UPDATE SKIP LOCKED` worker polling |
| `idx_wh15_out_wh_status` | `integration_outbound_outbox(warehouse_id, status, created_at DESC)` | Monitor DLQ & delivery status |
| `idx_wh15_out_purge` | `integration_outbound_outbox(purge_after_at) WHERE payload IS NOT NULL` | 90-day payload purge job |
| `idx_wh15_att_ref` | `integration_delivery_attempts(direction, event_ref_id, attempt_number)` | Inspect attempt timeline for an event |

---

## 6. Warehouse Scoping, RBAC, Idempotency & Worker Strategy

- **Warehouse Scoping & RBAC (`OQ-WH15-09`):** Canonical 9 roles in `roles.ts` remain untouched. `WH15_MANAGE_ROLES = ['warehouse_admin']` and `WH15_READ_ROLES = ['warehouse_admin', 'warehouse_owner', 'warehouse_manager']` enforce `getEffectiveWarehouseIds` on every endpoint.
- **Idempotency & Replay Protection (`OQ-WH15-04`):** Inbound webhook verification checks `X-WMS-Timestamp` (±5 min) and HMAC-SHA256 before checking `uq_wh15_inb_idem (connector_id, external_event_id)` + `request_fingerprint` (`200` on exact match, `409` on mismatch).
- **Outbox Worker Claim/Lease (`OQ-WH15-03`):**
  1. Short DB transaction (`withTransaction`): `SELECT ... FROM integration_outbound_outbox WHERE status IN ('pending', 'failed_retryable') AND next_attempt_at <= NOW() ORDER BY next_attempt_at ASC LIMIT $batch FOR UPDATE SKIP LOCKED`, then `UPDATE ... SET status = 'processing', locked_by = $workerId, locked_until = NOW() + INTERVAL '60 seconds'`.
  2. **Close DB transaction before HTTP call** (never hold PostgreSQL locks during network I/O).
  3. On HTTP response, open short DB transaction to record `integration_delivery_attempts` and transition outbox to `delivered`, `failed_retryable` (with exponential backoff + jitter: `30s → 2m → 10m → 30m → 2h`), or `dead_letter` (after `attempt_count >= max_attempts = 5`).
  4. Stale lease recovery: rows in `status = 'processing' AND locked_until < NOW()` can be reclaimed.

---

## 7. Encryption, Key Rotation, Retention & Audit Integration

- **AES-256-GCM & Key Rotation (`OQ-WH15-05`):** Application reads `INTEGRATION_SECRET_KEY` (32-byte key from env, never stored in DB). Missing/invalid key fails closed (`500`/`503`) on secret write or outbound signing without leaking plaintext. Rotation inserts a new `key_version` row (`active`), transitions the prior row to `rotating_grace` (or `revoked`), and writes `audit_logs`.
- **90-Day Retention & Redaction (`OQ-WH15-10`):** Sensitive headers (`authorization`, `x-api-key`, `x-wms-signature`, `cookie`) are stripped before persisting `sanitized_headers`. A purge operation sets `payload = NULL, payload_purged_at = NOW()` where `purge_after_at <= NOW()`, preserving `id`, `event_type`, `processing_status`/`status`, `correlation_id`, and `integration_delivery_attempts` for auditability.
- **Audit Integration (`audit_logs`):** Connector create/update/disable, credential rotation, DLQ manual replay, and auth/config anomalies emit append-only `audit_logs` entries using existing `0001`/`0002` triggers.

---

## 8. Migration Sequence, Rollback & Risks

- **Next Migration:** `backend/src/db/migrations/0019_wh15_integrations_automation.sql` *(proposed only; not created or executed)*.
- **Creation Order:** `integration_connectors` → `integration_credentials` → `integration_inbound_events` → `integration_outbound_outbox` → `integration_delivery_attempts` → indexes.
- **Backward Compatibility & Rollback:** Strictly additive `WH-15` tables; zero changes to `0001`–`0018`. Rollback drops the 5 `WH-15` tables in reverse dependency order (`DROP TABLE IF EXISTS ...`), which permanently destroys persisted integration secrets and event logs (documented rollback limitation).
- **Unresolved Technical Questions (Non-PO):** Exact `INTEGRATION_SECRET_KEY` env-var validation behavior at server boot (optional when no connectors exist vs. required at startup) to be finalized in `WH15-D01`.

---

## 9. Explicit C01 Readiness Verdict

**`WH15-C01 COMPLETE — SCHEMA DESIGN READY FOR REVIEW`**
