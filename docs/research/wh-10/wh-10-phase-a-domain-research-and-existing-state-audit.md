# WH-10 · Packing & Cartonization — Phase A: Domain Research & Existing-State Audit (`WH10-A01`)

**Task Identity:** `WH-10` — Packing & Cartonization · Phase A (`WH10-A01`)  
**Audit Date:** 2026-11-26  
**Execution Mode:** READ-ONLY research and audit (zero code, SQL migration, contract, route, permission, or UI changes)  
**Predecessor:** `WH-09` — Picking & Wave Execution, formally accepted with documented limitation (`M09-F01` / `M09-G01`, `2026-11-26`)  
**Canonical Identifier Note:** [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md) defines `WH-10` as **Packing & Cartonization**. An earlier discovery workbook ([warehouse-operations-deep-dive-workbook.md:120](file:///Users/webkorps/Desktop/new%20product/docs/research/warehouse-operations-deep-dive-workbook.md#L120)) listed Packing as `WH-16`; this report preserves the canonical `WH-10` (`WH10-A01`) identifier.

---

## 1. Executive Summary

- **Verified from repository:** `WH-08` (Order & Fulfillment) and `WH-09` (Picking & Wave Execution) are implemented and verified through `M08-G01` and `M09-G01`. Outbound orders progress to `outbound_orders.status = 'released_to_picking'`, `order_allocations` transition through `released_to_picking` → `partially_picked` → `picked` | `short_closed`, and `pick_tasks` reach `completed` or `short_closed`.
- **Verified from repository:** Zero packing, cartonization, package/LPN, packing station, or shipment tables, backend modules, contracts, or UI workspaces exist in the repository (`backend/src/modules` ends at `wh09`; migrations end at `0013_wh09_picking_execution.sql`).
- **Verified from repository (Critical Inventory Seam):** Per PO-approved `OQ-WH09-05` and `M08-C03-R02`, `WH-09` executes `pick_out` on `inventory_ledger_entries` and decrements both `on_hand_qty_base` and `reserved_qty_base` at **pick confirmation**, leaving picked goods in a **logical `picked` state** tracked via `order_allocations.picked_base_qty` (and `pick_executions`). `WH-10` must **not** decrement `inventory_balances` or post `pick_out` again.
- **Inference or recommendation:** Phase 1 of `WH-10` should focus on **Core Operational Packing** (single-order pack tasks materialized from `WH-09` completed/short-closed picked orders, carton/package creation, item-to-package assignment & verification against `picked_base_qty`, manual carton selection with optional weight/dimension capture, and non-self packing exception handling), while deferring automated 3D cartonization optimization, carrier rate-shopping, and ZPL/carrier label printing to later phases or `WH-11` Dispatch.
- **Phase B Readiness:** **Ready with Blocking Decisions** — `OQ-WH10-01` through `OQ-WH10-10` require Product-Owner approval in Phase B before schema design (`Phase C`).

---

## 2. Exact Current Roadmap Checkpoint

- **Verified from repository ([phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md#L23-L30)):**
  - `WH-01`–`WH-04` implemented; `WH-05`, `WH-06`, `WH-07`, `WH-08` formally closed.
  - `WH-09` (`M09-A01`–`M09-G01`) **Accepted with Documented Limitation** (`2026-11-26`; Browser E2E unverified, cross-module `RBAC_MATRIX.md` ambiguities open, `Materialize Pick Task` uses raw `orderId` UUID).
  - Next canonical checkpoint: **`WH-10` — Packing & Cartonization (`Phase A — Domain Research & Existing-State Audit`)**.

---

## 3. Existing-State Audit

| Area | Capability | Classification | Evidence (`Verified from repository`) |
|---|---|---|---|
| **WH-08** | Order lifecycle (`draft`→`confirmed`→`allocated`\|`partially_allocated`\|`backordered`→`released_to_picking`\|`cancelled`) | **Implemented and verified** | [0012_wh08_order_fulfillment.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0012_wh08_order_fulfillment.sql), `wh08.service.ts` |
| **WH-08** | Allocation & reservation (`order_allocations`, `reservation_events`, `picked_base_qty`) | **Implemented and verified** | `0012:117-202`, `wh08.postgres.test.ts` (`6/6`) |
| **WH-08** | Order fulfillment / shipment / pack status on `outbound_orders` | **Missing** | `chk_outbound_orders_status` (`0012:31-33`) stops at `released_to_picking` |
| **WH-09** | Pick task lifecycle (`pending`→`assigned`→`in_progress`→`completed`\|`exception_hold`\|`short_closed`\|`cancelled`) | **Implemented and verified** | [0013_wh09_picking_execution.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0013_wh09_picking_execution.sql), `wh09.postgres.test.ts` (`3/3`) |
| **WH-09** | Immutable `pick_executions`, `picked_base_qty`, `pick_exceptions` & `short_closed` | **Implemented and verified** | `0013:136-243`, `wh09.service.postgres.test.ts` (`4/4`) |
| **WH-09** | Optional `staging_location_id` metadata on `pick_tasks` | **Implemented and verified** | `0013:34` (informational only; no balance transfer) |
| **WH-06** | Inventory ledger authority (`inventory_balances`, `inventory_ledger_entries`, `pick_out`) | **Implemented and verified** | `0010_wh06_inventory_control.sql`, `0013:5-25`, `wh06.repository.ts` |
| **WH-03** | Product master dimensions & weight (`weight_kg`, `length_cm`, `width_cm`, `height_cm`, `hazard_class`) | **Implemented and verified** | `0006_wh03_product_master.sql:22-25,36-38` (nullable fields) |
| **WH-01** | `locations` (`staging_bay`, `is_dispatch_eligible`, `location_code`, `barcode_value`) | **Implemented and verified** | `0001_wh01_warehouse_location_setup.sql:47-89` |
| **Platform** | Cookie + `x-csrf-token` auth, warehouse scope, 9 canonical roles, Zod contracts, `audit_logs` | **Implemented and verified** | `0005`, `roles.ts`, `app.ts`, `wh06.repository.ts:753` |
| **WH-10** | Packing tasks, cartons/packages, LPN/SSCC, packing stations, cartonization, labels | **Missing** | Zero tables, routes, contracts, or UI; `wms-rd-01` notes missing core capability |
| **QA** | Automated Browser E2E runner (Playwright/Cypress/`DevToolsActivePort`) | **Missing** | `DevToolsActivePort` absent; no E2E runner in `package.json` |

---

## 4. WH-08 / WH-09 / WH-06 / WH-03 / WH-01 Dependency Map

1. **`WH-08` (`outbound_orders`, `outbound_order_lines`, `order_allocations`):** Provides order identity (`order_id`, `warehouse_id`, `client_id`, `priority`), line items, and authoritative `picked_base_qty` + `status` (`picked` | `short_closed`) per allocation (`M08-C03-R02` Rule 5). Note: `trg_outbound_orders_terminal_immutable` (`0012:218-221`) blocks `UPDATE`/`DELETE` on `outbound_orders` once `status = 'released_to_picking'`, so `WH-10` must track packing status in its own tables (not mutate `outbound_orders.status`).
2. **`WH-09` (`pick_tasks`, `pick_task_lines`, `pick_executions`):** Provides completed/short-closed picking work (`pick_tasks.status IN ('completed', 'short_closed')`), picked quantities (`SUM(picked_base_qty)`), tracking snapshots (`batch_number`, `serial_number`, `expiry_date`), and optional `staging_location_id`.
3. **`WH-06` (`inventory_balances`, `inventory_ledger_entries`, `audit_logs`):** Sole inventory ledger authority. `WH-10` must **not** re-deduct `on_hand_qty_base` or `reserved_qty_base` for already-picked items, and should reuse `Wh06Repository.insertAuditLog` for packing audit trails.
4. **`WH-03` (`products`, `product_barcodes`, `product_uoms`):** Provides SKU barcodes for pack-station scan verification, `base_uom`, `track_batch`/`track_serial`/`track_expiry`, and optional `weight_kg` + `length_cm`/`width_cm`/`height_cm` for future cartonization.
5. **`WH-01` (`warehouses`, `locations`):** Provides warehouse scoping and `staging_bay` / `is_dispatch_eligible` locations for post-pack staging metadata (`WH-10` → `WH-11`).

---

## 5. Packing Domain Research (`External/domain research`)

| Concept | Operational Problem Solved | Essential for MVP? | Module | Existing System Support | Decision / Dependency |
|---|---|---|---|---|---|
| **Packing Station / Workstation** | Physical bench with scanner, scale, printer; routes work by station | Optional in Phase 1 | `WH-10` | Missing (`WH-01` has `locations`, no workstation entity) | `OQ-WH10-07` |
| **Pack Task / Packing Session** | Tracks work unit for verifying & packing a picked order | **Yes** | `WH-10` | Missing (follows `WH-05`/`WH-07`/`WH-09` task pattern) | `OQ-WH10-01`, `OQ-WH10-02` |
| **Order & Shipment Relationship** | Groups packed cartons for carrier dispatch | Order-level in Phase 1; Shipment in `WH-11` | `WH-10` / `WH-11` | `outbound_orders` (`WH-08`); no `shipments` table | `OQ-WH10-02` |
| **Package / Carton / LPN** | Physical container (`LPN`/carton ID) holding packed items | **Yes** | `WH-10` | Missing (no LPN/SSCC generator yet) | `OQ-WH10-04` |
| **Carton Type / Catalog** | Standard box/mailer sizes, tare weight, max weight/dims | Optional / Lightweight | `WH-10` | Missing | `OQ-WH10-05` |
| **Item-to-Package Assignment** | Maps exact SKU/qty/batch/serial into specific carton(s) | **Yes** | `WH-10` | Missing | `OQ-WH10-03`, `OQ-WH10-04` |
| **Item & Quantity Verification** | Prevents mis-packs by verifying SKU/barcode & qty `<= picked` | **Yes** | `WH-10` | `product_barcodes` (`WH-03`) exists | `OQ-WH10-08` |
| **Weight & Dimensions Capture** | Actual carton weight/dims for carrier billing & QA audit | Configurable | `WH-10` | `products` has nullable `weight_kg`, `L/W/H` (`0006`) | `OQ-WH10-06` |
| **Packing Completion & Readiness** | Signals order/cartons are sealed and ready for `WH-11` Dispatch | **Yes** | `WH-10` | Missing | `OQ-WH10-10` |
| **Labels & Shipment Handoff** | Carton/packing-slip/carrier labels | Basic carton ID in `WH-10`; Carrier labels in `WH-11` | `WH-10` / `WH-11` | Missing (no ZPL/PDF printer integration) | `OQ-WH10-11` |
| **Packing Exceptions & Repack** | Handles damaged/missing/extra items found at pack bench; void/repack carton | **Yes** | `WH-10` | Pattern in `WH-05`/`WH-07`/`WH-09` (`non-self` resolution) | `OQ-WH10-09` |

---

## 6. Packing vs. Cartonization Distinction

- **Packing (`WH-10 Core`):** The **operational execution** process of receiving picked goods at a pack area, verifying SKU/quantity/tracking against `WH-09` picked quantities, assigning items into one or more physical packages/cartons, recording package metadata (carton ID/LPN, optional weight/dimensions), and sealing packages as ready for `WH-11` Dispatch.
- **Cartonization (`WH-10 Decision/Optimization`):** The **planning/recommendation** process of selecting or suggesting optimal carton types/counts from item dimensions (`length_cm`, `width_cm`, `height_cm`), `weight_kg`, `hazard_class`, and client packing rules before or during packing.
- **Inference or recommendation:** Automated 3D bin-packing optimization is **not** required for `WH-10` Phase 1 because `products` dimension/weight columns (`0006:22-25`) are nullable and no carton catalog exists yet. Phase 1 should support manual carton creation/selection (with optional carton-type presets).

---

## 7. Proposed Operational Lifecycle Options (`Unresolved decision`)

```text
WH-08 Order (released_to_picking)
  └─► WH-09 Pick Task (completed | short_closed, SUM(picked_base_qty) > 0)
        └─► WH-10 Pack Task (pending → assigned → in_progress → packed | exception_hold | cancelled)
              ├── Create Package(s) / Carton(s) (open → sealed | voided)
              ├── Pack / Verify Items (qty <= picked_base_qty - already_packed)
              └── Ready for WH-11 Dispatch (hand off sealed packages + order/pack status)
```

- **Eligibility:** An order is eligible for packing when its `WH-09` `pick_task` reaches `completed` (or `short_closed` with `SUM(picked_base_qty) > 0`). Whether partial packing before picking finishes is allowed is an open decision (`OQ-WH10-03`).
- **Multiple Cartons:** Standard 3PL operations require 1 order → N cartons (e.g., multi-box orders) (`OQ-WH10-04`).
- **Immutability:** Once `outbound_orders.status = 'released_to_picking'`, `trg_outbound_orders_terminal_immutable` forbids updating `outbound_orders`. Therefore, `WH-10` readiness must live on `pack_tasks` / `pack_packages`, and `WH-11` Dispatch will query `pack_tasks.status = 'packed'` (or `pack_packages.status = 'sealed'`).

---

## 8. Data and Architecture Research (`Proposed candidates — no SQL in Phase A`)

| Candidate Entity | Operational Purpose | Related Existing Entity | Source of Truth | Warehouse Scope & Audit | Essential for MVP? |
|---|---|---|---|---|---|
| `pack_tasks` | 1:1 pack work unit per picked order | `outbound_orders`, `pick_tasks` | `WH-10` | `warehouse_id` + `client_id` composite FK; `version` OCC; `audit_logs` | **Yes** |
| `pack_packages` (cartons) | Physical carton/LPN (`open`→`sealed`\|`voided`), optional weight/dims | `pack_tasks`, optional `locations` (`staging_bay`) | `WH-10` | `warehouse_id`; immutable once `sealed`/`voided` | **Yes** |
| `pack_package_items` | Maps `pick_task_line` / `order_allocation` qty + tracking into a carton | `pack_packages`, `pick_task_lines`, `order_allocations` | `WH-10` | `warehouse_id`, `client_id`, `product_id`; `SUM(packed) <= picked` | **Yes** |
| `pack_exceptions` | Damaged/missing/extra items found at pack bench (`non-self` resolution) | `pack_tasks`, `pack_packages` | `WH-10` | `warehouse_id`; `resolved_by <> reported_by` | **Yes** |
| `pack_carton_types` | Standard box/mailer catalog (tare weight, inner dims, max weight) | `warehouses`, optional `clients` | `WH-10` | `warehouse_id` | Optional (`OQ-WH10-05`) |
| `pack_stations` | Physical pack bench metadata | `warehouses`, `locations` | `WH-10` | `warehouse_id` | Optional (`OQ-WH10-07`) |

---

## 9. Inventory and Physical-State Integrity Analysis

- **Verified from repository (`M08-C03-R02` & `0013`):** `WH-09` decrements `inventory_balances.on_hand_qty_base` and `reserved_qty_base` via `pick_out` at pick confirmation. Stock between picking and dispatch is **not** in `inventory_balances`; it is represented logically by `order_allocations.picked_base_qty`.
- **Critical `WH-10` Invariant:**
  1. `WH-10` must **never** post `pick_out`, decrement `on_hand_qty_base`, or release `reserved_qty_base` for normal packing.
  2. `SUM(pack_package_items.packed_base_qty)` across non-voided packages for an `order_allocation_id` must satisfy `0 < SUM(packed_base_qty) <= order_allocations.picked_base_qty`.
  3. **Exception / Damage at Pack Bench (`Unresolved decision` `OQ-WH10-09`):** Because `on_hand_qty_base` was already deducted at `WH-09` `pick_out`, if an item is discovered damaged or missing at the pack bench, `WH-10` cannot simply decrement `inventory_balances` again. Recovery options (supervisor exception closure + advisory `WH-06` adjustment/cycle-count or `WH-09` re-pick/short-close coordination) must be decided in Phase B.

---

## 10. RBAC and Security Considerations (`Unresolved decision`)

- **Verified from repository (`roles.ts`, `RBAC_MATRIX.md`):**
  - Existing 9 canonical roles: `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, `viewer`. There is **no** `packing_operator` canonical role yet (`wms-rd-01:47` noted `future packing_operator`).
- **Proposed `WH-10` Access Categories (`OQ-WH10-12`):**
  - **Read (`WH10_READ_ROLES`):** `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `picking_operator` *(or new `packing_operator` if PO adds a 10th role)*, `viewer` (excludes `receiving_operator`, `finance_manager`).
  - **Manage (`WH10_MANAGE_ROLES`):** `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller` (materialize/assign/cancel pack tasks, non-self exception resolution).
  - **Execute (`WH10_EXECUTE_ROLES`):** `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `picking_operator` *(or `packing_operator`)*.
- **Governance Rule:** Preserved `RBAC_MATRIX.md` cross-module ambiguities (`WH03/05/06/07_READ_ROLES`) remain untouched. Adding a new global role (`packing_operator`) requires explicit PO approval because it affects `RoleSchema` and `0005` `chk_user_roles_valid`.

---

## 11. Frontend and Operator UX Findings (`Verified from repository` + `Inference`)

- **Existing Pattern:** `WH-05`, `WH-07`, `WH-08`, and `WH-09` use `AppShell` + `@ops/ui` (`DataTable`, `Tabs`, `Drawer`, `FormField`, `Select`, `StatusBadge`, `Alert`, `Pagination`, `LoadingState`, `ErrorState`, `EmptyState`) with workspace + detail routes (`/picking`, `/picking/tasks/:taskId`).
- **Recommendation for `WH-10`:** Follow the established workspace + detail pattern (`/packing` and `/packing/tasks/:taskId` gated by `WH10_NAV_ROLES`), presenting:
  1. **Workspace (`/packing`):** Pack Tasks queue (warehouse/status/priority/my-tasks filters), Packages/Cartons view, Exceptions tab.
  2. **Pack Task Detail (`/packing/tasks/:taskId`):** Picked items summary (`target`, `picked`, `packed`, `remaining_to_pack`), Create/Seal/Void Carton drawers, Pack Item verification form (barcode/SKU + qty + batch/serial), Exception reporting & non-self resolution.

---

## 12. WH-10 Product & Operational Decision Register (`OQ-WH10-01` to `OQ-WH10-12`)

| ID | Question | Options | Trade-offs & Dependencies | Owner | Blocks Phase B? |
|---|---|---|---|---|---|
| **`OQ-WH10-01`** | Is packing mandatory for every picked order, or optional/configurable? | (A) Mandatory for all `WH-09` picked orders before `WH-11`; (B) Optional per order/client | (A) Uniform `WH-10 → WH-11` handoff; (B) Allows bypass for full-pallet B2B | PO | **Yes** |
| **`OQ-WH10-02`** | Single-order packing vs. multi-order consolidated packing? | (A) Single-order (`1 pack_task : 1 order`); (B) Multi-order consolidation | Matches `OQ-WH09-01` discrete picking; (B) adds complex split-shipment rules | PO | **Yes** |
| **`OQ-WH10-03`** | When does packing start, and are partial packages allowed? | (A) Start only after `WH-09` task is `completed`/`short_closed`, partial cartons allowed; (B) Start while `WH-09` is `in_progress` | (A) Clean `WH-09 → WH-10` boundary, avoids race with ongoing picks | PO | **Yes** |
| **`OQ-WH10-04`** | Can one order have multiple cartons (`1:N`), and can a carton be reopened/voided? | (A) `1:N` cartons, `open`→`sealed` or `voided` (repack before dispatch); (B) `1:1` only | Multi-carton is essential for real fulfillment | PO | **Yes** |
| **`OQ-WH10-05`** | Carton selection: manual free-form vs. carton-type catalog vs. automated cartonization? | (A) Manual carton creation (optional preset catalog); (B) Automated 3D cartonization | `products` dims are nullable (`0006`); (A) ships Phase 1 cleanly | PO | **Yes** |
| **`OQ-WH10-06`** | Are package weight & dimensions mandatory before sealing? | (A) Optional in Phase 1 (nullable `weight_kg`, `L/W/H`); (B) Mandatory | (A) Works without scale/dimensioner hardware | PO | **Yes** |
| **`OQ-WH10-07`** | Are packing stations (`pack_stations`) required in Phase 1? | (A) No (optional metadata); (B) Required station table & login | (A) Avoids extra setup dependency on `WH-01` | PO | **Yes** |
| **`OQ-WH10-08`** | Is barcode scan verification mandatory at pack bench? | (A) SKU/product verification required (barcode or SKU selection), serial exact match; (B) Strict scanner-only input | (A) Supports both scanner & desktop fallback | PO | **Yes** |
| **`OQ-WH10-09`** | How are packing exceptions handled given `WH-09` `pick_out` already ran? | (A) Non-self exception (`damaged`/`short`/`mismatch`) + advisory `WH-06` reconciliation; (B) Auto-adjust `WH-06` | Preserves `WH-06` authority and `OQ-WH09-04` pattern | PO | **Yes** |
| **`OQ-WH10-10`** | What defines a completed packing task for `WH-11` Dispatch? | (A) All `picked_base_qty` packed (`remaining = 0`) + all cartons `sealed` (`status = 'packed'`); (B) Allow short-pack close | Defines `WH-10 → WH-11` handoff contract | PO | **Yes** |
| **`OQ-WH10-11`** | Labels & printing in Phase 1: internal package LPN/number only vs. ZPL/PDF label generation? | (A) Internal package/LPN number + printable summary; (B) ZPL/PDF thermal label engine | Carrier labels belong in `WH-11` Dispatch | PO | **Yes** |
| **`OQ-WH10-12`** | RBAC: reuse `picking_operator` for packing execution, or add a new `packing_operator` canonical role? | (A) Reuse `picking_operator` in `WH10_EXECUTE_ROLES`; (B) Add `packing_operator` to `RoleSchema` & `0005` | (A) Zero `0005`/auth migration impact; (B) cleaner floor role separation | PO | **Yes** |

---

## 13. Scope Boundaries

- **WH-10 Core Packing (Phase 1 Candidate):** Single-order pack tasks from `WH-09` picked orders, `1:N` cartons/packages (`open`/`sealed`/`voided`), item-to-package verification (`packed <= picked`), optional weight/dimensions, non-self packing exceptions, `packed` readiness for `WH-11`.
- **WH-10 Cartonization (Defer/Lightweight):** Optional carton preset catalog; automated 3D cubic optimization deferred.
- **Out of Scope (Later Modules):** Carrier selection, rate shopping, shipping manifests, dock loading, carrier ZPL labels (`WH-11` Dispatch), returns/RMA (`WH-12`), packaging billing (`WH-13`), automated conveyors/scales.

---

## 14. Risks & Unresolved Questions

1. **Nullable Product Dimensions (`0006`):** `weight_kg`, `length_cm`, `width_cm`, `height_cm` are optional on `products`, blocking automated cartonization unless enforced.
2. **Post-`pick_out` Damage/Shortage:** Stock is already out of `inventory_balances` at `WH-09`; `WH-10` pack-bench damage needs clear exception/reconciliation rules (`OQ-WH10-09`).
3. **Immutability of `outbound_orders`:** `0012` prevents updating `outbound_orders.status` after `released_to_picking`; `WH-10`/`WH-11` must derive fulfillment progress from `pack_tasks` / `pack_packages`.
4. **Role Granularity:** `packing_operator` does not exist yet in `RoleSchema` (`OQ-WH10-12`).
5. **Browser E2E:** Remains unconfigured/unverified across the repository.

---

## 15. Phase B Readiness Assessment

**Verdict:** **Ready with Blocking Decisions**

The domain, `WH-08`/`WH-09`/`WH-06`/`WH-03`/`WH-01` dependencies, and inventory-integrity boundaries are fully mapped. Proceeding to `WH-10` **Phase B (`WH10-B01` Workflows & Business Rules)** is ready; however, `OQ-WH10-01` through `OQ-WH10-12` must be evaluated and locked by the Product Owner before Phase C schema design.
