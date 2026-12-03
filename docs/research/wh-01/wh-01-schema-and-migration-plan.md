# WH-01: Finalized Relational Schema, Integrity Corrections & Migration Plan

**Status:** Corrected & Approved for Implementation  
**Target Database:** PostgreSQL 16+  
**Migration Strategy:** Explicit CLI-driven versioned SQL migrations (`npm run migrate --workspace=@ops/api`) tracked in `schema_migrations` with SHA-256 checksums. API instances do **not** run migrations on startup.

---

## 1. Integrity Corrections Applied

### 1.1 Warehouse–Zone Integrity
- `zones` defines `UNIQUE (warehouse_id, id)`.
- `locations` enforces `FOREIGN KEY (warehouse_id, zone_id) REFERENCES zones(warehouse_id, id) ON DELETE RESTRICT`.
- **Guarantee:** A location's `zone_id` is guaranteed at the database level to belong to its `warehouse_id`.

### 1.2 Parent-Location Integrity & Permitted Hierarchy
- `locations` defines `UNIQUE (warehouse_id, zone_id, id)` and `FOREIGN KEY (warehouse_id, zone_id, parent_location_id) REFERENCES locations(warehouse_id, zone_id, id) ON DELETE RESTRICT`.
- **Cycle Prevention:**
  - DB constraint: `CHECK (parent_location_id IS DISTINCT FROM id)`.
  - Service layer: Traverses ancestor chain on create/reparent to reject multi-hop cycles (`CONFLICT` 409).
- **Permitted `level_type` Parent → Child Matrix:**
  - Root (`parent_location_id IS NULL`): `aisle`, `floor_bay`, `dock`, `staging_bay`, `zone_area`
  - Under `aisle`: `rack`
  - Under `rack`: `shelf`
  - Under `shelf`: `bin`
  - Under `zone_area`: `floor_bay`, `staging_bay`, `dock`
- **Structural vs. Storable Leaf Rules:**
  - Structural levels (`aisle`, `rack`, `shelf`, `zone_area`) **must** have `is_leaf_storable = false` (enforced via DB `CHECK` constraint).
  - Storable leaf levels (`bin`, `floor_bay`, `dock`, `staging_bay`) have `is_leaf_storable = true` and **cannot have child locations** (enforced in service layer + DB trigger).
  - Reparenting is blocked if the location already has child locations (`CONFLICT` 409).

### 1.3 Barcode & QR Identification Strategy
- **System-Generated Defaults:**
  - `barcode_value`: Defaults to `location_code` (or user-customized uppercase alphanumeric string at creation).
  - `qr_payload`: System-generated deterministic URN `LOC:{warehouseCode}:{locationCode}`.
- **Uniqueness & Regeneration:**
  - `UNIQUE (warehouse_id, barcode_value)` enforced at DB level.
  - Regeneration/override of `barcode_value` is only permitted via an explicit update/regeneration action and records an `audit_logs` entry.

### 1.4 Capacity Validation & Enforcement Semantics
- **Positive Values:** `max_weight`, `max_volume`, `max_units`, `length_val`, `width_val`, `height_val` must all be `> 0` when non-null (`CHECK` constraints).
- **Unit & Dimension Completeness:**
  - If `max_weight` is set, `weight_unit` (`kg | g | lb`) is required.
  - If `max_volume` is set, `volume_unit` (`cbm | cft | l`) is required.
  - If `max_units` is set, `unit_of_measure` (`unit | carton | pallet`) is required.
  - Dimensions are all-or-nothing: if any of `length_val`, `width_val`, `height_val`, `dimension_unit` is set, all four must be present (`CHECK` constraint).
- **`capacity_enforcement` Semantics:**
  - `strict`: Put-away / replenishment must block if configured limits would be exceeded.
  - `advisory`: Limits are tracked and surfaced as warnings; operator/supervisor can proceed.
  - `none`: Capacity limits are not enforced or required (typical for structural nodes or open yard/floor areas).
- **Audit:** Capacity modifications record `previous_value`, `new_value`, and `reason` in `audit_logs`.

### 1.5 Append-Only Audit Integrity
- `audit_logs` is protected by a PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`prevent_audit_log_mutation()`) that raises an exception, making audit records immutable at the database level.
- Covers: `create`, `update`, `status_change`, `capacity_update`, `bulk_generate`.
- Captures: `entity_type`, `entity_id`, `warehouse_id`, `action`, `actor_id`, `actor_role`, `source_system`, `request_id`, `previous_value`, `new_value`, `reason`, `created_at`.

### 1.6 Migration Safety
- Migrations live in `backend/src/db/migrations/` as deterministic, numbered `.sql` files.
- Executed explicitly via `npm run migrate --workspace=@ops/api` (never automatically on API server startup).
- Tracked in `schema_migrations (version TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`. Each migration runs inside a transaction (`BEGIN`/`COMMIT`/`ROLLBACK`); checksum mismatches abort immediately.

---

## 2. Relational Schema (`0001_wh01_warehouse_location_setup.sql`)

```mermaid
erDiagram
    warehouses ||--o{ zones : "has"
    warehouses ||--o{ locations : "owns"
    zones ||--o{ locations : "groups (composite warehouse_id, zone_id)"
    locations ||--o{ locations : "parent of (composite warehouse_id, zone_id, parent_location_id)"
    warehouses ||--o{ audit_logs : "audits"
```

---

## 3. Future Compatibility Review

- **Receiving (WH-06):** `receiving` and `dock` locations with `is_receiving_eligible` and `quarantine` isolation (`is_picking_eligible = false`).
- **Inventory Ledger (WH-12):** `locations.id` + `is_leaf_storable` ensures inventory only lands on storable leaf nodes; `audit_logs` pattern aligns with immutable ledger design.
- **Picking (WH-14):** `is_picking_eligible` + `parent_location_id` tree supports aisle/rack/shelf/bin pick-path ordering.
- **Storage Billing (WH-20):** `zones.environment_type`, `locations.level_type`, capacity dimensions, and effective client ownership support 3PL rate-card billing.
