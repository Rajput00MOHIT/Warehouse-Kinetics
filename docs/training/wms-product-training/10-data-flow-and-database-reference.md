# 10 — Cross-Module Data Flow & Database Reference

## 1. End-to-End Data Flow Diagram

```mermaid
flowchart TD
  WH01["WH-01: warehouses -> zones -> locations"] --> WH02["WH-02: clients -> allocations -> client_contracts -> rate_card_rules"]
  WH02 --> WH03["WH-03: products -> product_uoms -> product_barcodes"]
  WH03 --> WH04["WH-04: inbound_orders -> receipts (GRN)"]
  WH04 -->|Manual Materialize| WH05["WH-05: putaway_tasks -> putaway_placements"]
  WH05 -->|Auto Ledger Post| WH06["WH-06: inventory_ledger_entries -> inventory_balances"]
  WH06 -->|Allocate| WH08["WH-08: outbound_orders -> order_allocations"]
  WH08 -->|Manual Materialize / Wave| WH09["WH-09: pick_tasks -> pick_executions (pick_out)"]
  WH09 -->|Manual Materialize / Put-Wall| WH10["WH-10: pack_tasks -> pack_packages (sealed)"]
  WH10 -->|Manual Create + Assign Pkg| WH11["WH-11: shipments -> dispatch_loads (dispatched)"]
  WH11 -->|Optional RMA| WH12["WH-12: rma_requests -> return_receipts -> return_inspections"]
  WH04 & WH05 & WH06 & WH09 & WH10 & WH11 & WH12 --> WH13["WH-13: billable_events -> billing_runs -> billing_statements"]
  WH06 & WH08 & WH11 & WH13 --> WH14["WH-14: Reporting & Client Portal PDF"]
```

---

## 2. Transition Matrix — Automatic vs Manual Handoff

Bahut important: Is WMS mein har agla step **apne aap start nahi hota** — supervisor/operator ko explicit action lena padta hai:

| Transition | Trigger Type | What Creates/Updates Next Record | Responsible Role | DB Tables Affected |
|---|---|---|---|---|
| **WH-01 -> WH-02** | Manual | Client ko warehouse allot karna zaroori hai activate karne ke liye | `warehouse_admin` / `manager` | `client_warehouse_allocations`, `clients` |
| **WH-04 (GRN Complete) -> WH-05** | **Manual Materialize** | Completed GRN `Awaiting Putaway` tab mein dikhta hai; supervisor `Materialize Task` dabata hai | `operations_supervisor` / `manager` | `putaway_tasks` |
| **WH-05 (Placement) -> WH-06** | **Automatic (Atomic)** | Placement post hote hi `WH-06` ledger mein `putaway_in` aur `inventory_balances` update hota hai | `receiving_operator` / `picking_operator` | `putaway_placements`, `inventory_ledger_entries`, `inventory_balances` |
| **WH-06 -> WH-08 (Allocate)** | Manual Click | `Allocate Stock` dabane par `available_qty_base` ghatta hai aur `reserved_qty_base` badhta hai | `warehouse_manager` / `supervisor` | `order_allocations`, `reservation_events`, `inventory_balances` |
| **WH-08 -> WH-09 (Picking)** | **Manual Materialize** | `released_to_picking` order se `Materialize Pick Task` (ya Wave `Create Picking Wave`) chalana padta hai | `operations_supervisor` / `manager` | `pick_tasks`, `pick_task_lines` (or `pick_waves`) |
| **WH-09 -> WH-06** | **Automatic on Confirm Pick** | Pick confirm hote hi `pick_out` ledger entry aur reservation release hoti hai | `picking_operator` | `pick_executions`, `inventory_ledger_entries`, `inventory_balances` |
| **WH-09 -> WH-10 (Packing)** | **Manual Materialize** | Picked order ke liye `/packing` par `Materialize Pack Task` (ya Put-Wall `release-to-pack`) chalana padta hai | `operations_supervisor` / `picking_operator` | `pack_tasks`, `pack_task_lines` |
| **WH-10 -> WH-11 (Dispatch)** | **Manual Create & Assign** | `/dispatch` par `Create Shipment` karke sealed `pack_packages` attach karne padte hain | `operations_supervisor` / `picking_operator` | `shipments`, `shipment_packages` |
| **WH-04..12 -> WH-13 (Billing)** | Event + Snapshot + Run | Operational events + EOD storage snapshot `billable_events` banate hain -> `Prepare Billing Run` -> `Approve` -> `Finalize` | `finance_manager` + `warehouse_owner` (non-self) | `billable_events`, `billing_storage_snapshots`, `billing_runs`, `billing_statements` |

---

## 3. How Changes in One Module Affect Others

- **Deactivating a Location (`WH-01`):** Blocked/inactive location par naya putaway ya picking nahi ho sakta.
- **Suspending a Client (`WH-02`) or Expiring Contract:** Naye billing runs mein missing rate cards `held_missing_rate` par hold ho jaate hain.
- **Reporting Damage (`damage`) or RMA Intake (`WH-12`):** Stock `available` se `quarantined` mein chala jaata hai, isliye outbound orders us stock ko allocate nahi kar sakte.
- **Work Orchestration (`work`):** `Sync Operational Tasks` sabhi active modules (`putaway`, `picking`, `packing`, `movements`, `receiving`, `cycle_count`, `dispatch`, `returns`, `gate`, `equipment`) ke open tasks ko unified `work_items` queue mein sync karta hai aur `pick -> pack` / `pack -> dispatch` / `replenishment -> wave` dependencies enforce karta hai.
