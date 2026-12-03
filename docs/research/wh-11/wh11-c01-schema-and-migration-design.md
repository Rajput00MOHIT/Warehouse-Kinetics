# WH11-C01 — Schema & Migration Design

**Module:** WH-11 — Dispatch / Shipping  
**Checkpoint:** `WH11-C01` — Schema & Migration Design  
**Date:** `2026-11-27`  
**Status:** **`DESIGN COMPLETE (READY FOR WH11-D01)`**

> [!IMPORTANT]
> This checkpoint is **design and documentation only**. No SQL migration files, database schemas, contracts, backend services, routes, RBAC definitions, or frontend screens were created or modified in `WH11-C01`.

---

## 1. Existing-State Findings & File References
- **Upstream Immutability:**
  - `outbound_orders` ([0012_wh08_order_fulfillment.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0012_wh08_order_fulfillment.sql)) is protected by `trg_outbound_orders_terminal_immutable` once `status IN ('released_to_picking', 'cancelled')`. Composite unique key `(id, warehouse_id, client_id)` supports tenant-safe FKs.
  - `pack_tasks` and `pack_packages` ([0014_wh10_packing_execution.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0014_wh10_packing_execution.sql)) are protected by `trg_pack_tasks_terminal_immutable` (`packed`, `cancelled`) and `trg_pack_packages_voided_immutable` (`sealed` can only become `voided` before dispatch).
  - **Consequence:** WH-11 must own its own tables (`dispatch_loads`, `shipments`, `shipment_packages`, `dispatch_exceptions`) and never mutate `outbound_orders`, `pack_tasks`, `pack_packages`, `inventory_balances`, or `inventory_ledger_entries`.
- **WH-01 Locations & Tenant Allocations:**
  - `locations` ([0001_wh01_warehouse_location_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0001_wh01_warehouse_location_setup.sql)) has `is_dispatch_eligible BOOLEAN NOT NULL DEFAULT false` and composite key `(id, warehouse_id)`.
  - `client_warehouse_allocations` ([0003_wh02_client_contract_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0003_wh02_client_contract_setup.sql)) enforces `(client_id, warehouse_id)` tenancy.
- **WH-09 Inventory Boundary:** [0013_wh09_picking_execution.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0013_wh09_picking_execution.sql) commits `pick_out` at picking; WH-11 performs zero inventory deductions.
- **Migration Convention:** Sequential numbered SQL files in `backend/src/db/migrations/` executed by `backend/src/db/migrator.ts`; `0014_wh10_packing_execution.sql` is the latest migration, making **`0015_wh11_dispatch_shipping.sql`** the next migration.

---

## 2. Approved Decision Traceability Matrix (`OQ-WH11-01` – `OQ-WH11-11`)

| Decision | Locked Selection (WH11-B02) | Schema / Service Enforcement |
| --- | --- | --- |
| `OQ-WH11-01` | Option A: `1:1` active shipment per order | `UNIQUE INDEX uq_shipments_active_order ON shipments(order_id) WHERE status <> 'cancelled'` |
| `OQ-WH11-02` | Option A: Optional `dispatch_loads` grouping | `dispatch_loads` table + nullable `shipments.load_id REFERENCES dispatch_loads(id)` |
| `OQ-WH11-03` | Option A: Short-closed packed orders eligible | Service checks `pack_tasks.status = 'packed'` & all active `pack_packages.status = 'sealed'` |
| `OQ-WH11-04` | Option A: Consignee/address on `shipments` | Nullable consignee/delivery columns on `shipments`; `outbound_orders` untouched |
| `OQ-WH11-05` | Option A: Manual carrier/tracking capture | Nullable `carrier_name`, `service_level`, `tracking_number`, `vehicle_number`, `driver_name` |
| `OQ-WH11-06` | Option A: Optional dispatch location | Nullable `dispatch_location_id` FK `(dispatch_location_id, warehouse_id)` + service check `is_dispatch_eligible = true` & `status = 'active'` |
| `OQ-WH11-07` | Option A: Mandatory per-package LPN verification | `verified_lpn_code`, `verified_by`, `verified_at` on `shipment_packages`; service blocks dispatch until all active rows verified |
| `OQ-WH11-08` | Option A: Pre-dispatch cancel + non-self exceptions + immutable `dispatched` | `trg_shipments_terminal_immutable`, `is_active = false` on cancel, `chk_dispatch_exc_non_self` |
| `OQ-WH11-09` | Option A: Internal JSON/UI summary only | Computed from `shipments` + `shipment_packages` + `pack_packages` (no document table) |
| `OQ-WH11-10` | Option A: Reuse `picking_operator` | `WH11_READ/MANAGE/EXECUTE/NAV_ROLES` aligned with `WH10_*_ROLES` |
| `OQ-WH11-11` | Option A: `1:N` packages/shipment, max 1 active shipment/package | `shipment_packages` join table + `UNIQUE INDEX uq_shipment_pkg_active ON shipment_packages(package_id) WHERE is_active = true` |

---

## 3. Proposed Entity Relationship Model
- `dispatch_loads` (`1`) ──< (`0..N`) `shipments` (optional carrier load grouping)
- `outbound_orders` (`1`) ──< (`0..1` active) `shipments` (linked to `pack_tasks`)
- `shipments` (`1`) ──< (`1..N`) `shipment_packages` >── (`1`) `pack_packages` (with max 1 `is_active = true` assignment per `pack_package`)
- `shipments` (`1`) ──< (`0..N`) `dispatch_exceptions`

**Justification of Table Count (4 Tables):**
- `dispatch_loads`, `shipments`, `shipment_packages`, and `dispatch_exceptions` are each distinct lifecycles/cardinalities.
- Per-package verification (`OQ-WH11-07`) lives directly on `shipment_packages` (1:1 per package assignment), avoiding an unnecessary 5th table.
- Dispatch summary (`OQ-WH11-09`) is a read projection over `shipments` + `shipment_packages` + `pack_packages`.

---

## 4. Table-by-Table Schema Specification (`0015_wh11_dispatch_shipping.sql`)

### Table 1: `dispatch_loads`
- `id UUID PRIMARY KEY`
- `load_number VARCHAR(48) NOT NULL` (`UNIQUE (warehouse_id, load_number)`)
- `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`
- `dispatch_location_id UUID` (composite FK `(dispatch_location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT`)
- `status VARCHAR(24) NOT NULL DEFAULT 'draft'` (`CHECK status IN ('draft', 'loading', 'dispatched', 'cancelled')`)
- `carrier_name VARCHAR(120)`, `service_level VARCHAR(64)`, `vehicle_number VARCHAR(64)`, `driver_name VARCHAR(120)`, `tracking_reference VARCHAR(120)`, `handover_notes TEXT`
- `dispatched_by UUID REFERENCES users(id)`, `dispatched_at TIMESTAMPTZ`
- `cancelled_by UUID REFERENCES users(id)`, `cancelled_at TIMESTAMPTZ`, `cancel_reason TEXT`
- `idempotency_key VARCHAR(128)`, `request_fingerprint VARCHAR(64)`
- `version INTEGER NOT NULL DEFAULT 1`, `created_by UUID NOT NULL REFERENCES users(id)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`

### Table 2: `shipments`
- `id UUID PRIMARY KEY`
- `shipment_number VARCHAR(48) NOT NULL` (`UNIQUE (warehouse_id, shipment_number)`)
- `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`
- `client_id UUID NOT NULL` (`FK (client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id)`)
- `order_id UUID NOT NULL` (`FK (order_id, warehouse_id, client_id) REFERENCES outbound_orders(id, warehouse_id, client_id)`)
- `pack_task_id UUID NOT NULL REFERENCES pack_tasks(id) ON DELETE RESTRICT`
- `load_id UUID REFERENCES dispatch_loads(id) ON DELETE RESTRICT`
- `dispatch_location_id UUID` (`FK (dispatch_location_id, warehouse_id) REFERENCES locations(id, warehouse_id)`)
- `status VARCHAR(24) NOT NULL DEFAULT 'staged'` (`CHECK status IN ('staged', 'loading', 'dispatched', 'exception_hold', 'cancelled')`)
- Nullable Consignee & Address (`OQ-WH11-04`): `consignee_name VARCHAR(160)`, `consignee_phone VARCHAR(40)`, `consignee_email VARCHAR(160)`, `delivery_address_line1 VARCHAR(200)`, `delivery_address_line2 VARCHAR(200)`, `delivery_city VARCHAR(100)`, `delivery_state VARCHAR(100)`, `delivery_postal_code VARCHAR(32)`, `delivery_country VARCHAR(64)`
- Nullable Carrier & Tracking (`OQ-WH11-05`): `carrier_name VARCHAR(120)`, `service_level VARCHAR(64)`, `tracking_number VARCHAR(128)`, `vehicle_number VARCHAR(64)`, `driver_name VARCHAR(120)`, `handover_notes TEXT`
- Lifecycle & Attribution: `assigned_to UUID REFERENCES users(id)`, `assigned_at TIMESTAMPTZ`, `started_at TIMESTAMPTZ`, `dispatched_by UUID REFERENCES users(id)`, `dispatched_at TIMESTAMPTZ`, `cancelled_by UUID REFERENCES users(id)`, `cancelled_at TIMESTAMPTZ`, `cancel_reason TEXT`
- Concurrency & Idempotency: `idempotency_key VARCHAR(128)`, `request_fingerprint VARCHAR(64)`, `version INTEGER NOT NULL DEFAULT 1`, `created_by UUID NOT NULL REFERENCES users(id)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`

### Table 3: `shipment_packages`
- `id UUID PRIMARY KEY`
- `shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT`
- `package_id UUID NOT NULL REFERENCES pack_packages(id) ON DELETE RESTRICT`
- `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`
- `client_id UUID NOT NULL`
- `lpn_code VARCHAR(64) NOT NULL`
- `is_active BOOLEAN NOT NULL DEFAULT true`
- `verified_lpn_code VARCHAR(64)`, `verified_by UUID REFERENCES users(id)`, `verified_at TIMESTAMPTZ`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `UNIQUE (shipment_id, package_id)`
- `CHECK (verified_by IS NULL OR (verified_at IS NOT NULL AND verified_lpn_code IS NOT NULL))`

### Table 4: `dispatch_exceptions`
- `id UUID PRIMARY KEY`
- `shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT`
- `package_id UUID REFERENCES pack_packages(id) ON DELETE RESTRICT`
- `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`
- `exception_type VARCHAR(32) NOT NULL` (`CHECK IN ('damaged_at_dock', 'missing_package', 'lpn_mismatch', 'carrier_no_show', 'failed_handover', 'other')`)
- `reason TEXT NOT NULL`
- `resolution_status VARCHAR(32) NOT NULL DEFAULT 'open'` (`CHECK IN ('open', 'reopened', 'cancelled')`)
- `resolution_action VARCHAR(32)` (`CHECK IN ('reopen', 'cancel')`)
- `reported_by UUID NOT NULL REFERENCES users(id)`, `reported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `resolved_by UUID REFERENCES users(id)`, `resolved_at TIMESTAMPTZ`, `resolution_notes TEXT`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `CONSTRAINT chk_dispatch_exc_non_self CHECK (resolved_by IS NULL OR resolved_by <> reported_by)`

---

## 5. Constraint & Index Design
- `uq_shipments_active_order ON shipments(order_id) WHERE status <> 'cancelled'` (`OQ-WH11-01`).
- `uq_shipment_pkg_active ON shipment_packages(package_id) WHERE is_active = true` (`OQ-WH11-11`).
- `uq_shipments_idempotency ON shipments(warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL`.
- `uq_dispatch_loads_idempotency ON dispatch_loads(warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL`.
- Queue & Lookup Indexes: `idx_shipments_wh_status (warehouse_id, status, created_at)`, `idx_shipments_load (load_id) WHERE load_id IS NOT NULL`, `idx_dispatch_loads_wh_status (warehouse_id, status, created_at)`, `idx_dispatch_exc_wh_status (warehouse_id, resolution_status, created_at)`, `idx_dispatch_exc_shipment (shipment_id, created_at)`.
- **Service-Level Enforcements (beyond simple DDL):**
  - `pack_tasks.status = 'packed'` and all active `pack_packages.status = 'sealed'` at shipment creation and re-verified at dispatch confirmation.
  - `dispatch_location_id` verified active and `is_dispatch_eligible = true`.
  - All active `shipment_packages` rows have `verified_at IS NOT NULL` and `0` open `dispatch_exceptions` before `dispatched`.

---

## 6. Lifecycle & Transition Persistence Design
- **Allowed Transitions (`shipments`):**
  - `staged → loading` (start loading / assign operator)
  - `staged | loading → exception_hold` (report exception)
  - `exception_hold → staged | loading | cancelled` (non-self supervisor resolution)
  - `staged | loading → cancelled` (pre-dispatch cancel; sets `shipment_packages.is_active = false`)
  - `loading → dispatched` (all active packages verified, `idempotency_key` recorded, `dispatched_at` set)
- **Forbidden Transitions:** Any mutation out of `dispatched` or `cancelled` (blocked by trigger); `staged → dispatched` directly without `loading`/verification (blocked by service).

---

## 7. Transaction, Concurrency & Idempotency Design
- **Concurrent Shipment Creation:** `withTransaction` + `uq_shipments_active_order` prevents duplicate active shipments for the same `order_id`; idempotent replay returns existing active shipment.
- **Concurrent Package Assignment:** `FOR UPDATE` on `pack_packages` + `uq_shipment_pkg_active` guarantees a package belongs to at most one active shipment.
- **Dispatch Confirmation Races & Duplicates:** `FOR UPDATE` on `shipments` (and `dispatch_loads` if load-dispatched) + optimistic `version` check + `(warehouse_id, idempotency_key)` + SHA-256 `request_fingerprint` (replay returns `200`, mismatch returns `409`).

---

## 8. Audit & Immutability Design
- `trg_shipments_terminal_immutable`: `BEFORE UPDATE OR DELETE ON shipments` raises exception when `OLD.status IN ('dispatched', 'cancelled')`.
- `trg_dispatch_loads_terminal_immutable`: `BEFORE UPDATE OR DELETE ON dispatch_loads` raises exception when `OLD.status IN ('dispatched', 'cancelled')`.
- `trg_shipment_packages_immutable`: `BEFORE UPDATE OR DELETE ON shipment_packages` prevents `DELETE` and prevents mutations when `OLD.is_active = false` or parent shipment is `dispatched`.
- All mutations write `audit_logs` (`source_system = 'wh11'`) with `actor_id`, `actor_role`, `request_id`, `previous_value`, `new_value`, and `reason`.

---

## 9. RBAC Compatibility Notes
- Reuses `picking_operator` (`OQ-WH11-10`): `WH11_READ_ROLES = WH10_READ_ROLES`, `WH11_MANAGE_ROLES = WH10_MANAGE_ROLES`, `WH11_EXECUTE_ROLES = WH10_EXECUTE_ROLES`, `WH11_NAV_ROLES = WH11_READ_ROLES`.
- No new roles added; existing cross-module `RBAC_MATRIX.md` ambiguities are left untouched.

---

## 10. Proposed Migration Sequence (`0015_wh11_dispatch_shipping.sql`)
1. `CREATE TABLE IF NOT EXISTS dispatch_loads (...)` + indexes
2. `CREATE TABLE IF NOT EXISTS shipments (...)` + partial unique & queue indexes
3. `CREATE TABLE IF NOT EXISTS shipment_packages (...)` + partial unique active package index
4. `CREATE TABLE IF NOT EXISTS dispatch_exceptions (...)` + indexes
5. Immutability trigger functions & triggers (`trg_shipments_terminal_immutable`, `trg_dispatch_loads_terminal_immutable`, `trg_shipment_packages_immutable`)

---

## 11. Backfill & Rollback / Forward-Fix Plan
- **Backfill:** None required (greenfield WH-11 tables; packed orders in WH-10 become eligible on demand).
- **Forward-Fix / Rollback:** Additive migration only; in development, pre-data rollback drops `dispatch_exceptions`, `shipment_packages`, `shipments`, `dispatch_loads` in reverse dependency order. Production uses forward-fix migrations. Legacy `pg-mem` tests must exclude `'0015_wh11_dispatch_shipping.sql'` due to PL/pgSQL triggers.

---

## 12. Migration Verification Plan
- Run `npm run migrate --workspace=@ops/api` twice (apply + idempotent skip).
- Verify `information_schema.tables`, `pg_indexes`, and `pg_trigger` for the 4 tables and 3 triggers.
- Execute live PostgreSQL integration tests verifying `uq_shipments_active_order`, `uq_shipment_pkg_active`, `chk_dispatch_exc_non_self`, and immutability triggers.

---

## 13. Risks, Limitations & Unresolved Technical Questions
- **Minor Technical Note (Non-Blocking):** `pg-mem` cannot parse PL/pgSQL `BEFORE UPDATE OR DELETE` trigger blocks; legacy `pg-mem` test suites must add `'0015_wh11_dispatch_shipping.sql'` to `excludeFiles` in `WH11-D01`, while live PostgreSQL tests verify the triggers.

---

## 14. Implementation Status Statement
**No implementation was performed in `WH11-C01`.** No SQL migration files, contracts, backend code, RBAC rules, or frontend screens were created or modified.
