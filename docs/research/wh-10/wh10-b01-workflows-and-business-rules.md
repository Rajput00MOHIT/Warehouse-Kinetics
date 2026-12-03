# WH-10 · Packing & Cartonization — Phase B: Workflows & Business Rules (`WH10-B01`)

**Task Identity:** `WH-10` — Packing & Cartonization · Phase B (`WH10-B01`)  
**Date:** 2026-11-26  
**Execution Mode:** READ-ONLY specification and research (zero code, SQL migration, contract, route, permission, or UI changes)  
**Predecessor:** `WH-10` Phase A (`WH10-A01`) complete ([wh-10-phase-a-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh-10-phase-a-domain-research-and-existing-state-audit.md))  
**Canonical Identifier Note:** Preserves canonical `WH-10` (`WH10-B01`) from [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md); [warehouse-operations-deep-dive-workbook.md:120](file:///Users/webkorps/Desktop/new%20product/docs/research/warehouse-operations-deep-dive-workbook.md#L120) listed Packing as `WH-16` (early discovery numbering discrepancy preserved without renaming).

---

## 1. Sources Inspected
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
- [wh-10-phase-a-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh-10-phase-a-domain-research-and-existing-state-audit.md) (`OQ-WH10-01`–`12`)
- [0012_wh08_order_fulfillment.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0012_wh08_order_fulfillment.sql), [0013_wh09_picking_execution.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0013_wh09_picking_execution.sql), [0010_wh06_inventory_control.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0010_wh06_inventory_control.sql), [0006_wh03_product_master.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0006_wh03_product_master.sql), [0001_wh01_warehouse_location_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0001_wh01_warehouse_location_setup.sql)
- [wh09.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh09/wh09.service.ts), [wh06.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh06/wh06.repository.ts)
- [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md), [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts)

---

## 2. Operational Boundary & Stage Distinction

| Stage | Owning Module | Entry Trigger | Authoritative State | Inventory Effect |
|---|---|---|---|---|
| **Picking Completion** | `WH-09` *(Approved/Closed)* | `WH-08` `released_to_picking` | `pick_tasks.status IN ('completed', 'short_closed')`; `order_allocations.picked_base_qty > 0` | `pick_out` already deducted `on_hand_qty_base` & `reserved_qty_base` |
| **Packing Completion** | `WH-10` *(Proposed)* | `WH-09` pick task terminal with `SUM(picked_base_qty) > 0` | `pack_tasks.status = 'packed'`; all non-voided `pack_packages` `sealed`; `SUM(packed) == SUM(picked)` | **Zero** `inventory_balances` or `pick_out` mutation |
| **Dispatch Completion** | `WH-11` *(Future)* | `WH-10` `pack_tasks.status = 'packed'` (and `sealed` packages) | Future `WH-11` shipment/manifest/handover state | Out of scope for `WH-10` |

---

## 3. Proposed Workflows (`Proposed` / `Alternative` / `Unresolved`)

### Workflow A — Packing Eligibility & Task Materialization (`Proposed`)
- **Trigger:** Supervisor (`WH10_MANAGE_ROLES`) materializes a pack task for an `outbound_order` (idempotent on `order_id` for non-cancelled tasks).
- **Permitted Conditions (`Proposed`):** `outbound_orders.status = 'released_to_picking'`; `pick_tasks.status IN ('completed', 'short_closed')` (`OQ-WH10-03` Option A); `SUM(pick_task_lines.picked_base_qty) > 0`.
  - *Alternative (`OQ-WH10-03` Option B):* Allow packing while `pick_tasks.status = 'in_progress'` as lines are picked.
- **Exit / Audit:** Creates `pack_tasks` (`pending`, `1:1` with `order_id` under `OQ-WH10-02` Option A) + `pack_task_lines` (snapshotting `picked_base_qty`, `order_allocation_id`, tracking) + `audit_logs`.

### Workflow B — Pack Task Lifecycle & State Transitions (`Proposed`)

| Transition | Trigger & Actor | Preconditions | Exit / Side Effects & Audit |
|---|---|---|---|
| `→ pending` | Materialize (`WH10_MANAGE_ROLES`) | Pick task `completed`/`short_closed`, `picked > 0`, no active pack task | Create `pack_task` + lines; `audit_logs` |
| `pending → assigned` | Assign (`WH10_MANAGE_ROLES`) or Self-Claim (`WH10_EXECUTE_ROLES`) | `status = 'pending'`, `version` matches, active user in `warehouse_id` | Set `assigned_to`, `assigned_at`, `version + 1`; `audit_logs` |
| `assigned → in_progress` | Start (`WH10_EXECUTE_ROLES`) | `assigned_to === actorId` (or manager override), `version` matches | Set `started_at`, `version + 1`; `audit_logs` |
| `in_progress → packed` | Complete/Seal (`WH10_EXECUTE_ROLES`) | `SUM(packed) == SUM(picked)` across all lines; ≥ 1 `sealed` package; 0 `open` packages (`OQ-WH10-10`) | Set `completed_at`, `status = 'packed'` (terminal); `audit_logs` |
| `in_progress → exception_hold` | Report Exception (`WH10_EXECUTE_ROLES`) | Open `pack_exception` logged (`affected_qty > 0`) | Hold task; block `packed` completion until resolved |
| `exception_hold → in_progress \| packed \| cancelled` | Non-Self Resolve (`WH10_MANAGE_ROLES`) | `resolved_by <> reported_by`; notes required | Update exception + task status; `audit_logs` |
| `pending / assigned → cancelled` | Cancel (`WH10_MANAGE_ROLES`) | `0` non-voided packed items (`SUM(packed) === 0`); reason required | Set `status = 'cancelled'` (terminal); `audit_logs` |

### Workflow C — Picked-Item Verification (`Proposed`)
- **Trigger:** Operator scans/selects SKU or `WH-03` barcode and enters quantity to pack into an `open` package (`OQ-WH10-08`).
- **Validation (`Proposed`):** `product_id` matches line; `batch_number` / `serial_number` exact match if tracked; `0 < qty <= (line.picked_base_qty - line.packed_base_qty)`; serial items require `qty === 1`.

### Workflow D — Package / Carton Creation & Multi-Carton Handling (`Proposed`)
- **Trigger:** Operator creates a package (`pack_packages`) under an `in_progress` `pack_task` (`OQ-WH10-04` Option A: `1:N` cartons per order).
- **Lifecycle:** `open` (accepts `pack_package_items`) → `sealed` (terminal for dispatch, captures optional `weight_kg`, `length_cm`, `width_cm`, `height_cm` per `OQ-WH10-06`) or `voided` (terminal, items released back to `remaining_to_pack`).
- **Carton Selection (`OQ-WH10-05`):** Manual carton creation (with optional carton-type preset); automated 3D cartonization deferred.

### Workflow E — Partial Packing & Completion (`Proposed`)
- Operators may pack items incrementally across multiple `open` packages (`0 < packed < picked`).
- Task transitions to `packed` (terminal/immutable) only when **all** `picked_base_qty` is assigned to `sealed` packages (`remaining_to_pack === 0`) and zero `open` packages or `open` exceptions remain (`OQ-WH10-10`).

### Workflow F — Package Voiding & Repacking (`Proposed`)
- Before `WH-11` dispatch, an `open` or `sealed` package on an `in_progress` (non-`packed`) task may be `voided` with a reason (`WH10_EXECUTE_ROLES` / `WH10_MANAGE_ROLES`), decrementing `pack_task_lines.packed_base_qty` so items can be repacked into a new package. Voided packages remain immutable in history (`audit_logs`).

### Workflow G — Packing Exceptions & Recovery (`Proposed`)
- **Trigger:** Operator discovers `damaged_at_pack`, `missing_from_tote`, `excess_item`, or `sku_mismatch` (`WH10_EXECUTE_ROLES`).
- **Resolution (`WH10_MANAGE_ROLES`, non-self `resolved_by <> reported_by`):**
  - `reopen` / `repack`: resume packing after physical correction.
  - `short_pack_close` (if `OQ-WH10-09` allows closing short of `picked_base_qty`) or `cancel_pack_task`.
  - **Advisory `WH-06` Reconciliation:** Never mutates `inventory_balances` silently; displays advisory notice to initiate `WH-06` adjustment or blind cycle count (`OQ-WH10-09` Option A).

---

## 4. Inventory & Physical-State Safeguards (`Proposed`)

1. **No Double Deduction:** `WH-10` never calls `pick_out` or decrements `inventory_balances.on_hand_qty_base` / `reserved_qty_base`.
2. **Picked-Quantity Ceiling:** `0 < SUM(non_voided packed_base_qty) <= order_allocations.picked_base_qty` enforced in PostgreSQL `withTransaction` + `FOR UPDATE` on `pack_task_lines` / `pack_packages`.
3. **`WH-08` Immutability Preserved:** `outbound_orders` is never updated by `WH-10`.
4. **Idempotency:** Pack item confirmations use `idempotency_key` + `request_fingerprint` (`409 CONFLICT` on mismatch).

---

## 5. RBAC Responsibilities (`Unresolved` — `OQ-WH10-12`)

- **Option A (Zero `0005`/Auth Schema Change):** Reuse `picking_operator` in `WH10_READ_ROLES`, `WH10_EXECUTE_ROLES`, `WH10_NAV_ROLES`; `WH10_MANAGE_ROLES` = `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`; exclude `receiving_operator` and `finance_manager`.
- **Option B (New 10th Role):** Add `packing_operator` to `RoleSchema` and `0005` `chk_user_roles_valid`.

---

## 6. Downstream Handoff Requirements (`WH-10 → WH-11`)

`WH-11` Dispatch consumes: `pack_tasks` (`status = 'packed'`, `order_id`, `warehouse_id`, `client_id`), `pack_packages` (`status = 'sealed'`, `package_number`/LPN, optional `weight_kg` & dimensions, optional `staging_location_id`), and `pack_package_items` (SKU/qty/batch/serial manifest).

---

## 7. Product-Owner Decision Packet (`OQ-WH10-01` to `OQ-WH10-12`)

All 12 decisions are **`UNRESOLVED — AWAITING PO APPROVAL`** and **block Phase C schema design**.

| ID | Decision Question | Options | Operational & Technical Consequences | Trade-offs & Dependencies | Recommendation | Blocks Phase C? | Status |
|---|---|---|---|---|---|---|---|
| **`OQ-WH10-01`** | Is packing mandatory for every picked order? | (A) Mandatory for all `WH-09` picked orders; (B) Optional/bypassable | (A) Uniform `WH-10→WH-11` gate; (B) requires bypass flag for full-pallet B2B | Feeds `OQ-WH10-10` & `WH-11` entry | **Option A** (Phase 1 uniformity) | **Yes** | `UNRESOLVED` |
| **`OQ-WH10-02`** | Single-order vs. multi-order consolidated packing? | (A) Single-order (`1 pack_task : 1 order`); (B) Multi-order | (A) Mirrors `OQ-WH09-01`; (B) complicates `WH-11` split shipments | Depends on `OQ-WH09-01` | **Option A** | **Yes** | `UNRESOLVED` |
| **`OQ-WH10-03`** | When does packing start & are partial packages allowed? | (A) Start after `WH-09` `completed`/`short_closed`, partial cartons allowed; (B) Start during `WH-09` `in_progress` | (A) Clean `WH-09→WH-10` handoff, zero pick/pack race | Clean boundary with `WH-09` | **Option A** | **Yes** | `UNRESOLVED` |
| **`OQ-WH10-04`** | Multi-carton (`1:N`) and package void/repack allowed? | (A) `1:N` cartons + `void` before dispatch; (B) `1:1` only | Essential for multi-box orders and mis-pack correction | Core `pack_packages` model | **Option A** | **Yes** | `UNRESOLVED` |
| **`OQ-WH10-05`** | Cartonization approach in Phase 1? | (A) Manual carton creation (optional preset catalog); (B) Automated 3D cartonization | `products` dims nullable (`0006`); (B) requires mandatory cubing data | Depends on `WH-03` master data | **Option A** | **Yes** | `UNRESOLVED` |
| **`OQ-WH10-06`** | Are package weight & dimensions mandatory? | (A) Optional (`nullable`) in Phase 1; (B) Mandatory before `seal` | (A) Operates without scale/dimensioner hardware | Feeds `OQ-WH10-05` & `WH-11` | **Option A** | **Yes** | `UNRESOLVED` |
| **`OQ-WH10-07`** | Are packing stations (`pack_stations`) required in Phase 1? | (A) No (optional metadata); (B) Required station table | (A) Avoids station setup overhead & `WH-01` coupling | Independent | **Option A** | **Yes** | `UNRESOLVED` |
| **`OQ-WH10-08`** | Is barcode scan verification mandatory at pack bench? | (A) SKU/barcode verification required (supports scan or select); (B) Scanner-only input | (A) Supports hardware scanners + desktop QA fallback | Uses `WH-03` `product_barcodes` | **Option A** | **Yes** | `UNRESOLVED` |
| **`OQ-WH10-09`** | Pack-bench exception handling post-`pick_out`? | (A) Non-self exception + advisory `WH-06` reconciliation; (B) Auto-adjust `WH-06` | (A) Preserves `WH-06` ledger authority (`OQ-WH09-04` pattern) | Preserves `WH-06` & `WH-09` | **Option A** | **Yes** | `UNRESOLVED` |
| **`OQ-WH10-10`** | What defines a completed (`packed`) task? | (A) All `picked_base_qty` packed & all cartons `sealed`; (B) Allow short-pack close | (A) Guarantees packed == picked unless exception-resolved | Feeds `WH-11` Dispatch | **Option A** | **Yes** | `UNRESOLVED` |
| **`OQ-WH10-11`** | Package labels in Phase 1? | (A) Internal package/LPN number + printable summary; (B) ZPL/PDF thermal engine | Carrier labels belong in `WH-11`; (A) avoids printer driver scope | Defers carrier ZPL to `WH-11` | **Option A** | **Yes** | `UNRESOLVED` |
| **`OQ-WH10-12`** | Operator role for packing execution? | (A) Reuse `picking_operator` in `WH10_EXECUTE_ROLES`; (B) Add new `packing_operator` role | (A) Zero `0005` migration impact; (B) strict role separation | Impacts `roles.ts` & `0005` | **Option A** (or B if strict floor split desired) | **Yes** | `UNRESOLVED` |

---

## 8. Candidate Phase 1 Scope Recommendation *(Not a Scope Freeze)*

- **In Scope (Recommended Phase 1):** Single-order `pack_tasks` from `WH-09` picked orders, `1:N` `pack_packages` (`open`→`sealed`\|`voided`), SKU/barcode & tracking verification (`packed <= picked`), optional weight/dimensions, void & repack, non-self `pack_exceptions` with advisory `WH-06` reconciliation, and `packed` readiness for `WH-11`.
- **Deferred:** Automated 3D cartonization optimization, mandatory scale/dimensioner hardware, carrier rate-shopping, ZPL thermal carrier labels (`WH-11`), multi-order consolidation, and packaging billing (`WH-13`).

---

## 9. Phase C Readiness Assessment

**Verdict:** **Ready with Blocking Decisions**

Workflows A–G, inventory safeguards (`pick_out` preservation), RBAC options, and `WH-10 → WH-11` handoff boundaries are fully specified. **Exact Blockers:** Product-Owner approval of `OQ-WH10-01` through `OQ-WH10-12` (`WH10-B02` Decision Lock) is required before Phase C schema design (`WH10-C01`).
