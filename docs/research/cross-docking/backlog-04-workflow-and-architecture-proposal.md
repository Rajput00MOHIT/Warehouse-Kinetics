# Backlog 04 (Task #43 · DM04-02) — Workflow & Architecture Proposal

**Date:** 2026-12-01  
**Canonical Task Number:** Task #43

---

## 1. Planned & Opportunistic Cross-Docking Workflows

### A. Planned Cross-Docking
1. Operator/Supervisor triggers `POST /api/v1/cross-dock/match` (or creates a plan) for a `warehouseId` (optionally scoped to an `inboundOrderId`).
2. Matching engine pairs open/expected `inbound_order_lines` (`ordered_base_qty - received_base_qty - already_planned_crossdock_qty > 0`) with eligible unallocated `outbound_order_lines` (`ordered_base_qty - allocated_base_qty - already_planned_crossdock_qty > 0`, order status in `('confirmed', 'allocated', 'partially_allocated', 'backordered')`).
3. Creates `cross_dock_plans` (`mode = 'planned'`, `status = 'proposed_match'`).
4. Authorized user reviews and confirms (`POST .../confirm` -> `confirmed`) or cancels (`cancelled`).
5. Once inbound receipt is completed (`WH-04`), execution moves verified accepted stock from `receiving_location_id` to the designated cross-dock `staging` location via `Wh07Service.executeAdHocTransfer`, then delegates allocation to `Wh08Service.allocateOrder` (or marks `staged` -> `ready_for_dispatch`).

### B. Opportunistic Cross-Docking
1. During or immediately after `WH-04` receipt verification (`receipts.status = 'completed'`), `POST /api/v1/cross-dock/match` (`mode = 'opportunistic'`, `receiptId`) inspects `receipt_lines` where `accepted_base_qty > 0` (excluding `damaged_base_qty` / `rejected_base_qty` / quarantined stock) and checks unreserved `inventory_balances` at `receipts.receiving_location_id` (`on_hand - reserved > 0`).
2. Pairs available received stock against eligible outbound demand ordered by outbound `priority` (`urgent` > `high` > `normal`) and `created_at ASC`.
3. Produces explainable match results (`eligible`, `partially_eligible`, or explicit `ineligible` reasons: `quality_hold`, `no_compatible_demand`, `already_reserved`, `warehouse_or_client_conflict`).
4. Authorized user accepts (`confirm`) or rejects (`cancel`). Accepted quantity is transferred to cross-dock staging via `Wh07Service.executeAdHocTransfer` (idempotent) and allocated via `Wh08Service.allocateOrder`; unmatched remainder stays in `WH-05` put-away.

## 2. Lifecycle & State Transitions

`proposed_match` → `confirmed` → `staged` → `partially_fulfilled` / `ready_for_dispatch` → `completed` (or `cancelled` / `exception_hold`).

## 3. Inventory Ownership & Database Changes

- **Zero parallel inventory ledger:** Physical movement uses `Wh07Service.executeAdHocTransfer`; outbound reservation uses `Wh08Service.allocateOrder`; receiving remains in `WH-04`.
- **Migration `0036_cross_docking.sql`:** Adds `cross_dock_plans` (with `idempotency_key` unique, `version` optimistic lock, separate `planned_qty_base`, `received_qty_base`, `staged_qty_base`, `dispatched_qty_base`, and `explanation`) and `cross_dock_events` (immutable audit timeline).

## 4. RBAC & Frontend Scope

- **RBAC:** Reuses `WH04_READ_ROLES` / `WH08_READ_ROLES` for read, `WH08_RELEASE_ROLES` / `WH04_RECEIVE_ROLES` (`WH07_MANAGE_ROLES` / `WH07_EXECUTE_ROLES`) for confirm/execute/cancel, with `assertWarehouseScope` on every endpoint.
- **Web Workspace:** `/cross-docking` (`WH-CROSSDOCK`) in `@ops/web` with Overview KPIs, Planned & Opportunistic Match Generator, Execution/Staging Drawer, and Exception/Cancel controls.
- **Mobile (`@ops/scan-web`):** Extends `ScanReceivingPage` or adds `/cross-docking` scan execution reusing `ScanInputBar` + `resolveWarehouseLocationScan` + `lookupProductBarcode`.
