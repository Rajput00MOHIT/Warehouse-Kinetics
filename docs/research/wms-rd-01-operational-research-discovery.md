# WMS — Complete Operational Research & Functional Discovery Report

**Checkpoint:** `WMS-RD-01` (Phase 0 Research & Operational Discovery — Read-Only)  
**Date:** 2026-11-26  
**Scope:** End-to-end repository audit, real-world 3PL/multi-client warehouse operational research, damage & exception lifecycle analysis, role/device UX, scanning/hardware, data ownership boundaries, and unresolved product-owner decisions.  
**Guardrail Compliance:** Zero source code, database migrations, permissions, or canonical roadmap files were modified.

---

## 1. Executive Summary

The Warehouse Management System (WMS) has implemented and verified a strong **inbound-to-allocation** core across **Auth/RBAC** and **WH-01 through WH-08** (`0001`–`0012` PostgreSQL migrations, `@ops/contracts`, Fastify REST APIs, and React/Vite desktop-oriented workspaces). However, **the WMS cannot yet execute physical outbound fulfillment or reverse logistics**:

- **Operational Gap:** Outbound orders stop at `WH-08` (`released_to_picking`). **Picking (`WH-09`), Consolidation/Packing (`WH-10`), Shipping/Dispatch (`WH-11`), Returns/RMA (`WH-12`), Automated 3PL Billing (`WH-13`), Operational Reporting (`WH-14`), and External Integrations (`WH-15`)** are not implemented.
- **Physical Execution & Hardware Gap:** Mobile floor execution (`receiving_operator`, `picking_operator`, future packers/dispatchers), camera/handheld barcode/QR scanning, ZPL/PDF label printing, product images/media, and offline/poor-connectivity resilience do not exist.
- **Damage & Exception Fragmentation:** A `damaged` stock state and module-local exception hooks exist (`WH-04` receipt discrepancies, `WH-05` putaway exceptions, `WH-06` state transitions/adjustments, `WH-07` movement exceptions), but there is **no unified Damage Management & Disposition workflow** (discovery, photo evidence, inspection/grading, non-self approval, disposition routing such as RTV/rework/scrap/client claim, financial impact).
- **Verification Gap:** Backend APIs and PostgreSQL 16+ concurrency/integrity are strongly verified (`58/58` `@ops/api` tests, `15/15` `@ops/contracts` tests, live `:4000` cookie+CSRF `WH-04→WH-08` acceptance), whereas **all `@ops/web` tests (`34/34`) use mocked `fetch`/`AuthContext`** and **live browser E2E is blocked** (`DevToolsActivePort` missing / no Playwright/Cypress configured).

---

## 2. Existing Repository Baseline

- **Monorepo Packages:**
  - `packages/contracts` (`@ops/contracts`): Shared Zod schemas, TypeScript DTOs, and canonical role sets (`roles.ts`).
  - `packages/ui` (`@ops/ui`): Design system primitives (`Button`, `DataTable`, `Drawer`, `ConfirmationDialog`, `StatusBadge`, `ToastProvider`).
  - `backend` (`@ops/api`): Fastify v5 + PostgreSQL 16+ (`pg`), `scrypt` password auth + HTTP-only session cookie + `x-csrf-token` validation, `withTransaction` (`connection.ts`), sequential `migrator.ts`, and `wh01`–`wh08` modules.
  - `frontend` (`@ops/web`): React + Vite + React Router (`App.tsx`, `AppShell.tsx`, `AuthContext.tsx`, `ProtectedRoute.tsx`).
- **Database State:** 12 sequential migrations (`0001_wh01_warehouse_location_setup.sql` through `0012_wh08_order_fulfillment.sql`) verified on live PostgreSQL 16+ (`127.0.0.1:5432/warehouse_ops`).
- **Governance & Decisions:** Canonical 9-role model (`RBAC_MATRIX.md`), locked decisions `OQ-WH04-01..07`, `OQ-WH05-01..07`, `OQ-WH06-01..07`, `OQ-WH07-01..08`, and `OQ-WH08-01..08`.

---

## 3. Complete Real-World Warehouse Lifecycle (18 Operational Domains)

| # | Domain | Business Purpose & Trigger | Primary Role(s) | Key Transitions / Controls | Authoritative Owner | Current Repo Status |
|---|---|---|---|---|---|---|
| 1 | **Warehouse, Zone & Location Setup** | Physical topology, storage compatibility, pick/putaway/dock flags | `warehouse_admin`, `warehouse_manager` | `active` / `blocked` / `inactive`; hierarchical tree + `barcode_value` / `qr_payload` | `WH-01` | **Existing & verification pending** *(formal live PG closure)* |
| 2 | **Client, Contract & Service Config** | 3PL multi-client isolation, warehouse allocations, rate cards | `warehouse_admin`, `finance_manager`, `warehouse_owner` (approve) | Client `onboarding`→`active`; Contract `draft`→`pending_approval`→`active`→`terminated` | `WH-02` | **Existing & verification pending** *(formal live PG closure)* |
| 3 | **Product, SKU, UOM & Barcode Master** | Client SKUs, `unit`/`kg`/`litre`, packaging multipliers, barcodes, batch/serial/expiry flags | `warehouse_admin`, `warehouse_manager`, `inventory_controller` | `draft`→`active`→`discontinued`; CSV import preview/commit; barcode lookup | `WH-03` | **Existing and verified** *(D02/E01; no G01)* |
| 4 | **Inbound Planning & ASN/PO Intake** | Schedule expected supplier/client arrivals | `inventory_controller`, `operations_supervisor`, `warehouse_manager` | `draft`→`expected`→`arrived`→`receiving` | `WH-04` | **Existing and verified** (`M04-G01`) |
| 5 | **Receiving, GRN & Discrepancy** | Physical dock count, blind count, batch/serial/expiry capture, discrepancy approval | `receiving_operator`, `operations_supervisor` (approve) | `in_progress`→`pending_approval`→`completed`; `awaiting_putaway` handoff | `WH-04` | **Existing and verified** (`M04-G01`) |
| 6 | **Putaway & Storage Placement** | Move accepted stock from receiving dock to compatible storage bins | `picking_operator`, `receiving_operator`, `operations_supervisor` | `pending`→`assigned`→`in_progress`→`completed` / `exception_hold` | `WH-05` | **Existing and verified** (`M05-G01`) |
| 7 | **Inventory Visibility, Ledger & Counts** | Single source of truth for on-hand/reserved/available stock, state changes, adjustments, blind cycle counts | `inventory_controller`, `operations_supervisor`, `warehouse_manager` | Append-only `inventory_ledger_entries`; non-self adjustment & variance approval | `WH-06` | **Existing and verified** (`M06-G01`) |
| 8 | **Replenishment & Internal Movement** | Min/max forward-pick replenishment, ad-hoc bin transfers, movement tasks | `warehouse_manager`, `inventory_controller`, `picking_operator`, `receiving_operator` | Slotting rules + paired `-out`/`-in` ledger entries; respects `reserved_qty_base` | `WH-07` | **Existing and verified** (`M07-G01`) |
| 9 | **Order Intake, Allocation & Reservation** | Capture outbound orders, idempotent intake, FEFO/FIFO/LIFO reservation, non-self shelf-life override, release to picking | `inventory_controller`, `operations_supervisor`, `warehouse_manager` | `draft`→`confirmed`→`allocated`/`partially_allocated`/`backordered`→`released_to_picking` | `WH-08` | **Existing and verified** *(awaiting `M08-G01`)* |
| 10 | **Picking, Short-Pick & Consolidation** | Wave/order pick execution, bin+SKU+serial/batch scan verification, short-close, order consolidation | `picking_operator`, `operations_supervisor` | `released_to_picking`→`partially_picked`→`picked` / `short_closed`; atomic 5-way pick commit (`M08-C03-R02`) | `WH-09` *(proposed)* | **Missing core capability** *(boundary designed)* |
| 11 | **Packing, Cartonization & LPN** | Pack-station audit scan, carton selection, weight/dim capture, parcel LPN/SSCC generation, VAS/packing slips | Future `packing_operator`, `operations_supervisor` | `pending_pack`→`packing`→`packed` | `WH-10` *(proposed)* | **Missing core capability** |
| 12 | **Shipping, Staging & Carrier Dispatch** | Dock staging (`is_dispatch_eligible`), manifest generation, carrier label/tracking, truckload handoff & POD | Future `dispatch_operator`, `operations_supervisor` | `staged`→`manifested`→`dispatched`→`delivered` | `WH-11` *(proposed)* | **Missing core capability** |
| 13 | **Returns & Reverse Logistics (RMA)** | Customer/RTO return intake, RMA matching, grading (A/B/C/D), quarantine & restock/RTV/scrap | `receiving_operator`, `operations_supervisor`, `inventory_controller` | `rma_expected`→`received`→`inspecting`→`dispositioned` | `WH-12` *(proposed)* | **Missing core capability** |
| 14 | **Damage, Loss, Expiry & QC Exceptions** | Cross-stage damage reporting, photo evidence, QC inspection, non-self approval, disposition | Floor operators (report), `operations_supervisor` / `warehouse_manager` (approve) | `reported`→`under_inspection`→`approved`/`rejected`→`dispositioned`→`closed` | Cross-cutting (`WH-06` ledger + dedicated workflow) | **Partially implemented** *(no unified lifecycle)* |
| 15 | **Client Billing & Financial Recon** | Storage/inbound/pick/pack/VAS charge calculation from `WH-02` rate cards + operational events | `finance_manager`, `warehouse_owner` | Accrual events → invoice draft → approval → export | `WH-13` *(proposed)* | **Missing core capability** *(rate rules exist in `WH-02`)* |
| 16 | **Operational Reporting & Client Portal** | Throughput, pick accuracy, SLA ageing, inventory valuation, client read-only visibility | `warehouse_owner`, `warehouse_manager`, `finance_manager`, `viewer` | Read-only analytical queries & CSV/PDF exports | `WH-14` *(proposed)* | **Missing core capability** |
| 17 | **External Integrations & Automation** | ERP/marketplace order sync, EDI/ASN, carrier APIs, webhooks | `warehouse_admin` / system service accounts | Idempotent webhook/API ingestion + dead-letter retry | `WH-15` *(proposed)* | **Proposed capability requiring PO approval** |
| 18 | **Security, Auditability & Controls** | RBAC, warehouse/client scope, CSRF, immutable `audit_logs`, non-self approvals | `warehouse_admin` | Append-only `audit_logs`, DB triggers, server-side scope checks | `Auth` + `WH-01`/`06` | **Existing and verified** *(pending RBAC-01 API tightening)* |

---

## 4. Module and Capability Inventory (Classification Summary)

- **Existing and verified:** `Auth/RBAC-01`, `WH-04`, `WH-05`, `WH-06`, `WH-07`, `WH-08` (backend + live PG + `:4000` cookie+CSRF; frontend mocked; `M08-G01` pending), `WH-03` (D01/D02/E01).
- **Existing but verification pending:** `WH-01`, `WH-02` (live PG integration suite not yet run per `phase-status-and-roadmap.md` lines 18–22); `WH-03`–`WH-08` live browser E2E.
- **Missing core capability:** `WH-09` Picking & Wave Execution, `WH-10` Packing & Parcel/LPN, `WH-11` Shipping/Dispatch, `WH-12` Returns/RMA, Unified Damage Management & Disposition, Mobile-First Operator Scan UI, ZPL/PDF Label Printing.
- **Proposed capability requiring PO approval:** `WH-13` Automated Billing Engine, `WH-14` Operational Reporting/Client Portal, `WH-15` External ERP/Carrier/Marketplace Integrations, `RBAC-01` API read-role tightening (`WH03/05/06/07_READ_ROLES`).
- **Optional / advanced capability:** Product image/media upload (`WH-03`), offline mobile scan queue, Gate/Yard (`WH-05` workbook), Labour/Shift (`WH-21` workbook), Equipment (`WH-22` workbook).

---

## 5. Damage Management Research (Full Business Process)

### Current Repository Reality vs. Operational Need
- **What exists today:**
  - `WH-04`: `receipt_lines.damaged_qty` + `receipt_discrepancies (discrepancy_type = 'damaged')` requiring `quarantineLocationId` and non-self supervisor approval.
  - `WH-05` / `WH-06`: `putaway_exceptions` reconciled via `WH-06` `reconcilePutawayException` (`damaged_writeoff` → `damaged` stock state).
  - `WH-06`: `transitionStockState` (`available` ↔ `quarantined` ↔ `blocked` ↔ `damaged`) and `inventory_adjustments` (non-self approved write-off).
  - `WH-07`: `internal_movement_exceptions` for damaged stock during internal movement.
- **What is missing:** No unified **Damage Request → Inspection → Approval → Stock Isolation → Disposition → Closure** workflow, no damage discovery during picking/packing/cycle-counting/returns, no photo/evidence attachment, and no disposition tracking (RTV, repair/rework, client claim, scrap certificate).

### Distinct Concepts (Must Not Be Merged)
1. **Damage Request / Report:** Operator/supervisor records discovery context (module/stage: receiving, putaway, storage, picking, packing, cycle count, return), SKU, qty, batch/serial, location, reason, and photo evidence.
2. **Stock-State Transition / Isolation:** Immediate physical/system isolation to `quarantined` (pending inspection) or `damaged` so `WH-08` allocation cannot reserve compromised stock.
3. **Damage Inspection & Grading:** Quality/supervisor evaluation (Grade A/B/C/D, root cause: carrier/supplier/warehouse/expiry).
4. **Damage Approval (Non-Self):** Mandatory supervisor/manager approval (never the reporter).
5. **Final Disposition Decision (Proposed for PO Approval):**
   - `restock` (transition back to `available`)
   - `quarantine` (hold for further inspection/client instruction)
   - `repair_rework` (route to rework/repack station)
   - `scrap_write_off` (triggers `WH-06` negative `inventory_adjustment` + destruction audit)
   - `return_to_supplier` (outbound RTV shipment)
   - `client_claim` (links to `WH-13` billing/compensation)
   - `further_inspection` (escalate to QA/client)
6. **Inventory Adjustment:** `WH-06` ledger/balance quantity deduction only upon `scrap_write_off` or approved shrinkage—separate from the damage request itself.

---

## 6. Exception and Recovery Workflow Inventory

| Exception Scenario | Owning Module | Required Mechanism |
|---|---|---|
| Receiving shortage / overage / wrong SKU / expired batch | `WH-04` | `receipt_discrepancies` + non-self approval (`resolve`) + `closed_short` (`0008`) — **Implemented** |
| Putaway bin blocked / full / damaged in staging | `WH-05` → `WH-06` | `putaway_exceptions` (`exception_hold`) + non-self resolution / `WH-06` reconciliation — **Implemented** |
| Movement source short / damaged / blocked | `WH-07` | `internal_movement_exceptions` + non-self resolution (`resourced` / `cancelled`) — **Implemented** |
| Replenishment / Order allocation shortage | `WH-07` / `WH-08` | `needsReplenishment` alert + `partially_allocated` / `backordered` state — **Implemented** |
| Pick shortage / wrong pick (`WH-09`) | `WH-09` → `WH-08`/`WH-06` | `short_closed` allocation + release remaining `reserved_qty_base` + `reservation_events` (`release`) + cycle count trigger — **Designed (`M08-C03-R01/R02`), Not Implemented** |
| Packing mismatch / parcel label failure | `WH-10` | Pack-audit hold + supervisor override / re-pack / label void-reprint — **Not Implemented** |
| Dispatch discrepancy / carrier rejection | `WH-11` | Manifest hold + unstage/return-to-stock or short-ship adjustment — **Not Implemented** |
| Return inspection failure | `WH-12` | Grade C/D routing to Damage Management / Quarantine — **Not Implemented** |
| Inventory imbalance / duplicate transaction | `WH-06` + All | Deterministic `FOR UPDATE` locks + `idempotency_key` + `request_fingerprint` (`409` on mismatch) — **Implemented** |

---

## 7. Role-Wise Operational Workflows & 8. Desktop vs. Mobile Requirements

- **Desktop-First Roles (`warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `viewer`):**
  - Require dense `DataTable` views, multi-filter toolbars, CSV bulk import (`WH-03`), approval queues (discrepancies, adjustments, cycle-count variances, shelf-life overrides, damage dispositions), and financial/contract screens (`WH-02`).
- **Mobile-First Floor Roles (`receiving_operator`, `picking_operator`, future `packing_operator` / `dispatch_operator`):**
  - Currently forced into desktop-style tables and manual UUID/qty forms (`frontend/src/styles/app.css` only collapses the sidebar at `<= 900px`).
  - **Required Mobile Experience:** Single-task step-by-step **Scan → Identify → Validate → Execute → Update** cards, `>= 44px` touch targets, audio/visual pass/fail feedback, auto-focused scan input (supporting keyboard-wedge RF terminals and WebRTC camera), and zero irrelevant admin navigation.
- **Preserved RBAC Ambiguities (`RBAC_MATRIX.md`):** `WH03/05/06/07_READ_ROLES` remain `RoleSchema.options` at the API layer; tightening `GET` endpoints for floor operators requires explicit PO approval.

---

## 9. Scanning, Labels, and Physical Hardware Requirements

- **1D Barcodes (`EAN13`, `UPC`, `GTIN14`, `CODE128`):** Product/SKU identification via `WH-03` `product_barcodes` and `GET /api/v1/products/lookup/barcode`.
- **2D QR / DataMatrix:**
  - **Locations:** `locations.qr_payload` (`0001`) for bin verification during putaway, movement, cycle count, and picking.
  - **Multi-Attribute Items (GS1-128 / 2D):** Single-scan capture of GTIN + Batch/Lot + Expiry + Serial (`AI (01)/(10)/(17)/(21)`).
- **LPN / GS1 SSCC (`AI (00)`):** 18-digit SSCC / internal License Plate Number for pallet receiving, mixed-pallet putaway, and carton/parcel shipping (`WH-09`–`WH-11`).
- **Label Printing (Missing Core):** ZPL (Zebra thermal printers) and PDF (A4/A6 GS1 Logistics Labels, bin labels, carton/shipping labels).
- **Hardware Priority:**
  - *Essential:* Keyboard-wedge RF/Android scanners + mobile WebRTC/`BarcodeDetector` camera fallback + thermal label printing.
  - *Optional/Future:* Packing scales/dimensioners, pick-to-light, automated conveyors.
- **Poor-Connectivity / Duplicate Scans:** Mandatory `idempotency_key` on all scan-confirm mutations + offline/retry banner with local queue for mobile floor tasks.

---

## 10. Data Ownership and Cross-Module Dependencies

| Entity | Authoritative Module & Table(s) | Read / Mutate Owner | Consuming Modules | Classification |
|---|---|---|---|---|
| Warehouses, Zones, Locations | `WH-01` (`warehouses`, `zones`, `locations`) | `wh01.routes.ts` | `WH-02`, `04`–`08` | Master |
| Clients, Allocations, Contracts | `WH-02` (`clients`, `client_warehouse_allocations`, `client_contracts`) | `wh02.routes.ts` | `WH-03`–`08` | Master |
| Products, UOMs, Barcodes | `WH-03` (`products`, `product_uoms`, `product_barcodes`) | `wh03.routes.ts` | `WH-04`–`08` | Master |
| Inbound & Receipts | `WH-04` (`inbound_orders`, `receipts`, `receipt_lines`, `receipt_discrepancies`) | `wh04.routes.ts` | `WH-05` (`awaiting_putaway`) | Transactional |
| Putaway Tasks & Placements | `WH-05` (`putaway_tasks`, `putaway_placements`, `putaway_exceptions`) | `wh05.routes.ts` | `WH-06` | Transactional |
| Inventory Balances & Ledger | `WH-06` (`inventory_balances`, `inventory_ledger_entries`, `inventory_adjustments`, `cycle_count_*`) | `wh06.routes.ts` | `WH-07`, `WH-08` | Append-only Ledger + Derived Balance Projection |
| Slotting & Internal Movements | `WH-07` (`replenishment_slotting_rules`, `internal_movement_*`) | `wh07.routes.ts` | `WH-06` | Transactional |
| Orders, Allocations, Res Events | `WH-08` (`outbound_orders`, `outbound_order_lines`, `order_allocations`, `reservation_events`) | `wh08.routes.ts` | `WH-06`, future `WH-09` | Transactional + Append-only Events |
| Users, Roles, Sessions | `Auth` (`users`, `user_roles`, `user_warehouse_scopes`, `user_sessions`) | `auth.routes.ts` | All | Master / Security |
| Audit Logs | `WH-01` / `WH-06` (`audit_logs`) | `wh06.repository.ts` | All | Append-only |

- **Boundary Integrity:** Zero duplicate inventory balance tables exist. `WH-08` snapshots `uom_multiplier_snapshot` and batch/serial/expiry on `order_allocations` legitimately for immutable pick handoff. Future `WH-09` must consume `order_allocations` (`released_to_picking` | `partially_picked`) and atomically update `picked_base_qty`, `inventory_balances`, `inventory_ledger_entries`, and `reservation_events` (`M08-C03-R02`).

---

## 11. Existing Implementation Verification Matrix

| Area | Schema / API / UI | Automated Tests | Live PG Verified | Browser E2E |
|---|---|---|---|---|
| `Auth / RBAC-01` | `0005` / `auth` / `LoginPage` | `auth.test.ts`, `auth.postgres.test.ts`, `rbac.postgres.test.ts`, `AuthFlow.test.tsx`, `RbacNavigation.test.tsx` | **Yes** | Not run |
| `WH-01` | `0001`–`0002`, `0004` / `wh01` / `/warehouses` | `wh01.test.ts` (`pg-mem`), `WarehousesPage.test.tsx` | Indirectly (via WH-03..08) | Not run |
| `WH-02` | `0003`–`0004` / `wh02` / `/clients` | `wh02.test.ts` (`pg-mem`), `ClientsPage.test.tsx` | Indirectly (via WH-03..08) | Not run |
| `WH-03` | `0006` / `wh03` / `/products` | `wh03.test.ts`, `wh03.import.test.ts`, `wh03.postgres.test.ts`, `ProductsPage.test.tsx` | **Yes** | Not run |
| `WH-04` | `0007`–`0008` / `wh04` / `/inbound` | `wh04.test.ts`, `wh04.postgres.test.ts`, `InboundPage.test.tsx` | **Yes** | Not run |
| `WH-05` | `0009` / `wh05` / `/putaway` | `wh05.test.ts`, `wh05.postgres.test.ts`, `PutawayPage.test.tsx` | **Yes** | Not run |
| `WH-06` | `0010` / `wh06` / `/inventory` | `wh06.postgres.test.ts`, `wh06.contracts.test.ts`, `InventoryPage.test.tsx` | **Yes** | Not run |
| `WH-07` | `0011` / `wh07` / `/movements` | `wh07.postgres.test.ts`, `MovementsPage.test.tsx` | **Yes** | Not run |
| `WH-08` | `0012` / `wh08` / `/orders` | `wh08.postgres.test.ts`, `wh08.rbac.postgres.test.ts`, `OrdersPage.test.tsx` | **Yes** (+ `:4000` cookie+CSRF) | **Blocked** (`DevToolsActivePort`) |

---

## 12. Missing and Partially Implemented Functionality Summary
- **Missing Core:** `WH-09` Picking & Wave Execution, `WH-10` Packing & Parcel/LPN, `WH-11` Shipping & Carrier Dispatch, `WH-12` Returns & Reverse Logistics, Mobile-First Operator Scan UX, ZPL/PDF Label Printing, Automated Browser E2E Runner.
- **Partially Implemented:** Damage Management (`damaged` state & module-local exceptions exist, unified lifecycle missing), Mobile Responsiveness (sidebar collapse only), `WH-02` Billing (contract rate rules exist, billing calculation engine missing), `WH-08` Create Order UX (raw UUID inputs).

---

## 13. Unresolved Product-Owner Decisions
1. **Cross-Module RBAC API Tightening (`RBAC_MATRIX.md`):** Whether to restrict `WH03/05/06/07_READ_ROLES` and `wh06.routes.ts:219` cycle-count capture from floor operators.
2. **WH-09 Picking Model:** Wave/batch picking vs. single-order picking, and short-pick auto-backorder vs. short-close rules.
3. **Damage Management Scope:** Dedicated `WH-XX` Damage & Disposition module vs. `WH-06` extension, mandatory photo evidence, and disposition paths (`RTV`, `client_claim`, `rework`, `scrap`).
4. **Hardware & Scanning Scope:** Mobile camera (`BarcodeDetector`/ZXing) vs. RF keyboard-wedge priority, and ZPL vs. PDF label format.
5. **Product Images & Client Portal:** Object storage (S3/GCS) approval and external client read-only portal scope.

---

## 14. Risks and Operational Failure Scenarios
- **No Outbound Physical Closure:** Orders released in `WH-08` remain permanently in `released_to_picking` with locked `reserved_qty_base` until `WH-09` is built.
- **Manual Floor Entry Errors:** Without scan verification, operators can pick/place wrong SKUs or wrong bins.
- **UI Regression Blind Spot:** Mocked `fetch` tests do not catch real DOM/cookie/CSRF/routing issues in a live browser.
- **Data Inconsistency Risk if `WH-09` Bypasses `M08-C03-R02`:** Any future picking implementation that fails to atomically update `order_allocations`, `inventory_balances`, `inventory_ledger_entries`, and `reservation_events` will corrupt `reserved_qty_base`.

---

## 15. Evidence Index & External Research Sources
- **Internal Repository Evidence:** `docs/roadmap/phase-status-and-roadmap.md`, `docs/governance/RBAC_MATRIX.md`, `docs/research/warehouse-operations-deep-dive-workbook.md`, `docs/research/wh-01/`..`wh-08/`, `backend/src/db/migrations/0001`–`0012`, `backend/src/modules/`, `frontend/src/features/`, `packages/contracts/src/common/roles.ts`.
- **External WMS Domain Sources:**
  - **GS1 Logistics Label & SSCC / GTIN Standards:** GS1.org & GS1 NZ/PT (`https://www.gs1.org`, `https://www.gs1nz.org`) — supports GTIN product ID, SSCC (`AI 00`) logistic unit/LPN identification, and ASN/DESADV receiving.
  - **3PL Pick, Pack, Ship, Returns & Damage Disposition Workflows:** WareGo, DCL Logistics, C3 Solutions, FreightOptics — supports pack-station audit scanning, Grade A/B/C/D return triage, disposition paths (ATS restock, rework, RTV, destruction certificate), and separation of duties.
  - **Mobile RF & Barcode/QR Scanning Best Practices:** XoroSoft, EasyEcom, FireCell — supports system-directed `Scan → Identify → Validate → Execute → Update` loops, 2D/QR multi-attribute encoding, large touch targets, and Wi-Fi/offline resilience.

---

## 16. Research Limitations & Unanswered Questions
- **Browser E2E Unverified:** Chrome DevTools MCP (`DevToolsActivePort` missing) and lack of Playwright/Cypress prevented live browser verification of `WH-01`–`WH-08` UI flows.
- **External Source Redirects:** Search grounding URLs resolve through Google redirect links; exact carrier APIs (ShipStation/FedEx/DHL/Delhivery) and regional tax/GST invoice requirements for `WH-11`/`WH-13` require PO scoping.
- **WH-01 / WH-02 Live PG Closure:** Formal live PostgreSQL test suites for `WH-01` and `WH-02` were not added (read-only audit).
