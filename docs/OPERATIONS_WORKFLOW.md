# End-to-End Operations Workflow

## 1. Master Setup & Governance
- **Facilities (`WH-01`):** Warehouses, zones, aisles, racks, bins, temperature/environment constraints, and capacity rules.
- **Clients & Contracts (`WH-02`):** 3PL clients, warehouse allocations, rate cards, and contract approval/rejection.
- **Catalog (`WH-03`):** Products, UOM conversions, barcode mappings, batch/serial/expiry tracking flags, and packaging intelligence.
- **Users & Portal (`users`, `portal`):** Internal employee accounts, role assignments, and client-scoped portal users.

## 2. Inbound Flow
1. **Gate & Yard (`gate`):** Vehicle pass check-in, dock assignment, and dwell-time monitoring.
2. **Inbound & Receiving (`WH-04`, `inboundOps`):** Create inbound order -> start receipt -> scan/record accepted & rejected quantities -> validate batch/serial/expiry tracking totals -> complete receipt (auto-creates `putaway_tasks` via `WH-05`).
3. **Cross-Dock (`crossdock`) / Putaway (`WH-05`):** Claim putaway task -> validate target bin environment & strict capacity -> confirm placement -> post `placed_base_qty` to `inventory_ledger_entries` (`WH-06`).

## 3. Inventory Control & Optimization
- **Ledger & Cycle Counts (`WH-06`, `countGovernance`):** Append-only ledger, freeze holds, dual-blind counts, and live-balance delta posting preserving per-batch granularity.
- **Moves & Replenishment (`WH-07`, `replenishment`, `slotting`):** Single-transaction replenishment execution with row locks, dynamic slotting recommendations, and spatial routing (`routing`).

## 4. Outbound Flow
1. **Orders & Promise (`WH-08`, `orderPromise`):** Create outbound order -> evaluate client shelf-life & cutoff policies -> allocate across FIFO/FEFO/LIFO (supporting repeated SKUs across lines) -> `releaseToPicking` (auto-creates `pick_tasks` via `WH-09`).
2. **Picking & Waves (`WH-09`, `wave`, `work`):** Pick waves or standalone pick tasks, multi-zone segments, short-close handling, and single-transaction batch picks -> completing a pick task auto-creates `pack_tasks` (`WH-10`).
3. **Packing & Consolidation (`WH-10`, `consolidation`):** Putwall consolidation and 1:N cartonization.
4. **Dispatch & Carrier (`WH-11`, `carrier`):** Load building, carrier booking, label printing (`label`), and signed webhook tracking updates.

## 5. Returns, Billing & Integrations
- **Returns (`WH-12`, `reverse`, `supplierReturns`, `damage`):** Customer RMAs, disposition workflows, and supplier debit notes.
- **Billing (`WH-13`):** Half-open `[start, end)` storage periods, billed-snapshot tracking, activity rating, and environment filters.
- **Integrations (`WH-15`, `notifications`, `scheduler`):** HMAC-signed webhooks, fenced outbox lease renewal (`P8-05`), DLQ retry, and automated `scheduler` jobs.
