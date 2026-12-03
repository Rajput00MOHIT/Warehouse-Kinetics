# WH13-C01 — Schema & Migration Design

**Module:** WH-13 — Billing & Financial Reconciliation  
**Checkpoint:** `WH13-C01` — Schema & Migration Design  
**Date:** `2026-11-27`  
**Target Migration:** `backend/src/db/migrations/0017_wh13_billing_reconciliation.sql`  
**Design Verdict:** **`DESIGN COMPLETE — READY FOR WH13-D01`**

---

## A. Existing-State & Dependency Map

### Verified Existing Schema & Migrations (`0001`–`0016`)
- **Migration Sequence:** `0001_wh01_warehouse_location_setup.sql` through `0016_wh12_returns_rma.sql` are applied; next sequential migration is **`0017_wh13_billing_reconciliation.sql`**.
- **Reusable Master & Commercial Tables:**
  - `warehouses(id)` (`0001`), `users(id)` (`0005`), `audit_logs` (`0001`/`0002` with `prevent_audit_log_mutation()` trigger).
  - `clients(id, code, legal_name, currency, tax_country, tax_id_type, tax_identifier, billing_email, billing_address, status)` (`0003`).
  - `client_warehouse_allocations(client_id, warehouse_id, is_active)` (`0003`, unique `(client_id, warehouse_id)`).
  - `client_contracts(id, client_id, warehouse_id, contract_number, version, status, effective_date, expiry_date, billing_frequency, free_storage_days, minimum_billing_amount, created_by, approved_by)` (`0003`).
  - `rate_card_rules(id, contract_id, charge_category, activity_type, billing_unit, rate_amount, environment_filter, scope_key)` (`0003`).
- **Read-Only Operational Event Sources (`WH-04`–`WH-12`):**
  - `receipts` / `receipt_lines` (`0007`, `0008`), `putaway_placements` (`0009`), `inventory_balances` & `inventory_ledger_entries` (`0010`, `0013`, `0016`), `outbound_orders` (`0012`), `pick_executions` (`0013`), `pack_tasks` / `pack_packages` (`0014`), `shipments` / `shipment_packages` (`0015`), `return_receipts` / `return_inspections` (`0016`).
- **Confirmed Gaps Introduced by WH-13 (`0017`):** Controlled activity catalog, daily storage occupancy snapshots, billable-event snapshots, billing runs, immutable billing statements & statement lines, and non-self-approved adjustments.

---

## B. Entity-Relationship Model

Smallest coherent 6-table model satisfying `OQ-WH13-01`–`OQ-WH13-10`:

```
client_warehouse_allocations (WH-02) ──< billing_runs ──|| billing_statements ──< billing_statement_lines
        │                                       │                 │
        ├──< billing_storage_snapshots          │                 └──< billing_adjustments
        │                                       │
        └──< billable_events >──────────────────┘ (via billing_run_id)
                │
                └──> billing_activity_catalog (controlled activity_type)
                └──> client_contracts / rate_card_rules (snapshotted, not mutated)
```

---

## C. Table-by-Table Specification (`0017_wh13_billing_reconciliation.sql`)

### 1. `billing_activity_catalog`
- **Purpose:** Controlled canonical `activity_type` catalog mapped to `WH-04`–`WH-12` events (`OQ-WH13-04`), seeded idempotently with `ON CONFLICT DO NOTHING` while preserving backward compatibility with `0003` `rate_card_rules.activity_type`.
- **Columns:**
  - `activity_type VARCHAR(48) PRIMARY KEY`
  - `source_module VARCHAR(16) NOT NULL` (`'wh04' | 'wh05' | 'wh06' | 'wh09' | 'wh10' | 'wh11' | 'wh12' | 'wh13'`)
  - `charge_category VARCHAR(24) NOT NULL` (`CHECK (charge_category IN ('storage', 'handling', 'packaging', 'special'))`)
  - `default_billing_unit VARCHAR(24) NOT NULL` (`CHECK (default_billing_unit IN ('bin_day', 'unit', 'carton', 'order', 'hour'))`)
  - `description TEXT NOT NULL`
  - `is_active BOOLEAN NOT NULL DEFAULT true`
  - `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`

### 2. `billing_storage_snapshots`
- **Purpose:** Daily EOD storage occupancy (`bin_day` and `unit`) derived from `WH-06` (`OQ-WH13-02`, `OQ-WH13-03`).
- **Columns:**
  - `id UUID PRIMARY KEY`
  - `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`
  - `client_id UUID NOT NULL`
  - `snapshot_date_utc DATE NOT NULL`
  - `location_id UUID NOT NULL`
  - `product_id UUID NOT NULL`
  - `stock_state VARCHAR(24) NOT NULL` (`CHECK (stock_state IN ('available', 'blocked', 'damaged', 'quarantined'))`)
  - `on_hand_qty_base NUMERIC(14, 4) NOT NULL CHECK (on_hand_qty_base > 0)`
  - `first_received_at TIMESTAMPTZ NOT NULL`
  - `is_billable_state BOOLEAN NOT NULL` (false for `quarantined` by default per `OQ-WH13-03`)
  - `free_storage_days_applied INTEGER NOT NULL DEFAULT 0 CHECK (free_storage_days_applied >= 0)`
  - `billable_units NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (billable_units >= 0)`
  - `billable_bin_days NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (billable_bin_days >= 0)`
  - `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- **Constraints & Indexes:**
  - `fk_bill_stor_alloc FOREIGN KEY (client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT`
  - `fk_bill_stor_loc FOREIGN KEY (location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT`
  - `fk_bill_stor_prod FOREIGN KEY (product_id, client_id) REFERENCES products(id, client_id) ON DELETE RESTRICT`
  - `uq_bill_stor_daily UNIQUE (warehouse_id, client_id, snapshot_date_utc, location_id, product_id, stock_state)` — prevents duplicate daily snapshots.

### 3. `billable_events`
- **Purpose:** Immutable/lifecycle-tracked snapshot of an eligible `WH-04`–`WH-12` or storage event with contract/rate snapshot and `NUMERIC(14, 4)` calculation.
- **Columns:**
  - `id UUID PRIMARY KEY`
  - `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`
  - `client_id UUID NOT NULL`
  - `source_module VARCHAR(16) NOT NULL`
  - `source_entity_type VARCHAR(48) NOT NULL`
  - `source_entity_id UUID NOT NULL`
  - `activity_type VARCHAR(48) NOT NULL REFERENCES billing_activity_catalog(activity_type) ON DELETE RESTRICT`
  - `charge_category VARCHAR(24) NOT NULL CHECK (charge_category IN ('storage', 'handling', 'packaging', 'special'))`
  - `billing_unit VARCHAR(24) NOT NULL`
  - `quantity NUMERIC(14, 4) NOT NULL CHECK (quantity > 0)`
  - `event_timestamp TIMESTAMPTZ NOT NULL` (UTC original operational timestamp, `OQ-WH13-07`)
  - `contract_id UUID REFERENCES client_contracts(id) ON DELETE RESTRICT`
  - `contract_version INTEGER`
  - `rate_card_rule_id UUID REFERENCES rate_card_rules(id) ON DELETE RESTRICT`
  - `rate_amount NUMERIC(12, 4)` (`CHECK (rate_amount IS NULL OR rate_amount >= 0)`)
  - `calculated_amount NUMERIC(14, 4)` (`CHECK (calculated_amount IS NULL OR calculated_amount >= 0)`, `OQ-WH13-08`)
  - `currency VARCHAR(3) NOT NULL DEFAULT 'INR'`
  - `status VARCHAR(24) NOT NULL DEFAULT 'detected'` (`CHECK (status IN ('detected', 'validated', 'held_missing_rate', 'held_exception', 'rated', 'included_in_run', 'finalized', 'excluded'))`)
  - `hold_reason TEXT`
  - `billing_run_id UUID REFERENCES billing_runs(id) ON DELETE RESTRICT`
  - `idempotency_key VARCHAR(128) NOT NULL`
  - `request_fingerprint VARCHAR(64) NOT NULL`
  - `version INTEGER NOT NULL DEFAULT 1`
  - `created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
  - `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
  - `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- **Constraints & Indexes:**
  - `fk_bill_evt_alloc FOREIGN KEY (client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT`
  - `uq_bill_evt_source UNIQUE (warehouse_id, client_id, source_module, source_entity_type, source_entity_id, activity_type)` — prevents duplicate charges per source event.
  - `uq_bill_evt_idem UNIQUE (warehouse_id, idempotency_key)`
  - `idx_bill_evt_run_status ON billable_events(warehouse_id, client_id, status, event_timestamp)`

### 4. `billing_runs`
- **Purpose:** Period-scoped calculation, review, non-self approval, and finalization workflow (`OQ-WH13-05`, `OQ-WH13-07`).
- **Columns:**
  - `id UUID PRIMARY KEY`
  - `run_number VARCHAR(48) NOT NULL`
  - `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`
  - `client_id UUID NOT NULL`
  - `period_start_utc TIMESTAMPTZ NOT NULL`
  - `period_end_utc TIMESTAMPTZ NOT NULL`
  - `status VARCHAR(24) NOT NULL DEFAULT 'draft'` (`CHECK (status IN ('draft', 'calculating', 'pending_review', 'approved', 'finalized', 'failed', 'cancelled'))`)
  - `prepared_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
  - `approved_by UUID REFERENCES users(id) ON DELETE RESTRICT`
  - `approved_at TIMESTAMPTZ`
  - `finalized_at TIMESTAMPTZ`
  - `failure_reason TEXT`
  - `idempotency_key VARCHAR(128) NOT NULL`
  - `request_fingerprint VARCHAR(64) NOT NULL`
  - `version INTEGER NOT NULL DEFAULT 1`
  - `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
  - `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`
- **Constraints:**
  - `fk_bill_run_alloc FOREIGN KEY (client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT`
  - `uq_bill_run_wh_num UNIQUE (warehouse_id, run_number)`
  - `uq_bill_run_idem UNIQUE (warehouse_id, idempotency_key)`
  - `chk_bill_run_period CHECK (period_end_utc > period_start_utc)`
  - `chk_bill_run_non_self CHECK (approved_by IS NULL OR approved_by <> prepared_by)`
  - `uq_bill_run_active_period UNIQUE (warehouse_id, client_id, period_start_utc, period_end_utc)` (partial index `WHERE status IN ('approved', 'finalized')` — prevents duplicate finalized runs for the same period).

### 5. `billing_statements` & `billing_statement_lines`
- **Purpose:** Operational pre-tax billing statements (`OQ-WH13-01`, `OQ-WH13-05`, `OQ-WH13-06`, `OQ-WH13-08`).
- **`billing_statements`:**
  - `id UUID PRIMARY KEY`, `statement_number VARCHAR(48) NOT NULL`, `billing_run_id UUID NOT NULL UNIQUE REFERENCES billing_runs(id) ON DELETE RESTRICT`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `contract_id UUID NOT NULL REFERENCES client_contracts(id) ON DELETE RESTRICT`, `contract_version INTEGER NOT NULL`, `currency VARCHAR(3) NOT NULL`, `period_start_utc TIMESTAMPTZ NOT NULL`, `period_end_utc TIMESTAMPTZ NOT NULL`
  - Monetary columns (`NUMERIC(12, 2)`): `charges_subtotal`, `minimum_billing_topup` (`>= 0`), `pre_tax_total` (`= charges_subtotal + minimum_billing_topup`), `tax_rate_percent NUMERIC(6, 4) CHECK (tax_rate_percent IS NULL OR (tax_rate_percent >= 0 AND tax_rate_percent <= 100))`, `tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0`, `statement_total NUMERIC(12, 2) NOT NULL`
  - `status VARCHAR(24) NOT NULL DEFAULT 'draft'` (`CHECK (status IN ('draft', 'approved', 'finalized'))`), `finalized_at TIMESTAMPTZ`, `version INTEGER NOT NULL DEFAULT 1`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`
- **`billing_statement_lines`:**
  - `id UUID PRIMARY KEY`, `statement_id UUID NOT NULL REFERENCES billing_statements(id) ON DELETE RESTRICT`, `line_type VARCHAR(24) NOT NULL CHECK (line_type IN ('event_charge', 'storage_accrual', 'minimum_topup'))`, `billable_event_id UUID REFERENCES billable_events(id) ON DELETE RESTRICT`, `activity_type VARCHAR(48)`, `charge_category VARCHAR(24) NOT NULL`, `billing_unit VARCHAR(24) NOT NULL`, `quantity NUMERIC(14, 4) NOT NULL`, `rate_amount NUMERIC(12, 4) NOT NULL`, `raw_amount NUMERIC(14, 4) NOT NULL`, `rounded_amount NUMERIC(12, 2) NOT NULL` (`ROUND(raw_amount, 2)` half-up), `created_at TIMESTAMPTZ`
  - Partial unique index `uq_stmt_min_topup ON billing_statement_lines(statement_id) WHERE line_type = 'minimum_topup'` — enforces at most one minimum-billing top-up line per `(client, warehouse, period)` (`OQ-WH13-05`).
- **Immutability Triggers:**
  - `trg_billing_statements_finalized_immutable` (`BEFORE UPDATE OR DELETE ON billing_statements` when `OLD.status = 'finalized'` raises exception).
  - `trg_billing_statement_lines_immutable` (`BEFORE UPDATE OR DELETE ON billing_statement_lines` when parent statement is `finalized` raises exception).

### 6. `billing_adjustments`
- **Purpose:** Append-only credit/debit adjustments and post-finalization corrections (`OQ-WH13-09`).
- **Columns:**
  - `id UUID PRIMARY KEY`, `adjustment_number VARCHAR(48) NOT NULL`, `warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT`, `client_id UUID NOT NULL`, `statement_id UUID NOT NULL REFERENCES billing_statements(id) ON DELETE RESTRICT`, `billable_event_id UUID REFERENCES billable_events(id) ON DELETE RESTRICT`, `adjustment_type VARCHAR(16) NOT NULL CHECK (adjustment_type IN ('credit', 'debit'))`, `amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0)`, `reason TEXT NOT NULL CHECK (LENGTH(TRIM(reason)) > 0)`, `status VARCHAR(24) NOT NULL DEFAULT 'pending_approval'` (`CHECK (status IN ('pending_approval', 'approved', 'rejected', 'cancelled'))`), `created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `approved_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `approved_at TIMESTAMPTZ`, `rejection_reason TEXT`, `idempotency_key VARCHAR(128) NOT NULL`, `request_fingerprint VARCHAR(64) NOT NULL`, `version INTEGER NOT NULL DEFAULT 1`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`
- **Constraints & Trigger:**
  - `chk_bill_adj_non_self CHECK (approved_by IS NULL OR approved_by <> created_by)`
  - `uq_bill_adj_wh_num UNIQUE (warehouse_id, adjustment_number)`
  - `uq_bill_adj_idem UNIQUE (warehouse_id, idempotency_key)`
  - `trg_billing_adjustments_terminal_immutable` (`BEFORE UPDATE OR DELETE` when `OLD.status IN ('approved', 'rejected', 'cancelled')`).

---

## D–J. Locked Behavioral & Precision Rules

- **Billable-Event & Late-Arriving Events (`OQ-WH13-07`):** Events retain their original UTC `event_timestamp`; late events arriving after a period is `finalized` are collected by the next open `billing_runs` window (`status = 'rated'` and `billing_run_id IS NULL`).
- **Contract & Rate Snapshotting (`OQ-WH13-04`):** `billable_events` snapshots `contract_id`, `contract_version`, `rate_card_rule_id`, and `rate_amount` at rating time using the contract active on `event_timestamp::date`. Missing rates place the event in `held_missing_rate`.
- **Storage Billing (`OQ-WH13-02`, `OQ-WH13-03`):** Daily EOD snapshots from `WH-06` compute `free_storage_days` from `first_received_at`. `available`, `blocked`, and `damaged` are billable (`is_billable_state = true`); `quarantined` is excluded (`is_billable_state = false`) by default.
- **Minimum Billing (`OQ-WH13-05`):** When `charges_subtotal < client_contracts.minimum_billing_amount`, insert one `minimum_topup` line equal to `ROUND(minimum_billing_amount - charges_subtotal, 2)` before adjustments.
- **Precision & Rounding (`OQ-WH13-08`):** Raw calculations use `NUMERIC(14, 4)`; PostgreSQL `ROUND(raw_amount, 2)` (half-up for positive amounts) produces `rounded_amount NUMERIC(12, 2)`, and `charges_subtotal` equals `SUM(rounded_amount)` so statement totals reconcile exactly to displayed lines.

---

## K. RBAC & Scope Enforcement (All 9 Canonical Roles Verified)

Verified in [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts) and [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md) (`OQ-WH13-10` — zero new roles):
- **`WH13_READ_ROLES` / `WH13_NAV_ROLES`:** `['warehouse_admin', 'warehouse_owner', 'warehouse_manager', 'finance_manager', 'viewer']`
- **`WH13_PREPARE_ROLES`** (event ingestion/rating, billing run draft/calculate, adjustment proposal): `['warehouse_admin', 'warehouse_manager', 'finance_manager']`
- **`WH13_APPROVE_ROLES`** (billing run approve/finalize, adjustment approve/reject — non-self `approved_by <> created_by` / `prepared_by`): `['warehouse_admin', 'warehouse_owner', 'finance_manager']`
- **Explicitly Excluded from WH-13 Financial Access:** `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`.
- **Scope Enforcement:** Every repository query filters by `warehouse_id` against `principal.warehouseIds` unless `principal.hasGlobalWarehouseAccess === true`.

---

## L. Migration & Deployment Plan

- **Proposed Migration:** `backend/src/db/migrations/0017_wh13_billing_reconciliation.sql`
- **Ordered DDL (Additive Only):**
  1. `billing_activity_catalog` + idempotent seed rows (`ON CONFLICT (activity_type) DO NOTHING`)
  2. `billing_storage_snapshots`
  3. `billing_runs`
  4. `billable_events`
  5. `billing_statements` & `billing_statement_lines`
  6. `billing_adjustments`
  7. Indexes + `BEFORE UPDATE OR DELETE` immutability triggers (`CREATE OR REPLACE FUNCTION`, `DROP TRIGGER IF EXISTS ... CREATE TRIGGER`)
- **Rollback / Recovery:** Additive migration; failed `billing_runs` transition to `failed` and can be safely retried/cancelled without touching finalized statements. Legacy `pg-mem` tests should add `'0017_wh13_billing_reconciliation.sql'` to `excludeFiles` if `pg-mem` lacks PL/pgSQL trigger syntax.

---

## M. Verification Plan (WH13-D01 / F01)

- **Live PostgreSQL Required (not `pg-mem`):**
  1. `NUMERIC(14, 4)` -> `ROUND(..., 2)` half-up rounding & statement total reconciliation.
  2. Immutability triggers (`trg_billing_statements_finalized_immutable`, `trg_billing_statement_lines_immutable`, `trg_billing_adjustments_terminal_immutable`).
  3. Non-self DB constraints (`chk_bill_run_non_self`, `chk_bill_adj_non_self`).
  4. Partial unique indexes (`uq_bill_run_active_period`, `uq_stmt_min_topup`) and `(warehouse_id, idempotency_key)` replay/`409` conflict.
  5. Unique source-event identity (`uq_bill_evt_source`), `held_missing_rate` handling, `quarantined` exclusion & `free_storage_days`, late-arriving event inclusion in next open period, RBAC (`finance_manager` vs excluded `picking_operator`), and warehouse-scope isolation.
