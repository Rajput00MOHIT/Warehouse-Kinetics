# WH-02: Schema, Cross-Module Migration & API Plan

**Status:** Approved for Implementation (`OQ-WH02-05` Resolved)  
**Target Database:** PostgreSQL 16+  
**Migration Files:**
- `backend/src/db/migrations/0003_wh02_client_contract_setup.sql` (schema + cross-module FK conversion + rate-rule uniqueness)
- `backend/src/db/migrations/0004_wh02_wh01_client_preflight.sql` (PostgreSQL PL/pgSQL preflight & safe `clients.code` → `clients.id` backfill guard)  
**Linked Research:** [wh-02-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-02/wh-02-domain-research.md)

---

## 1. Mandatory Safeguards & Resolutions

### 1.1 WH-01 VARCHAR-to-UUID Conversion (`DEC-WH02-01`)
- **Preflight & Mapping Strategy (`0004_wh02_wh01_client_preflight.sql`):**
  - Inspects all non-null `zones.default_client_id` and `locations.override_client_id` values before altering column types.
  - If a legacy value matches `clients.code`, it is explicitly mapped to `clients.id::text`.
  - If any non-null value is neither a valid `clients.id` UUID nor a known `clients.code`, the migration **aborts with an explicit exception** listing the unmapped count — never silently discarding or blindly casting existing client references.
- **WH-01 Read APIs (`OQ-WH02-05` Resolved):**
  - `Wh01Repository` `LEFT JOIN clients` on `zones.default_client_id` and `locations.override_client_id` so zone and location read responses return both the client UUIDs (`defaultClientId`, `overrideClientId`, `effectiveClientId`) and human-readable codes (`defaultClientCode`, `overrideClientCode`, `effectiveClientCode`).

### 1.2 Audit Log Compatibility
- **Verified Existing `0001` Schema & Contracts:**
  - `audit_logs.warehouse_id` currently has `NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`, indexed by `idx_audit_logs_wh_created` and `idx_audit_logs_entity`.
  - `AuditEntityTypeSchema` in `packages/contracts/src/wh01/audit.contract.ts` only allowed `'warehouse' | 'zone' | 'location'` and required non-null `warehouseId`.
- **Update:**
  - `0003` executes `ALTER TABLE audit_logs ALTER COLUMN warehouse_id DROP NOT NULL;` while preserving `REFERENCES warehouses(id) ON DELETE RESTRICT` for non-null values and keeping the `trg_audit_logs_immutable` append-only trigger intact.
  - `AuditEntityTypeSchema` expands to `'warehouse' | 'zone' | 'location' | 'client' | 'client_contract'` and `warehouseId` becomes `UuidSchema.nullable()`.
  - `Wh01Repository.listAuditLogs` continues filtering `WHERE warehouse_id = $1`, unaffected by nullable global client audits.

### 1.3 Canonical Role Consistency
- All roles (`warehouse_admin`, `warehouse_manager`, `finance_manager`, `warehouse_owner`, `operations_supervisor`, `inventory_controller`, `viewer`) and role permission groups (`WH01_READ_ROLES`, `WH01_WRITE_ROLES`, `WH01_STATUS_ROLES`, `WH02_READ_ROLES`, `WH02_WRITE_ROLES`, `WH02_APPROVE_ROLES`) are defined **once** in `packages/contracts/src/common/roles.ts` and imported by both `backend/` and `frontend/` to prevent drift.

### 1.4 Contract Approval (`DEC-WH02-04`)
- Enforced at both **service level** (`Wh02Service.approveContract`) and **database level** (`CHECK (approved_by IS NULL OR approved_by <> created_by)` and `CHECK (status <> 'active' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))`).
- Records `createdBy`, `approvedBy`, `approvedAt`, and `version` in `audit_logs`.

### 1.5 Rate Card Validation & Anti-Ambiguity
- `currency` (3-letter ISO code, default `INR`), `chargeCategory` (`storage | handling | packaging | special`), `activityType`, `billingUnit`, `rateAmount >= 0`, `environmentFilter` (nullable).
- **No Ambiguous Active Rules:** `rate_card_rules` enforces uniqueness per `(contract_id, charge_category, activity_type, billing_unit, COALESCE(environment_filter, '__ALL__'))` (via service check + unique index) so a contract cannot carry conflicting rates for the exact same scope.
- **No Overlapping Active Contracts:** `Wh02Service` rejects activating a contract whose `[effectiveDate, expiryDate]` overlaps any existing `active` contract for the same `(clientId, warehouseId)`.

### 1.6 Migration Safety & Rollback Limitations
- `migrator.ts` executes each `.sql` migration inside a transaction (`BEGIN`/`COMMIT`/`ROLLBACK`) with SHA-256 checksum verification.
- **Rollback Limitation:** Transactional execution protects against partial failure *during* migration, but **does not guarantee safe rollback after production data has been written** (e.g., dropping `clients` or reverting `UUID` columns once client rows exist would lose data). Production upgrades require a verified database backup/snapshot prior to running `npm run migrate --workspace=@ops/api`, and post-deployment issues should be resolved via forward-recovery migrations.

---

## 2. Relational Schema (`0003_wh02_client_contract_setup.sql`)

- **`clients`**: `id` (UUID PK), `code` (UNIQUE), `legal_name`, `display_name`, `status` (`onboarding | active | suspended | offboarded`), `tax_country`, `tax_id_type`, `tax_identifier`, `billing_email`, `billing_address`, `currency` (`INR`), `created_at`, `updated_at`.
- **`client_contacts`**: `id` (UUID PK), `client_id` (FK → `clients.id`), `name`, `role` (`operations | billing | admin`), `email`, `phone`, `is_primary`, `created_at`.
- **`client_warehouse_allocations`**: `id` (UUID PK), `client_id` (FK), `warehouse_id` (FK), `UNIQUE (client_id, warehouse_id)`, `ownership_rule` (`dedicated_only | shared_allowed`), `is_active`, `created_at`, `updated_at`.
- **`client_contracts`**: `id` (UUID PK), `client_id`, `warehouse_id`, composite FK `(client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id)`, `contract_number` (UNIQUE), `version`, `status`, `effective_date`, `expiry_date`, `billing_frequency`, `free_storage_days`, `minimum_billing_amount`, `created_by`, `approved_by`, `approved_at`, `rejection_reason`, `termination_reason`.
- **`rate_card_rules`**: `id` (UUID PK), `contract_id` (FK → `client_contracts.id`), `charge_category`, `activity_type`, `billing_unit`, `rate_amount`, `environment_filter`, `scope_key` (unique with `contract_id`).
