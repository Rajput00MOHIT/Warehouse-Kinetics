# WH12-C01 — Schema & Migration Design

**Module:** WH-12 — Returns & Reverse Logistics (RMA)  
**Checkpoint:** `WH12-C01` — Schema & Migration Design  
**Date:** `2026-11-27`  
**Status:** **`DESIGN COMPLETE (READY FOR WH12-D01)`**

> [!IMPORTANT]
> This checkpoint is **design and documentation only**. No SQL migration files, database schemas, contracts, backend code, RBAC rules, or frontend screens were created or modified in `WH12-C01`.

---

## 1. Preflight Evidence & Inspected Source Files
- **Roadmap & Locked Decisions:** [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md), [wh12-b02-product-owner-decision-lock.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-12/wh12-b02-product-owner-decision-lock.md), [wh12-b01-workflows-and-business-rules-proposal.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-12/wh12-b01-workflows-and-business-rules-proposal.md), [wh12-a01-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-12/wh12-a01-domain-research-and-existing-state-audit.md), [wms-rd-01-operational-research-discovery.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wms-rd-01-operational-research-discovery.md).
- **Migrations & Schemas Inspected:** `0001` (`locations`), `0003` (`client_warehouse_allocations`), `0006` (`products`), `0007` (`inbound_orders` / `receiving_discrepancies`), `0010` (`inventory_balances`, `inventory_ledger_entries`), `0012` (`outbound_orders`), `0013` (`chk_inv_ledger_type` 14-value constraint + `pick_out`), `0014` (`pack_tasks`, `pack_packages`), `0015` (`shipments`).
- **Migration Sequence Confirmed:** `0015_wh11_dispatch_shipping.sql` is the latest migration; **`0016_wh12_returns_rma.sql`** is the next migration.
- **RBAC:** [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md) & [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts).

---

## 2. Locked Decision Traceability Matrix (`OQ-WH12-01` – `OQ-WH12-10`)

| Decision | Locked Selection (WH12-B02) | Schema / Service Enforcement |
| --- | --- | --- |
| `OQ-WH12-01` | Pre-authorized + unplanned/blind intake | `rma_requests.is_unplanned BOOLEAN`, initial `status IN ('expected', 'received', 'exception_hold')` |
| `OQ-WH12-02` | Unified RMA with `return_type` | `rma_requests.return_type IN ('customer_return', 'carrier_rto')` |
| `OQ-WH12-03` | Optional `order_id`/`shipment_id`; over-return → `exception_hold` | Nullable `order_id`/`shipment_id` FKs + `return_exceptions` (`over_return`) |
| `OQ-WH12-04` | Receipt posts identified SKUs to WH-06 `quarantined` | `return_receipts.ledger_entry_id NOT NULL` posting via WH-06 `stock_state = 'quarantined'` |
| `OQ-WH12-05` | 4 grades (`A/B/C/D`), 6 dispositions | `CHECK` constraints on `return_inspections.grade` and `disposition_action` (no `client_claim`) |
| `OQ-WH12-06` | Non-self approval (`restock_available`, `rtv`, `scrap`, exceptions) | `chk_return_insp_non_self`, `chk_return_insp_high_risk_approval`, `chk_return_exc_non_self` |
| `OQ-WH12-07` | Additive WH-06 `chk_inv_ledger_type` | `ALTER TABLE inventory_ledger_entries` preserving all 14 `0013` types + `'return_receipt'`, `'return_rtv_out'`, `'return_scrap_out'` |
| `OQ-WH12-08` | Unknown SKU → `exception_hold`, no `inventory_balances` pollution | Nullable `rma_lines.product_id`; `return_receipts.product_id NOT NULL` blocks WH-06 posting until mapped |
| `OQ-WH12-09` | Reuse canonical roles (no `returns_operator`) | `WH12_EXECUTE_ROLES`, `WH12_MANAGE_ROLES`, `WH12_READ_ROLES`, `WH12_NAV_ROLES` |
| `OQ-WH12-10` | Exclude refunds, credit memos, carrier return-label APIs | No financial/billing or external carrier API tables/columns |

---

## 3. Proposed Entity-Relationship Model
- `rma_requests` (`1`) ──< (`1..N`) `rma_lines`
- `rma_lines` (`1`) ──< (`0..N`) `return_receipts` ──> (`1`) WH-06 `inventory_ledger_entries`
- `rma_lines` (`1`) ──< (`0..N`) `return_inspections` ──> (`0..1`) WH-06 `inventory_ledger_entries`
- `rma_requests` (`1`) ──< (`0..N`) `return_exceptions` >── (`0..1`) `rma_lines`
- Read-only upstream references: `rma_requests.order_id` → `outbound_orders`, `rma_requests.shipment_id` → `shipments`.

---

## 4. Table-by-Table Schema Specification (`0016_wh12_returns_rma.sql`)

### Table 1: `rma_requests`
- **Purpose:** Return case / authorization & intake header.
- **PK:** `id UUID PRIMARY KEY`
- **Columns:** `rma_number VARCHAR(48) NOT NULL`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `return_type VARCHAR(24) NOT NULL`, `is_unplanned BOOLEAN NOT NULL DEFAULT false`, `order_id UUID`, `shipment_id UUID`, `lpn_code VARCHAR(64)`, `carrier_name VARCHAR(120)`, `tracking_number VARCHAR(128)`, `reason_code VARCHAR(48)`, `notes TEXT`, `status VARCHAR(24) NOT NULL DEFAULT 'expected'`, `assigned_to UUID`, `assigned_at TIMESTAMPTZ`, `closed_at TIMESTAMPTZ`, `cancelled_by UUID`, `cancelled_at TIMESTAMPTZ`, `cancel_reason TEXT`, `version INTEGER NOT NULL DEFAULT 1`, `created_by UUID NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- **Constraints:** `UNIQUE (warehouse_id, rma_number)`, `FK (client_id, warehouse_id) REFERENCES client_warehouse_allocations`, `FK (order_id, warehouse_id, client_id) REFERENCES outbound_orders` (nullable), `FK (shipment_id) REFERENCES shipments(id)` (nullable), `CHECK (return_type IN ('customer_return', 'carrier_rto'))`, `CHECK (status IN ('expected', 'partially_received', 'received', 'inspecting', 'dispositioned', 'exception_hold', 'cancelled'))`.

### Table 2: `rma_lines`
- **Purpose:** Expected and/or received return line items (supports partial receipt, partial inspection, partial disposition, and unknown-SKU hold).
- **PK:** `id UUID PRIMARY KEY`
- **Columns:** `rma_id UUID NOT NULL REFERENCES rma_requests(id) ON DELETE RESTRICT`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID` (nullable for unknown SKU), `unknown_sku_description TEXT`, `base_uom VARCHAR(16)`, `expected_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0`, `received_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0`, `inspected_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0`, `dispositioned_base_qty NUMERIC(14, 4) NOT NULL DEFAULT 0`, `batch_number VARCHAR(100)`, `serial_number VARCHAR(128)`, `expiry_date DATE`, `status VARCHAR(24) NOT NULL DEFAULT 'expected'`, `version INTEGER NOT NULL DEFAULT 1`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.
- **Constraints:** `FK (product_id, client_id) REFERENCES products(id, client_id)`, `CHECK (product_id IS NOT NULL OR unknown_sku_description IS NOT NULL)`, `CHECK (base_uom IS NULL OR base_uom IN ('unit', 'kg', 'litre'))`, `CHECK (expected_base_qty >= 0 AND received_base_qty >= 0 AND inspected_base_qty >= 0 AND inspected_base_qty <= received_base_qty AND dispositioned_base_qty >= 0 AND dispositioned_base_qty <= inspected_base_qty)`, `CHECK (status IN ('expected', 'partially_received', 'received', 'inspecting', 'dispositioned', 'short_closed', 'cancelled'))`.

### Table 3: `return_receipts`
- **Purpose:** Immutable physical dock receipt records linked 1:1 to WH-06 `return_receipt` ledger entry (`stock_state = 'quarantined'`).
- **PK:** `id UUID PRIMARY KEY`
- **Columns:** `receipt_number VARCHAR(48) NOT NULL`, `rma_id UUID NOT NULL REFERENCES rma_requests(id)`, `rma_line_id UUID NOT NULL REFERENCES rma_lines(id)`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `location_id UUID NOT NULL`, `base_uom VARCHAR(16) NOT NULL`, `received_qty_base NUMERIC(14, 4) NOT NULL CHECK (received_qty_base > 0)`, `batch_number VARCHAR(100)`, `serial_number VARCHAR(128)`, `expiry_date DATE`, `ledger_entry_id UUID NOT NULL REFERENCES inventory_ledger_entries(id)`, `idempotency_key VARCHAR(128) NOT NULL`, `request_fingerprint VARCHAR(64) NOT NULL`, `received_by UUID NOT NULL REFERENCES users(id)`, `received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- **Constraints:** `FK (location_id, warehouse_id) REFERENCES locations(id, warehouse_id)`, `FK (product_id, client_id) REFERENCES products(id, client_id)`, `UNIQUE (warehouse_id, receipt_number)`, `UNIQUE (warehouse_id, idempotency_key)`.

### Table 4: `return_inspections`
- **Purpose:** Inspection grading, disposition execution, and non-self approval per inspected quantity slice.
- **PK:** `id UUID PRIMARY KEY`
- **Columns:** `inspection_number VARCHAR(48) NOT NULL`, `rma_id UUID NOT NULL REFERENCES rma_requests(id)`, `rma_line_id UUID NOT NULL REFERENCES rma_lines(id)`, `warehouse_id UUID NOT NULL`, `client_id UUID NOT NULL`, `product_id UUID NOT NULL`, `inspected_qty_base NUMERIC(14, 4) NOT NULL CHECK (inspected_qty_base > 0)`, `grade VARCHAR(24) NOT NULL`, `disposition_action VARCHAR(24)`, `target_location_id UUID`, `condition_notes TEXT`, `status VARCHAR(24) NOT NULL DEFAULT 'inspected'`, `inspected_by UUID NOT NULL REFERENCES users(id)`, `inspected_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, `approved_by UUID REFERENCES users(id)`, `approved_at TIMESTAMPTZ`, `disposition_ledger_entry_id UUID REFERENCES inventory_ledger_entries(id)`, `idempotency_key VARCHAR(128)`, `request_fingerprint VARCHAR(64)`, `version INTEGER NOT NULL DEFAULT 1`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.
- **Constraints:**
  - `CHECK (grade IN ('grade_a_sellable', 'grade_b_rework', 'grade_c_damaged', 'grade_d_scrap'))`
  - `CHECK (disposition_action IS NULL OR disposition_action IN ('restock_available', 'keep_quarantined', 'mark_damaged', 'rework', 'rtv', 'scrap'))`
  - `CHECK (status IN ('inspected', 'pending_approval', 'dispositioned', 'reopened'))`
  - `CONSTRAINT chk_return_insp_non_self CHECK (approved_by IS NULL OR approved_by <> inspected_by)`
  - `CONSTRAINT chk_return_insp_high_risk_approval CHECK (disposition_action IS NULL OR disposition_action NOT IN ('restock_available', 'rtv', 'scrap') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))`

### Table 5: `return_exceptions`
- **Purpose:** Exception tracking (`unknown_sku`, `over_return`, `unexpected_sku`, `batch_serial_mismatch`, `damaged_unsafe`, `other`) and non-self resolution.
- **PK:** `id UUID PRIMARY KEY`
- **Constraints:** `CHECK (resolution_status IN ('open', 'resolved_mapped', 'reopened', 'cancelled'))`, `CHECK (resolution_action IS NULL OR resolution_action IN ('map_sku', 'accept_overage', 'reopen', 'cancel'))`, `CONSTRAINT chk_return_exc_non_self CHECK (resolved_by IS NULL OR resolved_by <> reported_by)`.

---

## 5. Foreign-Key & Ownership Map
- WH-12 owns `rma_requests`, `rma_lines`, `return_receipts`, `return_inspections`, `return_exceptions`.
- WH-06 owns `inventory_balances` and `inventory_ledger_entries`.
- WH-08 (`outbound_orders`) and WH-11 (`shipments`) are strictly read-only optional references.

---

## 6. Constraint & Index Specification
- `uq_rma_wh_num ON rma_requests(warehouse_id, rma_number)`
- `idx_rma_wh_status ON rma_requests(warehouse_id, status, created_at)`
- `idx_rma_lines_rma ON rma_lines(rma_id, status)`
- `uq_return_receipts_idem ON return_receipts(warehouse_id, idempotency_key)`
- `uq_return_insp_idem ON return_inspections(warehouse_id, idempotency_key) WHERE idempotency_key IS NOT NULL`
- `idx_return_exc_wh_status ON return_exceptions(warehouse_id, resolution_status, created_at)`
- **Immutability Triggers:**
  - `trg_rma_requests_terminal_immutable`: blocks UPDATE/DELETE when `OLD.status IN ('dispositioned', 'cancelled')`.
  - `trg_return_receipts_immutable`: strictly append-only (blocks UPDATE/DELETE).
  - `trg_return_inspections_terminal_immutable`: blocks UPDATE/DELETE when `OLD.status = 'dispositioned'`.

---

## 7. Quantity & State Integrity Rules
- **DB-enforced:** `0 <= dispositioned_base_qty <= inspected_base_qty <= received_base_qty`, `received_qty_base > 0`, `inspected_qty_base > 0`.
- **Service-enforced (transactional `FOR UPDATE`):**
  - Over-return detection (`received_base_qty > expected_base_qty` or `> shipped_qty`) creates an `over_return` exception and transitions `rma_requests.status = 'exception_hold'`.
  - Closure to `dispositioned` requires every non-cancelled `rma_line` to satisfy `dispositioned_base_qty = received_base_qty` (and `received_base_qty > 0` or `short_closed`) and `0` open `return_exceptions`.
  - WH-03 `track_batch`, `track_serial`, and `track_expiry` validated on receipt and inspection (`grade_a_sellable` blocked if `expiry_date <= CURRENT_DATE`).

---

## 8. WH-06 Ledger Integration Design
- **Additive `chk_inv_ledger_type` (`0016`):** Preserves all 14 `0013` movement types (`putaway_receipt`..`pick_out`) and adds `'return_receipt'`, `'return_rtv_out'`, `'return_scrap_out'`.
- **Service Calls to `Wh06Repository` / `Wh06Service` inside `withTransaction`:**
  1. *Receipt:* `Wh06Repository.upsertBalance` / `insertLedgerEntry` (`movementType: 'return_receipt'`, `stockState: 'quarantined'`, `+receivedQtyBase`, `sourceModule: 'wh12'`).
  2. *Disposition `restock_available` / `mark_damaged`:* WH-06 state transfer (`state_transfer_out` from `quarantined` + `state_transfer_in` to `available` or `damaged`).
  3. *Disposition `rtv` / `scrap`:* WH-06 outbound deduction (`return_rtv_out` or `return_scrap_out` `-qty` from `quarantined`/`damaged`).

---

## 9. RBAC & Separation-of-Duties Mapping (`OQ-WH12-09`)
- `WH12_EXECUTE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`.
- `WH12_MANAGE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`.
- `WH12_READ_ROLES` / `WH12_NAV_ROLES`: `WH12_EXECUTE_ROLES` + `warehouse_owner`, `viewer` (`picking_operator` and `finance_manager` excluded from WH-12 floor ops).

---

## 10. Migration Sequence & Safety Plan (`0016_wh12_returns_rma.sql`)
1. `ALTER TABLE inventory_ledger_entries DROP CONSTRAINT IF EXISTS chk_inv_ledger_type; ADD CONSTRAINT chk_inv_ledger_type CHECK (...)` (all 14 existing + 3 new return types).
2. `CREATE TABLE IF NOT EXISTS rma_requests (...)` + indexes.
3. `CREATE TABLE IF NOT EXISTS rma_lines (...)` + indexes.
4. `CREATE TABLE IF NOT EXISTS return_receipts (...)` + indexes.
5. `CREATE TABLE IF NOT EXISTS return_inspections (...)` + indexes.
6. `CREATE TABLE IF NOT EXISTS return_exceptions (...)` + indexes.
7. Immutability trigger functions & triggers.
- **Zero-Destructive-Change & Rollback:** Strictly additive; existing `inventory_ledger_entries` rows remain 100% valid. Legacy `pg-mem` test suites must exclude `'0016_wh12_returns_rma.sql'` for PL/pgSQL triggers while live PostgreSQL tests verify triggers.

---

## 11. Verification Strategy
- Replay `npm run migrate --workspace=@ops/api` twice on local PostgreSQL.
- Verify `chk_inv_ledger_type` definition in `pg_constraint` includes all 17 values.
- Live PostgreSQL tests verifying quarantine-first receipt, non-self approval constraints, unknown-SKU `exception_hold`, over-return `exception_hold`, idempotency, and immutability triggers.

---

## 12. Unresolved Questions, Risks & Dependencies
- None blocking `WH12-D01`. All 10 PO decisions (`OQ-WH12-01`–`10`) are locked and mapped.

---

## 13. Readiness Verdict & Recommended Next Checkpoint
**Readiness Verdict:** **`READY FOR WH12-D01`**  
**Next Checkpoint:** **`WH12-D01` — Migration `0016_wh12_returns_rma.sql`, Shared Zod Contracts & Core WH-12 Backend API** *(not started; awaiting explicit authorization)*.
