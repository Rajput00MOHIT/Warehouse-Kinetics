# Phase 0 — Repository Audit and Discovery Report

**Project:** Warehouse Kinetics (3PL Warehouse Management System)  
**Scope:** `@ops/web` (`frontend/`), `@ops/scan-web` (`scan-web/`), `@ops/api` (`backend/`), `@ops/contracts` (`packages/contracts/`), `@ops/ui` (`packages/ui/`), and PostgreSQL migrations (`backend/src/db/migrations/0001`–`0063`)  
**Status:** Phase 0 Audit Complete — **No implementation code modified.**

---

## 1. Architecture Findings

### 1.1 Monorepo & Package Topology
- **`@ops/contracts` (`packages/contracts/src/`)**: Shared Zod schemas, TypeScript domain types, RBAC role arrays (`packages/contracts/src/common/roles.ts`), and `resolveDefaultLandingPath`. Built via `tsc` into `packages/contracts/dist/`.
- **`@ops/ui` (`packages/ui/src/`)**: Shared React component library and design tokens (`semanticTokens`, primitives, feedback, data display, overlays).
- **`@ops/api` (`backend/src/`)**: Fastify v5 + PostgreSQL (`pg`) modular monolith. All routes are registered in `backend/src/app.ts` (`buildApp`). Auth/session/CSRF middleware (`resolveSessionAndCsrf` in `backend/src/middleware/auth.ts`) runs globally via `onRequest`, resolving `request.principal` (`RequestPrincipal`), `authTransport` (`'bearer' | 'cookie' | 'test'`), and enforcing `x-csrf-token` on cookie-authenticated mutations.
- **`@ops/web` (`frontend/src/`)**: Vite + React 19 + React Router v7 enterprise web app. Uses `AuthProvider` (`frontend/src/app/AuthContext.tsx`) and `WarehouseProvider` (`frontend/src/app/WarehouseContext.tsx`), wrapped inside `AppShell` (`frontend/src/layouts/AppShell.tsx`).
- **`@ops/scan-web` (`scan-web/src/`)**: Mobile/RF handheld scanner web app. Uses `AuthProvider` (`scan-web/src/app/AuthContext.tsx`), `ScanShell` (`scan-web/src/layouts/ScanShell.tsx`), `GuidedStepBanner` (`scan-web/src/components/GuidedStepBanner.tsx`), and an offline mutation queue (`scan-web/src/services/offlineQueue.ts`). **Does not mount `WarehouseProvider` or a client context provider.**

### 1.2 Authentication & Session Model
- **Token/Cookie Resolution (`backend/src/modules/auth/auth.service.ts`)**: `sessions` table (`0005_auth_users_sessions.sql`) with `Authorization: Bearer <token>` or `ops_session` HttpOnly cookie.
- **Principal Shape (`RequestPrincipal` in `backend/src/middleware/auth.ts`)**:
  - `userId: string`
  - `email: string`
  - `fullName: string`
  - `roles: Role[]`
  - `hasGlobalWarehouseAccess: boolean`
  - `warehouseIds: string[]`
  - `clientIds?: string[]` (for `client_user` / portal memberships via `user_client_scopes` in `0026_client_portal.sql`)
  - `mustChangePassword?: boolean`
- **Password Change Enforcement**: `requireAuthentication` and `requireRole` call `assertPasswordChangeNotRequired`, blocking all API routes except `/api/v1/auth/me`, `/api/v1/auth/logout`, `/api/v1/auth/change-password` when `mustChangePassword === true`. Both `@ops/web` (`frontend/src/app/ProtectedRoute.tsx`) and `@ops/scan-web` (`scan-web/src/app/ProtectedRoute.tsx`) enforce this on the UI side.

### 1.3 Context Management Findings
- **Warehouse Context (`@ops/web`)**: `WarehouseProvider` (`frontend/src/app/WarehouseContext.tsx`) persists `selectedWarehouseId` in `localStorage` (`'wk_selected_warehouse_id'`) and exposes `useWarehouse()`, `useSyncedWarehouse()`, and `useSyncedWarehouseFilter()`. However, **15+ pages** (`OrdersWorkspacePage`, `BillingWorkspacePage`, `ReportsWorkspacePage`, `IntegrationsWorkspacePage`, `GateWorkspacePage`, `LabourWorkspacePage`, `EquipmentWorkspacePage`, `DamageWorkspacePage`, `ProductsListPage`, `ClientPortalPage`, `WarehousesListPage`, `ClientsListPage`, `EmployeesPage`, etc.) still manage warehouse filters via local `useState` / `WarehouseLookup` rather than `WarehouseContext`.
- **Client Context (`@ops/web` & `@ops/scan-web`)**: **No global `ClientProvider` / active client context exists** in either frontend app. Client selection is local state per page/drawer (`ClientLookup`, `ClientPortalPage.tsx`).

---

## 2. Complete Module Inventory

### 2.1 Core WMS Modules (`WH-01` – `WH-15`)

| ID | Module | Purpose | Key DB Tables | Record Statuses & Key Transitions | Scope | Key API Prefix | UI Entry Points |
|---|---|---|---|---|---|---|---|
| **WH-01** | `wh01` | Warehouses, zones, hierarchical bins/locations, immutable audit log | `warehouses`, `zones`, `locations`, `audit_logs` (`0001`, `0002`, `0051`, `0054`) | Warehouse: `draft → active` (readiness gate: ≥1 active zone, storable loc, dock/staging), `maintenance`, `inactive`. Zone/Loc: `active / blocked / inactive` | Warehouse (`default_client_id` / `override_client_id` optional) | `/api/v1/warehouses/*` | `/warehouses`, `/warehouses/:warehouseId` |
| **WH-02** | `wh02` | 3PL Clients, warehouse allocations, contracts, rate card rules | `clients`, `client_contacts`, `client_warehouse_allocations`, `client_contracts`, `rate_card_rules` (`0003`, `0055`, `0060`) | Client: `onboarding → active` (needs ≥1 active WH allocation), `suspended`, `offboarded`. Contract: `draft → pending_approval → active` (non-self-approval), `superseded`, `expired`, `terminated` | Client + Warehouse (`allocations` & `contracts` bind both) | `/api/v1/clients/*` | `/clients`, `/clients/:clientId` |
| **WH-03** | `wh03` | Product catalog, UOM conversions, barcodes, media, packaging templates, GS1 prefixes | `products`, `product_uoms`, `product_barcodes`, `product_media`, `product_packaging_levels`, `packaging_templates`, `client_gs1_prefixes` (`0006`, `0020`, `0037`, `0052`, `0053`, `0057`) | Product: `draft → active` (needs active UOMs & tracking invariants), `discontinued`. Barcode: `valid / needs_review / inactive` | Client (authorized via active WH allocations) | `/api/v1/products/*` | `/products`, `/products/:productId`, `scan-web /product-lookup` |
| **WH-04** | `wh04` | Inbound orders, ASNs, receiving sessions (GRNs), discrepancies | `inbound_orders`, `inbound_lines`, `receipts`, `receipt_lines`, `receipt_line_tracking`, `receipt_discrepancies` (`0007`, `0008`) | Order: `draft → expected → arrived → receiving → partially_received / closed_short / completed / cancelled`. Receipt: `in_progress → pending_approval → completed` (requires discrepancy approval). Discrepancy: `pending → approved / rejected` (non-self-approval) | Warehouse + Client | `/api/v1/inbound/*`, `/api/v1/receipts/*` | `/inbound`, `/inbound/:inboundId`, `/inbound/receipts/:receiptId`, `scan-web /receiving` |
| **WH-05** | `wh05` | Putaway task execution, bin placement, exceptions | `putaway_tasks`, `putaway_placements`, `putaway_placement_tracking`, `putaway_exceptions` (`0009`) | Task: `pending → assigned → in_progress → completed / exception_hold / cancelled`. Placement `wh06_posting_status`: `pending → posted` | Warehouse + Client | `/api/v1/putaway/*` | `/putaway`, `/putaway/tasks/:taskId`, `scan-web /putaway` |
| **WH-06** | `wh06` | Authoritative inventory balances, immutable ledger, adjustments, cycle counts | `inventory_balances`, `inventory_ledger_entries`, `wh06_reconciliations`, `cycle_count_sessions`, `cycle_count_lines`, `inventory_adjustments`, `wh06_posting_failures` (`0010`) | States: `available`, `quarantined`, `blocked`, `damaged`. Adjustment: `pending_approval → approved / rejected / cancelled` (non-self-approval). Cycle Count: `draft → in_progress → pending_review → completed` | Warehouse + Client | `/api/v1/inventory/*` | `/inventory`, `/inventory/cycle-counts/:sessionId`, `scan-web /cycle-counts` |
| **WH-07** | `wh07` | Internal stock movements & slotting rules | `replenishment_slotting_rules`, `internal_movement_tasks`, `internal_movement_executions`, `internal_movement_exceptions` (`0011`) | Task: `pending → assigned → in_progress → completed / exception_hold / cancelled` | Warehouse + Client | `/api/v1/movements/*`, `/api/v1/replenishment/slotting-rules*` | `/movements`, `/movements/tasks/:taskId`, `scan-web /movements` |
| **WH-08** | `wh08` | Outbound orders, FIFO/FEFO inventory reservation, release to picking | `outbound_orders`, `outbound_order_lines`, `order_allocations`, `reservation_events` (`0012`, `0041`) | Order: `draft → confirmed → allocated / partially_allocated / backordered → released_to_picking / cancelled`. Promise: `not_evaluated / eligible / partial_eligible / blocked_* / deferred_capacity` | Warehouse + Client | `/api/v1/orders/*` | `/orders`, `/orders/:orderId` |
| **WH-09** | `wh09` | Single-order & zone/cluster picking execution, exceptions | `pick_tasks`, `pick_task_lines`, `pick_executions`, `pick_exceptions`, `pick_strategy_rules`, `pick_task_zone_segments` (`0013`, `0042`) | Task: `pending → assigned → in_progress → completed / short_closed / exception_hold / cancelled`. Zone Segment: `locked → pending → in_progress → handed_off → completed` | Warehouse + Client | `/api/v1/picking/*` | `/picking`, `/picking/tasks/:taskId`, `scan-web /picking` |
| **WH-10** | `wh10` | Packing tasks, carton creation, 3D cartonization recommendation, LPN sealing | `pack_tasks`, `pack_task_lines`, `pack_packages`, `pack_package_items`, `pack_exceptions` (`0014`) | Task: `pending → assigned → in_progress → packed / exception_hold / cancelled`. Package: `open → sealed / voided` | Warehouse + Client | `/api/v1/packing/*` | `/packing`, `/packing/tasks/:taskId`, `scan-web /packing` |
| **WH-11** | `wh11` | Outbound shipments, LPN loading verification, dispatch loads | `dispatch_loads`, `shipments`, `shipment_packages`, `dispatch_exceptions` (`0015`) | Shipment: `staged → loading → dispatched / exception_hold / cancelled`. Load: `draft → loading → dispatched / cancelled` | Warehouse + Client | `/api/v1/dispatch/*` | `/dispatch`, `/dispatch/shipments/:shipmentId`, `scan-web /dispatch` |
| **WH-12** | `wh12` | Customer Returns (RMA) intake, inspection, disposition (restock/RTV/scrap) | `rma_requests`, `rma_lines`, `return_receipts`, `return_inspections`, `return_exceptions` (`0016`) | RMA: `expected → partially_received → received → inspecting → dispositioned / exception_hold / cancelled`. Inspection: `inspected → pending_approval → dispositioned` | Warehouse + Client | `/api/v1/returns/*` | `/returns`, `/returns/rmas/:rmaId`, `scan-web /returns` |
| **WH-13** | `wh13` | 3PL billing engine: storage snapshots, billable events, runs, statements, reminders | `billing_activity_catalog`, `billing_storage_snapshots`, `billing_runs`, `billable_events`, `billing_statements`, `billing_statement_lines`, `billing_adjustments` (`0017`, `0047`, `0059`, `0060`) | Event: `rated / held_missing_rate → included_in_run → finalized`. Run: `pending_review → approved → finalized`. Statement: `draft → approved → finalized`; `payment_status`: `unpaid / partially_paid / paid` | Warehouse + Client | `/api/v1/billing/*` | `/billing`, `/billing/statements/:statementId` |
| **WH-14** | `wh14` | Operational, inventory, exception, and financial analytics + CSV export | Read-only views/queries across `wh04`–`wh13`, `work_items`, `damage_incidents`, `supplier_return_orders` (`0018`) | Read-only | Warehouse (+ optional Client filter) | `/api/v1/reports/*` | `/reports`, `/dashboard` |
| **WH-15** | `wh15` | External integration connectors, HMAC inbound webhooks, outbound outbox/DLQ | `integration_connectors`, `integration_credentials`, `integration_inbound_events`, `integration_outbound_outbox`, `integration_delivery_attempts` (`0019`, `0056`) | Connector: `draft / active / paused / disabled / retired`. Outbox: `pending → processing → delivered / failed_retryable / dead_letter` | Warehouse (+ optional Client) | `/api/v1/integrations/*` | `/integrations` |

### 2.2 Operational, Intelligence, Portal & Platform Domains

| Domain | Module | Purpose | Key DB Tables | Record Statuses | Scope | Key API Prefix | UI Entry Points |
|---|---|---|---|---|---|---|---|
| **GATE** | `gate` | Vehicle gate passes, dock scheduling, dwell tracking | `gate_passes`, `gate_movements` (`0021`, `0029`) | `registered → checked_in → dock_assigned → at_dock → work_completed → checked_out / cancelled` | Warehouse | `/api/v1/gate/*` | `/gate`, `scan-web /gate` |
| **LABOUR** | `labour` | Workforce profiles, shifts, attendance clock-in/out | `workforce_profiles`, `shift_schedules`, `shift_assignments`, `labour_activities`, `attendance_records` (`0022`, `0050`) | Schedule: `scheduled → in_progress → completed`. Attendance: `scheduled → checked_in ↔ on_break → checked_out` | Warehouse (profiles user-keyed) | `/api/v1/labour/*` | `/labour`, `scan-web /labour` |
| **EQUIP** | `equipment` | Forklifts/scanners, assignments, pre-shift inspections, maintenance | `equipment`, `equipment_assignments`, `equipment_inspections`, `equipment_maintenance_logs` (`0023`) | `available / assigned / in_use / under_maintenance / damaged / decommissioned` | Warehouse | `/api/v1/equipment/*` | `/equipment`, `scan-web /equipment` |
| **LABEL** | `label` | ZPL/PDF barcode label templates, printers, print jobs | `label_templates`, `label_print_logs`, `label_printers`, `label_print_jobs` (`0024`, `0046`) | Printer: `active / offline / maintenance / inactive`. Job: `queued → submitted → completed / failed` | Warehouse (+ optional Client) | `/api/v1/labels/*` | `/labels` |
| **DAMAGE** | `damage` | Damage incidents, photo evidence, quarantine & disposition approval | `damage_incidents`, `damage_evidence`, `damage_audit_timeline` (`0025`) | `reported / inspecting → pending_approval → approved / rejected → dispositioned / cancelled` (non-self-approval) | Warehouse + Client | `/api/v1/damage/*` | `/damage`, `scan-web /damage` |
| **PORTAL** | `portal` | Client self-service portal (orders, ASNs, RMAs, billing PDF, integrations) | `user_client_scopes`, `client_notifications` (`0026`) | Client portal roles: `admin / member / viewer`. Notifications: `unread / read` | Client (+ Warehouse per order/ASN) | `/api/v1/portal/*` | `/portal` |
| **CARRIER** | `carrier` | Carrier accounts, rate-shopping, AWB booking, labels, tracking sync | `carrier_accounts`, `carrier_bookings`, `carrier_tracking_events` (`0028`) | Booking: `booked / label_ready / cancelled / failed`. Tracking: `shipment_created → ... → delivered` | Warehouse + Client | `/api/v1/carriers/*` | `/dispatch/shipments/:shipmentId` (`CarrierBookingPanel`) |
| **REVERSE** | `reverse` | Reverse logistics pickup scheduling & arrival tracking for RMAs | `reverse_shipments`, `reverse_tracking_events` (`0029`) | Pickup: `pending → pickup_requested → ... → delivered_to_warehouse`. Arrival: `not_arrived → gate_checked_in → received` | Warehouse + Client | `/api/v1/reverse-shipments/*` | `/returns/rmas/:rmaId` (`ReverseShipmentPanel`) |
| **WAVE** | `wave` | Pick wave grouping, replenishment pre-check, batch picking | `pick_waves`, `pick_wave_orders` (`0030`, `0032`) | `draft → released → in_progress → completed / cancelled` | Warehouse + Client | `/api/v1/waves/*` | `/picking`, `/picking/waves/:waveId` |
| **SLOT** | `slotting` | 30-day velocity analysis & bin relocation recommendations | `slotting_analysis_runs`, `slotting_recommendations` (`0031`, `0032`) | Recommendation: `draft → approved / rejected → executed / stale / failed` | Warehouse + Client | `/api/v1/slotting/*` | `/slotting` |
| **ROUTE** | `routing` | Warehouse pathway graph (nodes/edges), shortest-path calculation | `warehouse_pathway_nodes`, `warehouse_pathway_edges` (`0032`) | Nodes: `is_active`; Edges: `is_blocked` | Warehouse | `/api/v1/routing/*` | `/routing` |
| **REPLENISH** | `replenishment` | Min/max & demand-driven forward-pick replenishment | `replenishment_policies`, `replenishment_recommendations` (`0033`) | `suggested → planned → assigned → in_progress → completed / cancelled` | Warehouse + Client | `/api/v1/replenishment/*` | `/replenishment` |
| **CONSOL** | `consolidation` | Put-wall sortation & cartonization plans | `put_walls`, `put_wall_compartments`, `put_wall_items`, `carton_types`, `cartonization_plans` (`0035`) | Compartment: `available → assigned → consolidating → consolidated → available` | Warehouse + Client | `/api/v1/consolidation/*`, `/api/v1/cartonization/*` | `/consolidation` |
| **CROSSDOCK** | `crossdock` | Direct inbound-to-outbound matching & staging | `cross_dock_plans`, `cross_dock_events` (`0036`) | `proposed_match → confirmed → staged / partially_fulfilled → ready_for_dispatch → completed / cancelled` | Warehouse + Client | `/api/v1/cross-dock/*` | `/cross-docking` |
| **CAPACITY** | `capacity` | Bin volume/weight capacity & environmental sensor violations | `environmental_readings`, `environmental_violations` (`0038`) | Violation: `open → acknowledged → investigating → resolved → closed` | Warehouse | `/api/v1/capacity/*` | `/capacity-environment`, `scan-web /location-check` |
| **INB_OPS** | `inboundOps` | Inbound containers, dock LPN palletization, QC inspections | `inbound_containers`, `inbound_pallets`, `inbound_pallet_items`, `inbound_qc_inspections` (`0039`) | Container/Pallet/QC workflows | Warehouse + Client | `/api/v1/inbound-ops/*` | `/inbound-operations`, `scan-web /inbound-palletize` |
| **COUNT_GOV** | `countGovernance` | Count policies, location freezes, auto-triggers, blind dual-count | `count_policies`, `count_freezes`, `count_trigger_events`, `count_dual_verifications` (`0040`) | Freeze: `active → released`. Dual count: `awaiting_second_count → matched / discrepancy_escalated → reconciled` | Warehouse (+ optional Client) | `/api/v1/count-governance/*` | `/count-governance` |
| **ORD_PROMISE** | `orderPromise` | Shelf-life eligibility, cutoff priority, capacity-throttled release | `client_shelf_life_rules`, `order_release_policies`, `order_promise_evaluations`, `order_release_decisions` (`0041`) | Order `promise_status`: `not_evaluated / eligible / blocked_* / deferred_capacity` | Warehouse + Client | `/api/v1/order-promise/*` | `/order-promise` |
| **SUP_RET** | `supplierReturns` | Return-to-vendor (RTV) orders & supplier debit notes | `supplier_return_orders`, `supplier_return_lines` (`0043`) | `draft → approved → shipped → debit_issued → settled / cancelled` (non-self-approval) | Warehouse + Client | `/api/v1/supplier-returns/*` | `/supplier-returns` |
| **WORK** | `work` | Unified operator work queue, dependency graph, skill matching | `work_items`, `work_dependencies`, `work_assignment_history` (`0034`) | `pending / assigned / in_progress / blocked / completed / cancelled` | Warehouse (+ optional Client) | `/api/v1/work/*` | `/work`, `scan-web /` |
| **VAS** | `vas` | Kit BOMs & kitting/relabeling/bundling work orders | `kit_boms`, `kit_bom_components`, `vas_work_orders` (`0063`) | `draft → in_progress → completed / cancelled` | Warehouse + Client | `/api/v1/vas/*` | `/vas` |
| **USERS / AUTH** | `users`, `auth` | Employee lifecycle, invites, password reset, MFA, sessions | `users`, `user_roles`, `user_warehouse_scopes`, `sessions`, `auth_tokens`, `password_history` (`0005`, `0044`, `0049`, `0058`) | Active/Inactive, `must_change_password`, invite/reset tokens | Global or Warehouse-scoped | `/api/v1/users/*`, `/api/v1/auth/*` | `/users`, `/login`, `/accept-invite`, `/change-password` |
| **NOTIF / SCHED** | `notifications`, `scheduler` | Multi-channel notification outbox + PostgreSQL job scheduler | `notification_outbox`, `notification_preferences` (`0045`), `scheduled_jobs` (`0048`, `0059`–`0062`) | Outbox: `pending / sent / failed / skipped_unconfigured`. Jobs: `enabled` boolean, `succeeded / failed` | System / Global | `/api/v1/notifications/*`, `/api/v1/scheduler/*` | `/dev/health` |

---

## 3. Role and Permission Matrix

Verified from `packages/contracts/src/common/roles.ts`, `packages/contracts/src/wh14/reporting.contract.ts`, `packages/contracts/src/wh15/integrations.contract.ts`, and route handlers:

| Role | Master & Admin (`WH01–03`, `USER`, `WH15`) | Inbound / Putaway (`WH04–05`, `GATE`) | Inventory / Moves (`WH06–07`, `VAS`, `SLOT`, `REPLENISH`) | Outbound (`WH08–11`, `WAVE`, `CARRIER`) | Returns & Damage (`WH12`, `SUP_RET`, `DAMAGE`) | Finance & Reports (`WH13`, `WH14`) | Portal (`PORTAL`) |
|---|---|---|---|---|---|---|---|
| `warehouse_admin` | Full R/W/Manage | Full R/W/Approve | Full R/W/Approve | Full R/W/Approve | Full R/W/Approve | Full R/Prepare/Approve + Op & Fin Reports | Read + Admin + Create |
| `warehouse_owner` | Read WH01–03, **Approve WH02 Contracts**, Read Users/WH15 | Read WH04–05, Read Gate | Read WH06–07, Manage Equip/Label | Read WH08–11, Read Carrier | Read WH12, Inspect/Approve/Execute Damage | Read + **Approve WH13**, Op & Fin Reports | Read + Admin |
| `warehouse_manager` | Full R/W WH01–03 (no WH02 contract approve), Manage Scoped Users, Read WH15 | Full R/W/Approve | Full R/W/Approve | Full R/W/Approve | Full R/W/Approve | Read + Prepare WH13 (no Approve), Op Reports | Read + Admin + Create |
| `finance_manager` | **Write WH02 + Approve WH02 Contracts**, Read WH03 | Read WH04 | Read WH06 (Nav) | Read WH08 | Read Damage | **Prepare + Approve WH13**, **Fin Reports** | Read + Admin |
| `operations_supervisor` | Read WH01–03, Status WH01 | Plan, Receive, Blind, Approve WH04; Manage Gate | Post/Manage/Count WH06, Manage/Exec WH07 | Manage/Approve WH08, Manage/Exec WH09–11, Exec Carrier | Manage/Exec WH12, Inspect/Approve/Exec Damage | Op Reports | — |
| `inventory_controller` | Read WH01–02, **Write/Import WH03** | Plan, Receive, Blind, Approve WH04 | **Post/Manage/Count WH06**, Manage/Exec WH07 | Manage/Exec WH08–11 (no WH08 Approve) | Manage/Exec WH12, Report/Inspect/Exec Damage (no Approve) | Op Reports | — |
| `receiving_operator` | Read WH01, WH03 | **Receive WH04**, Exec Gate | Execute WH05, Count WH06, Execute WH07 | — | Execute WH12, Report Damage | — | — |
| `picking_operator` | Read WH01, WH03 | Exec Gate | Execute WH05, Count WH06, Execute WH07 | **Execute WH09–11**, Execute Carrier | Report Damage | — | — |
| `viewer` | Read WH01–03 | Read WH04–05, Gate | Read WH06–07 | Read WH08–11, Carrier | Read WH12, Damage | Read WH13, Op Reports | — |
| `client_user` | — | — | — | — | — | — | **Portal Read + Create Order/ASN/RMA** (scoped by `clientIds` + `admin/member/viewer`) |

*(Key separation-of-duties rules enforced in backend: non-self-approval on `wh02` contracts, `wh04` receipt discrepancies, `wh06` inventory adjustments, `wh09` pick exceptions, `wh11` dispatch exceptions, `wh13` billing runs & adjustments, `damage` dispositions, `supplierReturns` approvals, and `countGovernance` dual blind counts.)*

---

## 4. Workflow Dependency Map (Verified in Backend)

1. **Foundation Setup Chain**:
   - `WH-01` Warehouse (`draft → active` requires ≥1 active zone + ≥1 active storable location + ≥1 dock/staging)
   - `WH-02` Client (`onboarding → active` requires ≥1 active `client_warehouse_allocations`) → Contract (`draft → pending_approval` requires ≥1 `rate_card_rules` → `active` via non-self-approval)
   - `WH-03` Product (`draft → active` requires active UOMs & valid tracking rules)
   - `Users` (`warehouse_admin`/`manager` creates employee → `invite` acceptance or `temporary_password` change)
2. **Inbound-to-Inventory Flow**:
   - `Gate` (`registered → checked_in → dock_assigned → at_dock`) → `WH-04` Inbound Order (`draft → expected → arrived → receiving`) → Receipt (`in_progress → pending_approval [if discrepancy] → completed`) → auto-materializes `WH-05` Putaway Tasks (`pending → assigned → in_progress → completed`) → auto-posts `WH-06` `inventory_balances` + `inventory_ledger_entries` (`putaway_receipt`).
   - Optional parallel path: `InboundOps` palletization/QC or `CrossDock` (`proposed_match → confirmed → staged`).
3. **Inventory Control & Optimization Flow**:
   - `CountGovernance` (`count_policies` / `count_freezes` / `count_trigger_events` / `count_dual_verifications`) → `WH-06` Cycle Counts & Adjustments (`pending_approval → approved`)
   - `Replenishment` (`suggested → planned → assigned → in_progress → completed`) & `Slotting` (`draft → approved → executed`) → `WH-07` `executeAdHocTransfer` → `WH-06` ledger
   - `VAS` (`vas_work_orders` + `kit_boms`) → `WH-06` component consume + kit produce + `WH-13` `vas_manual` billable event
4. **Outbound-to-Dispatch Flow**:
   - `WH-08` Order (`draft → confirmed → allocated [FIFO/FEFO]` via `OrderPromise` eligibility/capacity/shelf-life → `released_to_picking`) → auto-materializes `WH-09` Pick Task (or grouped via `Wave` + `Replenishment` pre-check) → `confirmPick` decrements `WH-06` balances & auto-materializes `WH-10` Pack Task (optional `Consolidation` put-wall + `Cartonization`) → `completePackTask` (`packed` with `sealed` LPN packages) → `WH-11` Shipment (`staged → loading → dispatched`) + `Carrier` (`rate-shop → book → label_ready → tracking_sync`).
5. **Reverse & Exception Flow**:
   - `WH-12` RMA (`expected → received → inspecting → dispositioned` → `WH-06` restock/scrap or `SupplierReturns` `approved → shipped → debit_issued → settled`) + `Reverse` pickup & `Gate` arrival link.
   - `Damage` (`reported → inspecting → pending_approval → approved → dispositioned`).
6. **3PL Billing & Portal Flow**:
   - `WH-04`–`WH-12` / `VAS` / `WH-13` daily storage snapshots → `billable_events` (`rated` or `held_missing_rate`) → `WH-13` `billing_runs` (`pending_review → approved → finalized`) → immutable `billing_statements` (`unpaid → paid`) + `Portal` PDF & `NotificationsService` email/overdue reminders.

---

## 5. Warehouse & Client Scope Mapping

- **Warehouse-only**: `wh01`, `gate`, `equipment`, `capacity`, `routing`, `labour` (`shift_schedules`/`attendance_records`). Enforced via `assertWarehouseScope(principal, warehouseId)` and `principal.hasGlobalWarehouseAccess`.
- **Client-only (authorized via warehouse allocations)**: `wh03` (`products`, `packaging_templates`), `kit_boms`.
- **Combined Warehouse + Client**: `wh02` (`allocations`, `contracts`), `wh04`, `wh05`, `wh06`, `wh07`, `wh08`, `wh09`, `wh10`, `wh11`, `wh12`, `wh13`, `damage`, `slotting`, `replenishment`, `consolidation`, `crossdock`, `orderPromise`, `supplierReturns`, `wave`, `carrier`, `reverse`, `vas`.
- **Optional Client**: `wh14`, `wh15`, `label`, `countGovernance`, `work`.
- **Client-Portal Tenant Scope**: `portal`, `files` (`client_user` strictly restricted to `principal.clientIds`).

---

## 6. Existing Notification and Task-System Audit

1. **Unified Work Queue (`backend/src/modules/work/work.service.ts`, `work.adapters.ts`)**:
   - Aggregates operational tasks from `wh05`, `wh07`, `wh09`, `wh10`, `wh11`, `gate`, `equipment`, `damage`, `replenishment`, `wave` into `work_items` via explicit `POST /api/v1/work/sync`, tracks `work_dependencies`, scores priority (`computePriorityScore`), and matches eligible checked-in workers (`workforce_profiles` + `shift_assignments`).
   - **Gap relative to Operational Guidance**: `work_items` is an operator floor-task queue; it does **not** cover setup prerequisites (`WH-01`/`WH-02`/`WH-03`/`Users`), contract/adjustment/discrepancy approvals, `WH-04` inbound receiving, `WH-08` order release, `WH-12` RMAs, `WH-13` billing/overdue statements, `WH-15` DLQ dead-letters, or cross-role handoff explainability.
2. **Notifications (`backend/src/modules/notifications/notifications.service.ts`)**:
   - Manages `notification_outbox` (`in_app`, `email`, `sms`, `push`) and `notification_preferences`, plus `client_notifications` for the Client Portal. Does not serve internal employee operational guidance.
3. **Scheduler (`backend/src/modules/scheduler/scheduler.service.ts`)**:
   - Runs 11 PostgreSQL-backed background jobs (`wh15.outbox_dispatch`, `wh13.storage_snapshot`, `wh13.overdue_invoice_reminders`, `wh13.auto_rerate_held`, `wh13.auto_billing_run`, `wh08.auto_promise_eval`, `wh09.auto_wave_release`, `wh07.replenishment_scan`, `wh07.auto_slotting_rebalance`, `wh06.count_policy_check`, `gate.dwell_alerts`, `wh05.expiry_warnings`, `carrier.tracking_sync`).
4. **Scan-Web Guided Banner (`scan-web/src/components/GuidedStepBanner.tsx`)**:
   - Renders `GuidedScanStep` UI and `resolveWorkCategoryRoute()` on `ScanHubPage.tsx` based on `/api/v1/work/my-queue?includeEligible=true`.

---

## 7. Reusable Components

- **`@ops/ui`**: `Button`, `IconButton`, `StatusBadge`, `Alert`, `EmptyState`, `ErrorState`, `LoadingState`, `Card`, `CardHeader`, `CardBody`, `Drawer`, `Tooltip`, `DropdownMenu`, `Divider`, `Skeleton`, `semanticTokens`, `cn`, `useToast`.
- **`@ops/web`**:
  - `AuthContext` (`useAuth`, `hasAnyRole`, `canAccessWarehouse`)
  - `WarehouseContext` (`useWarehouse`, `useSyncedWarehouse`, `useSyncedWarehouseFilter`)
  - `AppShell` (`frontend/src/layouts/AppShell.tsx` — global header `.app-header-actions`)
  - `EntityLookups` (`WarehouseLookup`, `ClientLookup`)
- **`@ops/contracts`**: `Role`, `INTERNAL_ROLES`, all `WH*_ROLES` / domain role arrays, `UuidSchema`, `IsoTimestampSchema`.
- **`@ops/api`**: `requireAuthentication`, `requireRole`, `assertWarehouseScope`, `AppError`, `withTransaction`.

---

## 8. Missing Information and Implementation Gaps

1. **No Global Client Context in `@ops/web`**: Client selection is per-page; there is no global client selector in `AppShell` / `ClientContext` (needed for Phase 3 Client Context & Combined Context recalculation).
2. **Inconsistent `WarehouseContext` Adoption**: ~15 pages in `@ops/web` use local `warehouseFilter` state instead of `useSyncedWarehouseFilter()`.
3. **No First-Login Orientation Persistence**: `users` has `must_change_password`, `invited_at`, `last_login_at` (or session history), but no `guidance_orientation_dismissed_at` or equivalent persistence if "remember onboarding acknowledgement" is desired.
4. **Missing Role-Permission Constants in `roles.ts`**: `WH14_*`, `WH15_*` live in module contract files rather than `common/roles.ts`; `REVERSE`, `WAVE`, `SLOT`, `ROUTE`, `REPLENISH`, `WORK`, `VAS` reuse other modules' constants.
5. **No Unified Guidance API**: No backend service currently evaluates setup readiness (`WH-01`–`WH-03` + `users`) alongside operational blockers/approvals/handoffs into a single role- & context-scoped recommendation.
6. **SLA / Due-Date Coverage**: Only `outbound_orders.requested_ship_date` / `cutoff_at`, `billing_statements.due_date_utc`, `work_items.due_at`, and `gate_passes.checked_in_at` (4h dwell) have explicit timestamps; most other tasks (putaway, cycle counts, adjustments, damage) lack explicit SLA deadlines.

---

## 9. Risks and Backward Compatibility Concerns

- **Zero Disruption to Existing Header & Routes**: `AppShell` `.app-header-actions` already houses search, work-queue bell, user pill, and sign-out; adding the Guidance icon must not wrap or crowd mobile/desktop header layouts.
- **Strict Scope & RBAC Leakage Prevention**: Guidance queries must enforce `assertWarehouseScope`, `clientIds`, and `requireRole` on the backend—never trusting frontend-only filtering.
- **No Fake/Duplicate Task Records**: Guidance must be derived live from authoritative operational tables (`warehouses`, `clients`, `client_contracts`, `inbound_orders`, `receipts`, `putaway_tasks`, `inventory_adjustments`, `outbound_orders`, `pick_tasks`, `pack_tasks`, `shipments`, `rma_requests`, `damage_incidents`, `billing_runs`, `billing_statements`, `billable_events`, etc.) without mutating workflow statuses.
- **Performance**: Aggregating across 15+ tables on every navigation could add DB latency if unindexed or polled; queries must be targeted, lightweight (`LIMIT 5` per source, indexed predicates), and refreshed only on context change / explicit refresh / action completion.

---

## 10. Recommended Implementation Architecture

1. **Contracts (`packages/contracts/src/guidance/guidance.contract.ts`)**:
   - Define `GuidanceCategory` (`SETUP_REQUIRED`, `ACTION_REQUIRED`, `APPROVAL_REQUIRED`, `WAITING_FOR_ANOTHER_ROLE`, `BLOCKED`, `OVERDUE`, `HANDOFF_REQUIRED`, `INFORMATIONAL`, `COMPLETED`), `OperationalGuidanceItemSchema`, `OperationalGuidanceResponseSchema`, and `GuidanceContextQuerySchema` (`warehouseId?`, `clientId?`).
2. **Backend Guidance Engine (`backend/src/modules/guidance/`)**:
   - `guidance.service.ts` + `guidance.evaluators.ts` + `guidance.routes.ts`:
     - `GET /api/v1/guidance/current?warehouseId=...&clientId=...` (accessible to all authenticated users via `requireAuthentication`).
     - Optional `POST /api/v1/guidance/orientation/acknowledge` (if lightweight DB column `orientation_acknowledged_at` is added to `users`).
   - Modular evaluators per domain (Setup Readiness, Inbound/Receiving, Putaway, Inventory/Counts/Damage, Outbound/OrderPromise/Pick/Pack/Dispatch, Returns, Billing/Finance, Integrations/DLQ) that inspect real DB state, enforce `principal.warehouseIds` / `clientIds` / `roles`, compute `isExecutableByCurrentUser`, `responsibleRole`, `assignedEmployee`, `handoff`, `whatHappensNext`, and rank by Phase 1.4 precedence to return **1 Primary Next Action** + unresolved count + relevant setup/handoff context.
3. **Frontend Context & Header Trigger (`@ops/web`)**:
   - Add `ClientContext` (optional global active client selector or synced context) + `useGuidance()` hook that auto-refreshes when `selectedWarehouseId`, `selectedClientId`, `user`, or route action completes.
   - Add `OperationalGuidanceTrigger` (Lightbulb/Workflow icon with understated unresolved count) + `OperationalGuidancePanel` (Popover/Drawer with Sections A–E: Header, Primary Next Action, Responsibility Handoff, What Happens Next?, Initial Setup Guidance) in `AppShell.tsx`.
