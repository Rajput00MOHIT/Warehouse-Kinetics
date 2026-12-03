# WMS-REVERSE01 — Reverse Logistics Architecture

**Task:** Task #34 (`WMS-REVERSE01`)  
**Date:** 2026-12-01  

---

## 1. Design Principles

1. **Zero Duplicate Core Domains:**
   - `WH-12` (`rma_requests`, `rma_lines`, `return_receipts`, `return_inspections`) remains the sole authority for RMA authorization, physical return receiving, inspection, and `WH-06` inventory ledger entries.
   - `WMS-CARRIER01` (`carrier_accounts`, `CarrierAdapter`, `ShiprocketAdapter`, `WH-15` AES-256-GCM credential encryption) is extended with explicit reverse pickup capability (`supportsReversePickup`, `createReversePickup`) rather than building a second carrier engine.
   - `WH-GATE` (`gate_passes`) is linked via an additive `rma_id` foreign key rather than duplicating gate check-in tables.
   - `WMS-LABEL01` (`generateCode128Svg`) is reused for printable reverse return labels.

2. **Carrier Delivery != Physical Receiving:**
   - Carrier webhook/poll confirmation of `delivered_to_warehouse` updates `reverse_shipments.warehouse_arrival_status = 'carrier_delivered'` and `pickup_status = 'delivered_to_warehouse'`.
   - It **never** sets `rma_requests.status = 'received'` and **never** posts `inventory_ledger_entries`. Physical receiving must occur via `Wh12Service.receiveRmaLine`.

---

## 2. Additive Schema (`0029_reverse_logistics.sql`)

- `gate_passes.rma_id UUID REFERENCES rma_requests(id) ON DELETE SET NULL`
- `reverse_shipments`:
  - References `rma_requests(id)`, `warehouses(id)`, `outbound_orders(id)`, `carrier_accounts(id)`, `gate_passes(id)`.
  - Enforces `uq_reverse_shipments_active_rma` (`WHERE booking_status IN ('draft', 'booked', 'label_ready')`) and `uq_reverse_shipments_idem (warehouse_id, idempotency_key)`.
  - Stores pickup address, package dimensions/weight, `scheduled_pickup_date`, `pickup_status`, `booking_status`, `warehouse_arrival_status`, `label_format`, `label_payload`, `label_reprint_count`, and `awb_tracking_number`.
- `reverse_tracking_events`:
  - Append-only event history per `reverse_shipment_id` with `uq_reverse_event_dedup (reverse_shipment_id, provider_event_id)` and raw provider payload preservation.

---

## 3. State Separation

| Layer | Field | Authoritative Owner |
|---|---|---|
| Carrier Booking | `booking_status` (`draft`, `booked`, `label_ready`, `cancelled`, `failed`) | `ReverseLogisticsService` |
| Carrier Transit | `pickup_status` (`pending` .. `delivered_to_warehouse`, `pickup_failed`, `delivery_failed`, `returned_to_origin`, `cancelled`) | `ReverseLogisticsService` + `CarrierAdapter` |
| Dock / Gate | `warehouse_arrival_status` (`not_arrived`, `carrier_delivered`, `gate_checked_in`, `receiving_started`, `received`) | `ReverseLogisticsService` / `WH-GATE` / `WH-12` |
| Physical Return & Inventory | `rma_requests.status`, `return_receipts`, `inventory_ledger_entries` | `Wh12Service` + `Wh06Service` |
