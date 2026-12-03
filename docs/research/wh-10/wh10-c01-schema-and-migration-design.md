# WH-10 · `WH10-C01` — Schema & Migration Design

**Module:** `WH-10` — Packing & Cartonization  
**Phase / Task:** Phase C · `WH10-C01` (Schema & Migration Design)  
**Date:** 2026-11-27  
**Design Status:** **Prepared and Validated Against Repository — Ready for Review** *(not yet implemented; zero SQL files, code, contracts, RBAC, or UI modified)*  
**Predecessor:** `WH10-B02` (`OQ-WH10-01`–`12` explicitly **`APPROVED`** on `2026-11-27`)

---

## 1. Preflight Sources & Schema Verified

- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
- [wh10-b02-product-owner-decision-lock.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh10-b02-product-owner-decision-lock.md), [wh10-b01-workflows-and-business-rules.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh10-b01-workflows-and-business-rules.md), [wh-10-phase-a-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh-10-phase-a-domain-research-and-existing-state-audit.md)
- Migrations `0001`–`0013` verified in `backend/src/db/migrations/`:
  - `0001_wh01_warehouse_location_setup.sql`: `warehouses(id)`, `locations(id, warehouse_id)`
  - `0003_wh02_client_contract_setup.sql`: `clients(id)`, `client_warehouse_allocations(client_id, warehouse_id)`
  - `0005_auth_users_sessions.sql`: `users(id)`, `user_roles`, `user_warehouse_scopes`
  - `0006_wh03_product_master.sql`: `products(id, client_id)` (`base_uom`, `track_batch`, `track_serial`, `track_expiry`, nullable `weight_kg`/`length_cm`/`width_cm`/`height_cm`)
  - `0010_wh06_inventory_control.sql`: `inventory_balances`, `inventory_ledger_entries`, `audit_logs`
  - `0012_wh08_order_fulfillment.sql`: `outbound_orders(id, warehouse_id, client_id)`, `outbound_order_lines(id, warehouse_id, client_id)`, `order_allocations(id)`
  - `0013_wh09_picking_execution.sql`: `pick_tasks(id)`, `pick_task_lines(id)`, `pick_executions(id)`, `chk_inv_ledger_type` (`'pick_out'`)

---

## 2. Binding Product-Owner Decisions (`OQ-WH10-01`–`12`)

| OQ ID | Binding Phase 1 Constraint | Schema Impact |
|---|---|---|
| `OQ-WH10-01` | Mandatory packing for all picked orders | 1 `pack_task` required per eligible picked order before `WH-11` |
| `OQ-WH10-02` | Single-order packing only | `uq_pack_tasks_active_order` on `pack_tasks(order_id)` (`status <> 'cancelled'`) |
| `OQ-WH10-03` | Start after `WH-09` terminal; partial packages allowed | `pick_tasks.status IN ('completed', 'short_closed')` required; incremental `packed_base_qty` |
| `OQ-WH10-04` | `1:N` cartons + void/repack before dispatch | `pack_packages` (`open` → `sealed` \| `voided`); `pack_package_items.is_voided` |
| `OQ-WH10-05` | Manual carton creation (optional preset) | `carton_type_code VARCHAR(48) NULL` on `pack_packages`; no 3D cartonization engine |
| `OQ-WH10-06` | Weight & dimensions optional (`nullable`) | `weight_kg`, `length_cm`, `width_cm`, `height_cm` nullable with positive `CHECK` |
| `OQ-WH10-07` | No `pack_stations` table in Phase 1 | No `pack_stations` table or FK |
| `OQ-WH10-08` | SKU/barcode verification (scan or select; serial exact) | `product_id` & tracking snapshot validated in service; `serial_number` qty = 1 `CHECK` |
| `OQ-WH10-09` | Non-self exception + advisory `WH-06` reconciliation | `pack_exceptions` with `resolved_by <> reported_by`; zero `inventory_balances` mutation |
| `OQ-WH10-10` | Dispatch readiness: all `picked` packed & all cartons `sealed` | `pack_tasks.status = 'packed'` enforces `packed == picked` and 0 `open` cartons |
| `OQ-WH10-11` | Internal LPN/package number + summary only | `package_number` + `lpn_code` unique per warehouse; no ZPL/carrier tables |
| `OQ-WH10-12` | Reuse `picking_operator` in Phase 1 | Zero `0005` / `RoleSchema` changes; `WH10_*_ROLES` reuses `picking_operator` |

---

## 3. Entity & Relationship Model

| # | Table Name | Purpose | PK | Key FKs & Scope | Cardinality & Lifecycle |
|---|---|---|---|---|---|
| 1 | `pack_tasks` | Single-order packing work unit | `id UUID` | `outbound_orders(id, warehouse_id, client_id)`, `pick_tasks(id)`, `warehouses(id)`, optional `locations(id, warehouse_id)` | 1:1 active per `outbound_order`; `pending` → `assigned` → `in_progress` → `packed` \| `exception_hold` \| `cancelled` |
| 2 | `pack_task_lines` | Picked-item line to pack & verify | `id UUID` | `pack_tasks(id)`, `pick_task_lines(id)`, `order_allocations(id)`, `outbound_order_lines(id, warehouse_id, client_id)`, `products(id, client_id)` | 1:1 active per `pick_task_line`; `pending` → `in_progress` → `packed` \| `short_closed` \| `cancelled` |
| 3 | `pack_packages` | Physical carton/package & internal LPN | `id UUID` | `pack_tasks(id)`, `warehouses(id)`, `users(id)` | 1:N per `pack_task`; `open` → `sealed` → `voided` (or `open` → `voided`) |
| 4 | `pack_package_items` | Item-to-package assignment & idempotent confirmation | `id UUID` | `pack_packages(id)`, `pack_task_lines(id)`, `pack_tasks(id)`, `products(id, client_id)`, `warehouses(id)` | N:1 per `pack_package` & `pack_task_line`; immutable except `is_voided` on package void |
| 5 | `pack_exceptions` | Pack-bench exceptions & non-self resolution | `id UUID` | `pack_tasks(id)`, `pack_task_lines(id)`, `pack_packages(id)`, `warehouses(id)`, `users(id)` | N:1 per `pack_task`; `open` → `short_closed` \| `reopened` \| `cancelled` |

**No Duplication:** `WH-10` reuses `outbound_orders`, `order_allocations`, `pick_tasks`, `pick_task_lines`, `products`, `locations`, `users`, and `audit_logs`.

---

## 4. Field-Level Schema Specifications

### 4A. `pack_tasks`

| Field | Data Type | Nullable | Default | Constraints | Purpose |
|---|---|---|---|---|---|
| `id` | `UUID` | No | — | `PRIMARY KEY` | Task identifier |
| `task_number` | `VARCHAR(48)` | No | — | `uq_pack_tasks_wh_num (warehouse_id, task_number)` | Human-readable task code (`PAK-...`) |
| `warehouse_id` | `UUID` | No | — | `fk_pack_tasks_warehouse`, `fk_pack_tasks_order_tenant` | Warehouse isolation |
| `client_id` | `UUID` | No | — | `fk_pack_tasks_order_tenant` | Client/tenant isolation |
| `order_id` | `UUID` | No | — | `fk_pack_tasks_order_tenant`, `uq_pack_tasks_active_order` | Source `WH-08` order |
| `pick_task_id` | `UUID` | No | — | `REFERENCES pick_tasks(id) ON DELETE RESTRICT` | Source `WH-09` pick task |
| `status` | `VARCHAR(24)` | No | `'pending'` | `CHECK (status IN ('pending','assigned','in_progress','packed','exception_hold','cancelled'))` | Task lifecycle |
| `priority` | `VARCHAR(16)` | No | `'normal'` | `CHECK (priority IN ('normal','high','urgent'))` | Queue priority |
| `staging_location_id` | `UUID` | Yes | `NULL` | `fk_pack_tasks_staging_loc (staging_location_id, warehouse_id)` | Optional post-pack staging bay |
| `assigned_to` | `UUID` | Yes | `NULL` | `REFERENCES users(id) ON DELETE RESTRICT` | Assigned operator |
| `assigned_at` | `TIMESTAMPTZ` | Yes | `NULL` | `chk_pack_tasks_assigned` | Assignment timestamp |
| `started_at` | `TIMESTAMPTZ` | Yes | `NULL` | — | Packing start timestamp |
| `completed_at` | `TIMESTAMPTZ` | Yes | `NULL` | `chk_pack_tasks_completed` | `packed` completion timestamp |
| `cancelled_by` | `UUID` | Yes | `NULL` | `REFERENCES users(id) ON DELETE RESTRICT` | Cancelling supervisor |
| `cancelled_at` | `TIMESTAMPTZ` | Yes | `NULL` | `chk_pack_tasks_cancel` | Cancellation timestamp |
| `cancel_reason` | `TEXT` | Yes | `NULL` | `chk_pack_tasks_cancel` | Required cancel reason |
| `version` | `INTEGER` | No | `1` | — | Optimistic concurrency |
| `created_by` | `UUID` | No | — | `REFERENCES users(id) ON DELETE RESTRICT` | Creator |
| `created_at` | `TIMESTAMPTZ` | No | `CURRENT_TIMESTAMP` | — | Audit timestamp |
| `updated_at` | `TIMESTAMPTZ` | No | `CURRENT_TIMESTAMP` | — | Audit timestamp |

### 4B. `pack_task_lines`

| Field | Data Type | Nullable | Default | Constraints | Purpose |
|---|---|---|---|---|---|
| `id` | `UUID` | No | — | `PRIMARY KEY` | Line identifier |
| `task_id` | `UUID` | No | — | `REFERENCES pack_tasks(id) ON DELETE RESTRICT` | Parent pack task |
| `pick_task_line_id` | `UUID` | No | — | `REFERENCES pick_task_lines(id) ON DELETE RESTRICT`, `uq_pack_lines_active_pick_line` | Source `WH-09` pick line |
| `order_allocation_id` | `UUID` | No | — | `REFERENCES order_allocations(id) ON DELETE RESTRICT` | Source `WH-08` allocation |
| `order_line_id` | `UUID` | No | — | `fk_pack_lines_order_line_tenant (order_line_id, warehouse_id, client_id)` | Source order line |
| `warehouse_id` | `UUID` | No | — | `fk_pack_lines_order_line_tenant` | Warehouse scope |
| `client_id` | `UUID` | No | — | `fk_pack_lines_order_line_tenant`, `fk_pack_lines_product` | Client scope |
| `product_id` | `UUID` | No | — | `fk_pack_lines_product (product_id, client_id)` | SKU identity |
| `base_uom` | `VARCHAR(16)` | No | — | `CHECK (base_uom IN ('unit','kg','litre'))` | Base UOM |
| `picked_base_qty` | `NUMERIC(14,4)` | No | — | `CHECK (picked_base_qty > 0)` | Snapshot of `WH-09` picked qty |
| `packed_base_qty` | `NUMERIC(14,4)` | No | `0` | `CHECK (packed_base_qty >= 0 AND packed_base_qty <= picked_base_qty)` | Active packed qty (non-voided) |
| `status` | `VARCHAR(24)` | No | `'pending'` | `CHECK (status IN ('pending','in_progress','packed','short_closed','cancelled'))` | Line lifecycle |
| `batch_number` | `VARCHAR(100)` | Yes | `NULL` | — | Batch snapshot |
| `serial_number` | `VARCHAR(128)` | Yes | `NULL` | `CHECK (serial_number IS NULL OR picked_base_qty = 1)` | Serial snapshot |
| `expiry_date` | `DATE` | Yes | `NULL` | — | Expiry snapshot |
| `version` | `INTEGER` | No | `1` | — | Optimistic concurrency |
| `created_at` | `TIMESTAMPTZ` | No | `CURRENT_TIMESTAMP` | — | Audit timestamp |
| `updated_at` | `TIMESTAMPTZ` | No | `CURRENT_TIMESTAMP` | — | Audit timestamp |

### 4C. `pack_packages`

| Field | Data Type | Nullable | Default | Constraints | Purpose |
|---|---|---|---|---|---|
| `id` | `UUID` | No | — | `PRIMARY KEY` | Package/carton identifier |
| `package_number` | `VARCHAR(48)` | No | — | `uq_pack_pkg_wh_num (warehouse_id, package_number)` | Human-readable carton code (`PKG-...`) |
| `lpn_code` | `VARCHAR(64)` | No | — | `uq_pack_pkg_wh_lpn (warehouse_id, lpn_code)` | Internal LPN (`OQ-WH10-11`) |
| `task_id` | `UUID` | No | — | `REFERENCES pack_tasks(id) ON DELETE RESTRICT` | Parent pack task |
| `warehouse_id` | `UUID` | No | — | `REFERENCES warehouses(id) ON DELETE RESTRICT` | Warehouse scope |
| `client_id` | `UUID` | No | — | `fk_pack_pkg_allocation (client_id, warehouse_id)` | Client scope |
| `order_id` | `UUID` | No | — | `fk_pack_pkg_order_tenant (order_id, warehouse_id, client_id)` | Order reference for `WH-11` |
| `carton_type_code` | `VARCHAR(48)` | Yes | `NULL` | — | Optional carton preset (`OQ-WH10-05`) |
| `status` | `VARCHAR(24)` | No | `'open'` | `CHECK (status IN ('open','sealed','voided'))` | Carton lifecycle |
| `weight_kg` | `NUMERIC(12,4)` | Yes | `NULL` | `CHECK (weight_kg IS NULL OR weight_kg > 0)` | Optional weight (`OQ-WH10-06`) |
| `length_cm` | `NUMERIC(10,2)` | Yes | `NULL` | `CHECK (length_cm IS NULL OR length_cm > 0)` | Optional length |
| `width_cm` | `NUMERIC(10,2)` | Yes | `NULL` | `CHECK (width_cm IS NULL OR width_cm > 0)` | Optional width |
| `height_cm` | `NUMERIC(10,2)` | Yes | `NULL` | `CHECK (height_cm IS NULL OR height_cm > 0)` | Optional height |
| `sealed_by` | `UUID` | Yes | `NULL` | `REFERENCES users(id) ON DELETE RESTRICT` | Sealing operator |
| `sealed_at` | `TIMESTAMPTZ` | Yes | `NULL` | `chk_pack_pkg_sealed` | Seal timestamp |
| `voided_by` | `UUID` | Yes | `NULL` | `REFERENCES users(id) ON DELETE RESTRICT` | Voiding actor |
| `voided_at` | `TIMESTAMPTZ` | Yes | `NULL` | `chk_pack_pkg_voided` | Void timestamp |
| `void_reason` | `TEXT` | Yes | `NULL` | `chk_pack_pkg_voided` | Required void reason |
| `version` | `INTEGER` | No | `1` | — | Optimistic concurrency |
| `created_by` | `UUID` | No | — | `REFERENCES users(id) ON DELETE RESTRICT` | Creator |
| `created_at` | `TIMESTAMPTZ` | No | `CURRENT_TIMESTAMP` | — | Audit timestamp |
| `updated_at` | `TIMESTAMPTZ` | No | `CURRENT_TIMESTAMP` | — | Audit timestamp |

### 4D. `pack_package_items`

| Field | Data Type | Nullable | Default | Constraints | Purpose |
|---|---|---|---|---|---|
| `id` | `UUID` | No | — | `PRIMARY KEY` | Pack item confirmation ID |
| `package_id` | `UUID` | No | — | `REFERENCES pack_packages(id) ON DELETE RESTRICT` | Target carton |
| `task_id` | `UUID` | No | — | `REFERENCES pack_tasks(id) ON DELETE RESTRICT` | Parent task |
| `task_line_id` | `UUID` | No | — | `REFERENCES pack_task_lines(id) ON DELETE RESTRICT` | Source pack line |
| `warehouse_id` | `UUID` | No | — | `REFERENCES warehouses(id) ON DELETE RESTRICT` | Warehouse scope |
| `client_id` | `UUID` | No | — | `fk_pack_item_product (product_id, client_id)` | Client scope |
| `product_id` | `UUID` | No | — | `fk_pack_item_product` | Packed SKU |
| `base_uom` | `VARCHAR(16)` | No | — | `CHECK (base_uom IN ('unit','kg','litre'))` | Base UOM |
| `packed_qty_base` | `NUMERIC(14,4)` | No | — | `CHECK (packed_qty_base > 0)` | Quantity packed into carton |
| `batch_number` | `VARCHAR(100)` | Yes | `NULL` | — | Batch packed |
| `serial_number` | `VARCHAR(128)` | Yes | `NULL` | `CHECK (serial_number IS NULL OR packed_qty_base = 1)` | Serial packed |
| `expiry_date` | `DATE` | Yes | `NULL` | — | Expiry packed |
| `is_voided` | `BOOLEAN` | No | `false` | — | Set `true` only when parent package is voided |
| `idempotency_key` | `VARCHAR(128)` | No | — | `uq_pack_items_idempotency (warehouse_id, idempotency_key)` | Duplicate prevention |
| `request_fingerprint` | `VARCHAR(64)` | No | — | `CHECK (LENGTH(request_fingerprint) > 0)` | Payload conflict check |
| `packed_by` | `UUID` | No | — | `REFERENCES users(id) ON DELETE RESTRICT` | Operator |
| `packed_at` | `TIMESTAMPTZ` | No | `CURRENT_TIMESTAMP` | — | Confirmation timestamp |

### 4E. `pack_exceptions`

| Field | Data Type | Nullable | Default | Constraints | Purpose |
|---|---|---|---|---|---|
| `id` | `UUID` | No | — | `PRIMARY KEY` | Exception ID |
| `task_id` | `UUID` | No | — | `REFERENCES pack_tasks(id) ON DELETE RESTRICT` | Parent pack task |
| `task_line_id` | `UUID` | Yes | `NULL` | `REFERENCES pack_task_lines(id) ON DELETE RESTRICT` | Affected line |
| `package_id` | `UUID` | Yes | `NULL` | `REFERENCES pack_packages(id) ON DELETE RESTRICT` | Affected carton |
| `warehouse_id` | `UUID` | No | — | `REFERENCES warehouses(id) ON DELETE RESTRICT` | Warehouse scope |
| `exception_type` | `VARCHAR(32)` | No | — | `CHECK (exception_type IN ('damaged_at_pack','missing_from_tote','excess_item','sku_mismatch','other'))` | Classification |
| `affected_qty_base` | `NUMERIC(14,4)` | No | — | `CHECK (affected_qty_base > 0)` | Discrepant qty |
| `reason` | `TEXT` | No | — | — | Operator notes |
| `resolution_status` | `VARCHAR(32)` | No | `'open'` | `CHECK (resolution_status IN ('open','short_closed','reopened','cancelled'))` | Resolution state |
| `resolution_action` | `VARCHAR(32)` | Yes | `NULL` | `CHECK (resolution_action IS NULL OR resolution_action IN ('short_close','reopen','cancel'))` | Supervisor action |
| `reported_by` | `UUID` | No | — | `REFERENCES users(id) ON DELETE RESTRICT` | Reporter |
| `reported_at` | `TIMESTAMPTZ` | No | `CURRENT_TIMESTAMP` | — | Report timestamp |
| `resolved_by` | `UUID` | Yes | `NULL` | `chk_pack_exc_non_self (resolved_by IS NULL OR resolved_by <> reported_by)` | Non-self resolver |
| `resolved_at` | `TIMESTAMPTZ` | Yes | `NULL` | `chk_pack_exc_resolved` | Resolution timestamp |
| `resolution_notes` | `TEXT` | Yes | `NULL` | `chk_pack_exc_resolved` | Required resolution notes |
| `created_at` | `TIMESTAMPTZ` | No | `CURRENT_TIMESTAMP` | — | Audit timestamp |

---

## 5. Lifecycle, Quantity Integrity & Audit Safeguards

1. **DB-Enforced vs. Service-Enforced Rules:**
   - *DB-Enforced:* `0 <= packed_base_qty <= picked_base_qty`, `uq_pack_tasks_active_order`, `uq_pack_lines_active_pick_line`, `uq_pack_items_idempotency`, non-self `resolved_by <> reported_by`, serial qty = 1, and immutability triggers (`trg_pack_tasks_terminal_immutable` on `packed`/`cancelled`; `trg_pack_packages_voided_immutable` blocking mutation after `voided`; `trg_pack_package_items_immutable` allowing only `is_voided: false → true`).
   - *Service-Enforced (`withTransaction` + `FOR UPDATE`):* Locking `pack_tasks`, `pack_packages`, and `pack_task_lines` in deterministic ID order; verifying `pick_tasks.status IN ('completed', 'short_closed')` at materialization; verifying `0` `open` packages and `SUM(packed) == SUM(picked)` (for non-short-closed lines) before `pack_tasks.status = 'packed'`; and checking `request_fingerprint` on `idempotency_key` replay (`409 CONFLICT` on mismatch).
2. **Void & Repack Recovery:** Voiding a package locks `pack_packages` and its `pack_task_lines` `FOR UPDATE`, marks `pack_packages.status = 'voided'` and `pack_package_items.is_voided = true`, decrements `pack_task_lines.packed_base_qty` by the voided items' quantities, reverts line `status` from `'packed'` to `'in_progress'`/`'pending'`, and writes `audit_logs`. Zero `inventory_balances` or `inventory_ledger_entries` writes occur.
3. **Audit Framework:** Reuses `Wh06Repository.insertAuditLog` (`audit_logs`) for all task, package, item, void, and exception events.
4. **`WH-11` Dispatch Readiness:** Unambiguously evaluated by `pack_tasks.status = 'packed'` and `pack_packages.status = 'sealed'` (excluding `voided`).

---

## 6. Index Register (11 Indexes)

1. `uq_pack_tasks_active_order` (`pack_tasks(order_id) WHERE status NOT IN ('cancelled')`) — 1:1 active task per order
2. `idx_pack_tasks_wh_queue` (`pack_tasks(warehouse_id, status, priority, created_at)`) — warehouse queue
3. `idx_pack_tasks_assignee` (`pack_tasks(assigned_to, status) WHERE assigned_to IS NOT NULL`) — operator "my tasks"
4. `idx_pack_lines_task` (`pack_task_lines(task_id, status)`) — detail lines lookup
5. `uq_pack_lines_active_pick_line` (`pack_task_lines(pick_task_line_id) WHERE status NOT IN ('cancelled')`) — 1:1 active line per pick line
6. `idx_pack_pkg_task` (`pack_packages(task_id, status)`) — cartons by task & seal check
7. `idx_pack_pkg_wh_dispatch` (`pack_packages(warehouse_id, status, order_id) WHERE status = 'sealed'`) — `WH-11` dispatch readiness query
8. `uq_pack_items_idempotency` (`pack_package_items(warehouse_id, idempotency_key)`) — idempotent pack confirmation
9. `idx_pack_items_pkg` (`pack_package_items(package_id) WHERE is_voided = false`) — active carton contents
10. `idx_pack_exc_wh_status` (`pack_exceptions(warehouse_id, resolution_status, created_at)`) — exception queue
11. `idx_pack_exc_task` (`pack_exceptions(task_id, created_at)`) — task exceptions

---

## 7. Migration Strategy (`0014_wh10_packing_execution.sql` Target)

- **Proposed Filename:** `0014_wh10_packing_execution.sql` (sequential after `0013_wh09_picking_execution.sql`).
- **Creation Order:** (1) `pack_tasks` + indexes → (2) `pack_task_lines` + indexes → (3) `pack_packages` + indexes → (4) `pack_package_items` + indexes → (5) `pack_exceptions` + indexes → (6) trigger functions + triggers (`trg_pack_tasks_terminal_immutable`, `trg_pack_packages_voided_immutable`, `trg_pack_package_items_immutable`).
- **Compatibility & Backfill:** Strictly additive; zero alterations to `0001`–`0013` tables, zero seed changes, zero backfill required.
- **Rollback:** Pre-execution rollback drops triggers/functions and tables in reverse dependency order (`pack_exceptions`, `pack_package_items`, `pack_packages`, `pack_task_lines`, `pack_tasks`).

---

## 8. Shared Contracts & Future Implementation Boundaries *(Impact Analysis Only)*

- **Contracts (`@ops/contracts`):** New `packages/contracts/src/wh10/packing.contract.ts`; `roles.ts` adds `WH10_READ_ROLES`, `WH10_MANAGE_ROLES`, `WH10_EXECUTE_ROLES`, `WH10_NAV_ROLES` (reusing `picking_operator` per `OQ-WH10-12` Option A).
- **Backend (`@ops/api`):** `backend/src/modules/wh10/{wh10.repository.ts, wh10.service.ts, wh10.routes.ts}` registered in `app.ts` under `/api/v1/packing/*`.
- **Frontend (`@ops/web`):** `wh10Client.ts`, `PackingWorkspacePage.tsx` (`/packing`), `PackTaskDetailPage.tsx` (`/packing/tasks/:taskId`).

---

## 9. Design Validation Summary

All 10 validation checks passed against the repository:
1. All FKs traced to exact verified columns/constraints in `0001`, `0003`, `0005`, `0006`, `0012`, `0013`.
2. Zero duplicate inventory balances or `pick_out` mutations.
3. `outbound_orders` immutability (`0012`) preserved.
4. Package voiding/repacking preserves full audit history (`is_voided` + `audit_logs`).
5. `WH-11` dispatch readiness unambiguously derived from `pack_tasks.status = 'packed'` and `pack_packages.status = 'sealed'`.
6. All 12 PO-approved decisions (`OQ-WH10-01`–`12`) reflected without expansion.

**Design Readiness Status:** **Prepared and Validated — Ready for Review** (awaiting explicit authorization before `WH10-D01` migration/implementation).
