# Module 04 · Inbound & Receiving (WH-04) — Schema & Migration Plan

**Module / Process ID:** Module 04 / WH-04  
**Phase / Step:** Phase C · Step 01 — Schema and Migration Plan  
**Status:** Schema Plan Ready for Review (Do Not Implement or Execute Migration Until Approved)  
**Linked Documents:**
- [wh-04-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-04/wh-04-domain-research.md)
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
- [0001_wh01_warehouse_location_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0001_wh01_warehouse_location_setup.sql)
- [0002_wh01_audit_immutability_trigger.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0002_wh01_audit_immutability_trigger.sql)
- [0003_wh02_client_contract_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0003_wh02_client_contract_setup.sql)
- [0005_auth_users_sessions.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0005_auth_users_sessions.sql)
- [0006_wh03_product_master.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0006_wh03_product_master.sql)
- [migrator.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrator.ts)
- [audit.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh01/audit.contract.ts)

---

## 1. Verified Migration Sequence & Repository State

Inspection of `backend/src/db/migrations/` confirms 6 existing migrations:
1. `0001_wh01_warehouse_location_setup.sql`
2. `0002_wh01_audit_immutability_trigger.sql`
3. `0003_wh02_client_contract_setup.sql`
4. `0004_wh02_wh01_client_fk_conversion.sql`
5. `0005_auth_users_sessions.sql`
6. `0006_wh03_product_master.sql`

- **Proposed Next Migration:** `0007_wh04_inbound_receiving.sql`.
- **Checksum Compatibility:** Executed via [migrator.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrator.ts) inside a single transaction with SHA-256 checksum recorded in `schema_migrations`. Historical migrations `0001`–`0006` remain untouched.
- **Additive Prerequisite on `locations` (`0001`):** `locations` currently has `PRIMARY KEY (id)` without `UNIQUE (id, warehouse_id)`. Migration `0007` will add `CONSTRAINT uq_locations_id_wh UNIQUE (id, warehouse_id)` (non-destructive) so `receipts` can enforce warehouse-consistent location FKs at the database level.

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    CLIENT_WAREHOUSE_ALLOCATIONS ||--o{ INBOUND_ORDERS : "authorizes"
    INBOUND_ORDERS ||--o{ INBOUND_LINES : "expects"
    INBOUND_ORDERS ||--o{ RECEIPTS : "fulfilled by"
    CLIENT_WAREHOUSE_ALLOCATIONS ||--o{ RECEIPTS : "authorizes blind/expected"
    LOCATIONS ||--o{ RECEIPTS : "receives / quarantines at"
    RECEIPTS ||--o{ RECEIPT_LINES : "records"
    INBOUND_LINES ||--o{ RECEIPT_LINES : "maps to"
    PRODUCTS ||--o{ INBOUND_LINES : "referenced by"
    PRODUCTS ||--o{ RECEIPT_LINES : "counted for"
    RECEIPT_LINES ||--o{ RECEIPT_LINE_TRACKING : "captures lot/serial/expiry"
    RECEIPTS ||--o{ RECEIPT_DISCREPANCIES : "logs"
    RECEIPT_LINES ||--o{ RECEIPT_DISCREPANCIES : "flags"
```

---

## 3. Proposed Table Definitions (PostgreSQL 16+)

### 3.1 `inbound_orders`
- **Purpose:** Expected inbound shipment / ASN / PO header scoped to `(client_id, warehouse_id)`.

| Column | Type | Nullability / Default | Constraints & Notes |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `warehouse_id` | `UUID` | `NOT NULL` | |
| `client_id` | `UUID` | `NOT NULL` | `FOREIGN KEY (client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT` |
| `inbound_number` | `VARCHAR(48)` | `NOT NULL` | `UNIQUE (warehouse_id, inbound_number)` |
| `reference_type` | `VARCHAR(24)` | `NOT NULL` | `CHECK (reference_type IN ('PO', 'ASN', 'transfer', 'manual'))` |
| `reference_number` | `VARCHAR(80)` | `NOT NULL` | Client/external PO or ASN reference |
| `supplier_name` | `VARCHAR(160)` | `NULL` | Optional vendor/sender name |
| `carrier_name` | `VARCHAR(120)` | `NULL` | Lightweight Phase 1 arrival metadata |
| `vehicle_number` | `VARCHAR(48)` | `NULL` | Lightweight Phase 1 arrival metadata |
| `expected_arrival_at` | `TIMESTAMPTZ` | `NULL` | Optional expected date/time |
| `arrived_at` | `TIMESTAMPTZ` | `NULL` | Set on check-in |
| `status` | `VARCHAR(24)` | `NOT NULL DEFAULT 'draft'` | `CHECK (status IN ('draft', 'expected', 'arrived', 'receiving', 'partially_received', 'completed', 'cancelled'))` |
| `closed_short` | `BOOLEAN` | `NOT NULL DEFAULT false` | True when closed with remaining expected balance |
| `close_short_reason` | `TEXT` | `NULL` | `CHECK (NOT closed_short OR close_short_reason IS NOT NULL)` |
| `closed_short_by` | `UUID` | `NULL` | `REFERENCES users(id) ON DELETE RESTRICT` |
| `cancel_reason` | `TEXT` | `NULL` | `CHECK (status <> 'cancelled' OR cancel_reason IS NOT NULL)` |
| `notes` | `TEXT` | `NULL` | |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1` | Optimistic concurrency counter |
| `created_by` | `UUID` | `NOT NULL` | `REFERENCES users(id) ON DELETE RESTRICT` |
| `released_by` | `UUID` | `NULL` | `REFERENCES users(id) ON DELETE RESTRICT` |
| `released_at` | `TIMESTAMPTZ` | `NULL` | |
| `checked_in_by` | `UUID` | `NULL` | `REFERENCES users(id) ON DELETE RESTRICT` |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

- **Composite Unique Key:** `uq_inbound_orders_id_client UNIQUE (id, client_id)` (enforces client ownership consistency on `inbound_lines` and `receipts`).

### 3.2 `inbound_lines`
- **Purpose:** Expected SKU lines and cumulative received progress per inbound order.

| Column | Type | Nullability / Default | Constraints & Notes |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `inbound_order_id` | `UUID` | `NOT NULL` | |
| `client_id` | `UUID` | `NOT NULL` | `FOREIGN KEY (inbound_order_id, client_id) REFERENCES inbound_orders(id, client_id) ON DELETE CASCADE` |
| `line_number` | `INTEGER` | `NOT NULL` | `CHECK (line_number >= 1)`; `UNIQUE (inbound_order_id, line_number)` |
| `product_id` | `UUID` | `NOT NULL` | `FOREIGN KEY (product_id, client_id) REFERENCES products(id, client_id) ON DELETE RESTRICT` |
| `expected_uom_code` | `VARCHAR(24)` | `NOT NULL` | `FOREIGN KEY (product_id, expected_uom_code) REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT` |
| `expected_qty` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (expected_qty > 0)` |
| `uom_multiplier_snapshot` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (uom_multiplier_snapshot > 0)` |
| `expected_base_qty` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (expected_base_qty > 0)` |
| `received_accepted_base_qty` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | `CHECK (received_accepted_base_qty >= 0)` |
| `received_damaged_base_qty` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | `CHECK (received_damaged_base_qty >= 0)` |
| `line_status` | `VARCHAR(24)` | `NOT NULL DEFAULT 'open'` | `CHECK (line_status IN ('open', 'partially_received', 'received', 'closed_short'))` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

### 3.3 `receipts` (Physical Delivery / Receiving Session / GRN)
- **Purpose:** Represents a single physical delivery receiving session and finalizes into an immutable GRN.

| Column | Type | Nullability / Default | Constraints & Notes |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `warehouse_id` | `UUID` | `NOT NULL` | |
| `client_id` | `UUID` | `NOT NULL` | `FOREIGN KEY (client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id) ON DELETE RESTRICT` |
| `inbound_order_id` | `UUID` | `NULL` | `FOREIGN KEY (inbound_order_id, client_id) REFERENCES inbound_orders(id, client_id) ON DELETE RESTRICT` |
| `grn_number` | `VARCHAR(48)` | `NOT NULL` | `UNIQUE (warehouse_id, grn_number)` |
| `receiving_location_id` | `UUID` | `NOT NULL` | `FOREIGN KEY (receiving_location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT` |
| `quarantine_location_id` | `UUID` | `NULL` | `FOREIGN KEY (quarantine_location_id, warehouse_id) REFERENCES locations(id, warehouse_id) ON DELETE RESTRICT` |
| `is_blind_receiving` | `BOOLEAN` | `NOT NULL DEFAULT false` | `CHECK (inbound_order_id IS NOT NULL OR is_blind_receiving = true)` |
| `carrier_name` | `VARCHAR(120)` | `NULL` | |
| `vehicle_number` | `VARCHAR(48)` | `NULL` | |
| `arrived_at` | `TIMESTAMPTZ` | `NULL` | |
| `status` | `VARCHAR(24)` | `NOT NULL DEFAULT 'in_progress'` | `CHECK (status IN ('in_progress', 'pending_approval', 'completed', 'cancelled'))` |
| `has_discrepancies` | `BOOLEAN` | `NOT NULL DEFAULT false` | |
| `received_by` | `UUID` | `NOT NULL` | `REFERENCES users(id) ON DELETE RESTRICT` |
| `approved_by` | `UUID` | `NULL` | `REFERENCES users(id) ON DELETE RESTRICT` |
| `approved_at` | `TIMESTAMPTZ` | `NULL` | |
| `approval_reason` | `TEXT` | `NULL` | |
| `cancel_reason` | `TEXT` | `NULL` | `CHECK (status <> 'cancelled' OR cancel_reason IS NOT NULL)` |
| `completion_idempotency_key` | `VARCHAR(128)` | `NULL` | Partial unique `(warehouse_id, completion_idempotency_key)` |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1` | Optimistic concurrency counter |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | `CHECK (status <> 'completed' OR completed_at IS NOT NULL)` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

- **Non-Self-Approval & Discrepancy Constraints on `receipts`:**
  - `chk_receipts_no_self_approval CHECK (approved_by IS NULL OR approved_by <> received_by)`
  - `chk_receipts_discrepancy_requires_approval CHECK (status <> 'completed' OR NOT has_discrepancies OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))`

### 3.4 `receipt_lines`
- **Purpose:** Counted, accepted, damaged, and rejected quantities per SKU and UOM in a receiving session.

| Column | Type | Nullability / Default | Constraints & Notes |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `receipt_id` | `UUID` | `NOT NULL` | `REFERENCES receipts(id) ON DELETE CASCADE` |
| `inbound_line_id` | `UUID` | `NULL` | `REFERENCES inbound_lines(id) ON DELETE RESTRICT` |
| `client_id` | `UUID` | `NOT NULL` | |
| `product_id` | `UUID` | `NOT NULL` | `FOREIGN KEY (product_id, client_id) REFERENCES products(id, client_id) ON DELETE RESTRICT` |
| `counted_uom_code` | `VARCHAR(24)` | `NOT NULL` | `FOREIGN KEY (product_id, counted_uom_code) REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT` |
| `uom_multiplier_snapshot` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (uom_multiplier_snapshot > 0)` |
| `counted_qty` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (counted_qty >= 0)` |
| `accepted_qty` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (accepted_qty >= 0)` |
| `damaged_qty` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | `CHECK (damaged_qty >= 0)` |
| `rejected_qty` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | `CHECK (rejected_qty >= 0)` |
| `accepted_base_qty` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (accepted_base_qty >= 0)` |
| `damaged_base_qty` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | `CHECK (damaged_base_qty >= 0)` |
| `rejected_base_qty` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | `CHECK (rejected_base_qty >= 0)` |
| `putaway_handoff_status` | `VARCHAR(24)` | `NOT NULL DEFAULT 'none'` | `CHECK (putaway_handoff_status IN ('none', 'awaiting_putaway', 'putaway_completed'))` |
| `idempotency_key` | `VARCHAR(128)` | `NULL` | Partial unique `(receipt_id, idempotency_key)` |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1` | |
| `recorded_by` | `UUID` | `NOT NULL` | `REFERENCES users(id) ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

- **Quantity Reconciliation Check:** `chk_receipt_lines_qty_sum CHECK (counted_qty = accepted_qty + damaged_qty + rejected_qty)`.

### 3.5 `receipt_line_tracking`
- **Purpose:** Captures 1:N batch/lot, serial, and expiry details per `receipt_line` (supporting multiple lots or serial lists on a single line).

| Column | Type | Nullability / Default | Constraints & Notes |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `receipt_line_id` | `UUID` | `NOT NULL` | `REFERENCES receipt_lines(id) ON DELETE CASCADE` |
| `product_id` | `UUID` | `NOT NULL` | `REFERENCES products(id) ON DELETE RESTRICT` |
| `disposition` | `VARCHAR(16)` | `NOT NULL DEFAULT 'accepted'` | `CHECK (disposition IN ('accepted', 'damaged', 'rejected'))` |
| `batch_number` | `VARCHAR(100)` | `NULL` | |
| `serial_number` | `VARCHAR(128)` | `NULL` | `CHECK (serial_number IS NULL OR qty_base = 1)` |
| `expiry_date` | `DATE` | `NULL` | |
| `qty_base` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (qty_base > 0)` |
| `shelf_life_override_reason` | `TEXT` | `NULL` | Required if below `min_remaining_shelf_life_days` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

### 3.6 `receipt_discrepancies`
- **Purpose:** Tracks shortages, overages, damages, wrong/unexpected SKUs, and shelf-life overrides with approval resolution.

| Column | Type | Nullability / Default | Constraints & Notes |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `receipt_id` | `UUID` | `NOT NULL` | `REFERENCES receipts(id) ON DELETE CASCADE` |
| `receipt_line_id` | `UUID` | `NULL` | `REFERENCES receipt_lines(id) ON DELETE CASCADE` |
| `inbound_line_id` | `UUID` | `NULL` | `REFERENCES inbound_lines(id) ON DELETE SET NULL` |
| `discrepancy_type` | `VARCHAR(32)` | `NOT NULL` | `CHECK (discrepancy_type IN ('shortage', 'overage', 'damaged', 'wrong_product', 'unexpected_sku', 'shelf_life_override'))` |
| `expected_base_qty` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | |
| `actual_base_qty` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | |
| `variance_base_qty` | `NUMERIC(14, 4)` | `NOT NULL DEFAULT 0` | |
| `reason` | `TEXT` | `NOT NULL` | |
| `resolution_status` | `VARCHAR(24)` | `NOT NULL DEFAULT 'pending'` | `CHECK (resolution_status IN ('pending', 'approved', 'rejected'))` |
| `resolved_by` | `UUID` | `NULL` | `REFERENCES users(id) ON DELETE RESTRICT` |
| `resolved_at` | `TIMESTAMPTZ` | `NULL` | |
| `resolution_notes` | `TEXT` | `NULL` | |
| `created_by` | `UUID` | `NOT NULL` | `REFERENCES users(id) ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

---

## 4. Index Strategy & Partial Unique Indexes

- `idx_inbound_orders_wh_status`: `ON inbound_orders(warehouse_id, status, created_at DESC)` — Inbound list workspace.
- `idx_inbound_orders_client`: `ON inbound_orders(client_id, warehouse_id)` — Client-filtered queries.
- `idx_inbound_lines_order`: `ON inbound_lines(inbound_order_id)` — Detail view & receiving comparison.
- `idx_receipts_wh_status`: `ON receipts(warehouse_id, status, created_at DESC)` — Active dock sessions & approvals.
- `idx_receipts_inbound`: `ON receipts(inbound_order_id)` — Receipts per inbound order.
- `uq_receipts_completion_idempotency`: `CREATE UNIQUE INDEX uq_receipts_completion_idempotency ON receipts(warehouse_id, completion_idempotency_key) WHERE completion_idempotency_key IS NOT NULL;`
- `idx_receipt_lines_receipt`: `ON receipt_lines(receipt_id)` — Session lines.
- `idx_receipt_lines_putaway`: `ON receipt_lines(putaway_handoff_status) WHERE putaway_handoff_status = 'awaiting_putaway'` — Future `WH-05` Putaway work queue.
- `uq_receipt_lines_idempotency`: `CREATE UNIQUE INDEX uq_receipt_lines_idempotency ON receipt_lines(receipt_id, idempotency_key) WHERE idempotency_key IS NOT NULL;`
- `uq_receipt_line_serial`: `CREATE UNIQUE INDEX uq_receipt_line_serial ON receipt_line_tracking(receipt_line_id, serial_number) WHERE serial_number IS NOT NULL;`
- `idx_receipt_discrepancies_receipt`: `ON receipt_discrepancies(receipt_id, resolution_status)` — Discrepancy review.

---

## 5. Integrity & Enforcement Matrix (DB vs. Transactional Service vs. RBAC)

| Rule | Enforcement Mechanism |
|---|---|
| Client/warehouse allocation & ownership consistency | **DB Composite FKs** (`(client_id, warehouse_id)`, `(id, client_id)` on `products`/`inbound_orders`, `(id, warehouse_id)` on `locations`) + **Service** active check (`is_active = true`, warehouse `status = 'active'`) |
| Valid UOM & base quantity precision | **DB FK** to `product_uoms(product_id, uom_code)` + **Zod/Service** (`unit` integer scale=0, `kg`/`litre` scale<=4) |
| Expected vs. counted vs. accepted/damaged/rejected | **DB `CHECK`** (`counted_qty = accepted_qty + damaged_qty + rejected_qty`) |
| Required batch/serial/expiry & shelf-life | **Transactional Service** inspecting `products.track_batch`, `track_serial`, `track_expiry`, `min_remaining_shelf_life_days` (requires cross-table lookup) |
| Unique serials on receipt line | **DB Partial Unique Index** `uq_receipt_line_serial` + `CHECK (serial_number IS NULL OR qty_base = 1)` |
| Non-self-approval & discrepancy approval before completion | **DB `CHECK`s** (`approved_by <> received_by`, `NOT has_discrepancies OR approved_by IS NOT NULL`) + **RBAC** (`WH04_APPROVE_ROLES`) |
| Immutable completed GRNs | **PostgreSQL Trigger** (`BEFORE UPDATE OR DELETE ON receipts` when `OLD.status = 'completed'`, allowing only future `WH-05` `putaway_handoff_status` updates on `receipt_lines`) + **Service** guards |
| Concurrent receiving & atomic GRN completion | **Transactional Service** (`withTransaction` + `SELECT ... FOR UPDATE` on `receipts` and `inbound_lines` + optimistic `version` check) |
| Idempotent line submit & completion | **DB Partial Unique Indexes** (`uq_receipt_lines_idempotency`, `uq_receipts_completion_idempotency`) + **Service** replay return |
| Warehouse scope & blind receiving | **RBAC & Scope Middleware/Service** (`assertWarehouseScope`, `WH04_BLIND_ROLES`, `WH04_APPROVE_ROLES`) |
| Audit attribution (15 events) | **Transactional Service** inserting into existing `audit_logs` (`entity_type IN ('inbound_order', 'receipt')`, `warehouse_id NOT NULL`) |

---

## 6. Inventory Handoff Definition (`WH-04` → `WH-05` / `WH-06`)

- **Produced Records on GRN Completion (`receipts.status = 'completed'`):**
  - `receipts` row (immutable GRN header: `grn_number`, `warehouse_id`, `client_id`, `receiving_location_id`, `quarantine_location_id`, `completed_at`, `received_by`, `approved_by`).
  - `receipt_lines` rows with `accepted_base_qty > 0` transition `putaway_handoff_status` from `'none'` → `'awaiting_putaway'`.
  - `receipt_line_tracking` rows provide exact `(batch_number, serial_number, expiry_date, qty_base)` breakdown per disposition (`accepted` vs. `damaged` vs. `rejected`).
- **Eligibility & Isolation:**
  - Only `accepted_base_qty` with `putaway_handoff_status = 'awaiting_putaway'` is eligible for `WH-05` Putaway tasks.
  - `damaged_base_qty` is isolated to `quarantine_location_id` (`is_picking_eligible = false`); `rejected_base_qty` is never added to putaway or available stock.
- **Duplicate-Posting Prevention for Future `WH-05`/`WH-06`:**
  - Future Putaway/Inventory will reference `receipt_lines.id` (e.g. `UNIQUE (receipt_line_id)` on ledger/putaway posting) and atomically transition `putaway_handoff_status = 'awaiting_putaway'` → `'putaway_completed'` inside the putaway/ledger transaction.

---

## 7. Migration Safety & Rollback Considerations

- **Dependencies:** `0007_wh04_inbound_receiving.sql` depends on `warehouses` & `locations` (`0001`), `client_warehouse_allocations` (`0003`), `users` (`0005`), and `products` & `product_uoms` (`0006`).
- **Audit Contract Update (Phase D):** Add `'inbound_order'` and `'receipt'` to `AuditEntityTypeSchema` in [audit.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh01/audit.contract.ts).
- **Rollback:** Transactional DDL in [migrator.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrator.ts) rolls back cleanly on migration error. Once production GRNs exist, forward-recovery migrations (`0008_*`) must be used instead of dropping tables.

---

## 8. Remaining Open Questions

- None blocking Phase D implementation. All `OQ-WH04-01`–`05` decisions are preserved without contradiction.
