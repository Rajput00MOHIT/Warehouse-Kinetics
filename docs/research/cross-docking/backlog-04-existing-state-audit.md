# Backlog 04 (Task #43 · DM04-02) — Existing-State Audit for Opportunistic & Planned Cross-Docking

**Audit Date:** 2026-12-01  
**Canonical Task Number:** Task #43 (following Task #42 `WMS-WORK01` Phase 2)  
**Source Reference:** `DM04-02` ([wms-complete-functional-benchmark-and-gap-checklist.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wms-complete-functional-benchmark-and-gap-checklist.md))

---

## 1. Existing Module Capabilities & Ownership

| Module | Relevant Tables & Services | Existing Role in Cross-Docking |
|---|---|---|
| **WH-01** | `locations` (`location_type = 'staging'`, `is_picking_eligible`, `is_dispatch_eligible`, `status`) | Provides active staging locations and warehouse/zone compatibility metadata. |
| **WH-04** | `inbound_orders`, `inbound_order_lines`, `receipts`, `receipt_lines` (`accepted_base_qty`, `damaged_base_qty`, `putaway_handoff_status`), `Wh04Service` | Authoritative owner of inbound ASN/PO intake, blind counting, discrepancy approval, and GRN inventory posting into `receipts.receiving_location_id`. |
| **WH-05** | `putaway_tasks`, `Wh05Service` | Authoritative owner of standard put-away for unmatched or non-cross-docked received quantities. |
| **WH-06** | `inventory_balances`, `inventory_ledger_entries` | Authoritative owner of all physical stock balances (`on_hand_qty_base`, `reserved_qty_base`, `stock_state`). |
| **WH-07** | `Wh07Service.executeAdHocTransfer` | Authoritative atomic bin-to-bin transfer engine posting `WH-06` ledger entries from `receiving_location_id` to cross-dock `staging` locations. |
| **WH-08** | `outbound_orders`, `outbound_order_lines`, `order_allocations`, `Wh08Service.allocateOrder` | Authoritative owner of outbound order confirmation, stock reservation, and allocation. |
| **WH-09 / WH-11** | `pick_tasks`, `shipments` | Authoritative downstream fulfillment and dispatch execution. |
| **WMS-WORK01** | `work_items`, `WorkService` | Unified work orchestration; cross-docking staging movements reuse `WH-07` / `internal_movement` or `receiving` / `dispatch` without a parallel engine. |

## 2. Identified Gaps

- No `cross_dock_plans` or `cross_dock_matches` persistence exists to link inbound supply (`inbound_order_lines` / `receipt_lines`) with outbound demand (`outbound_order_lines`).
- No deterministic matching engine exists to evaluate SKU/client/warehouse compatibility, available vs. reserved quantities, quality/quarantine holds, or shipment priority/deadlines.
- No opportunistic cross-dock suggestion workflow exists during/after `WH-04` receiving to route accepted stock to cross-dock staging instead of normal storage put-away.
- No Cross-Docking web workspace or `@ops/scan-web` cross-dock staging scan action exists.
