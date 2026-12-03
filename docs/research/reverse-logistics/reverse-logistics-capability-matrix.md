# WMS-REVERSE01 — Reverse Logistics Capability Matrix

**Task:** Task #34 (`WMS-REVERSE01`)  
**Date:** 2026-12-01  
**Baseline:** `WH-12` (`0016_wh12_returns_rma.sql`), `WMS-PORTAL03`, `WMS-CARRIER01` (`0028_carrier_integration.sql`), `WH-GATE` (`0021_gate_yard_management.sql`), `WMS-LABEL01` (`0024_labels_printing_management.sql`)

| # | Capability | Classification | Existing Evidence & Source Files | Gap / Task #34 Action |
|---|---|---|---|---|
| 1 | RMA authorization | **COMPLETE** | `rma_requests` (`0016`), `Wh12Service.createRma`, `PortalService.createReturn` | Reuse existing `WH-12` RMA authorization (`expected` status, non-cancelled). |
| 2 | Return shipment creation | **MISSING** | `rma_requests` only has scalar `carrier_name` / `tracking_number` | Add `reverse_shipments` linked 1:1 active per RMA (`0029_reverse_logistics.sql`). |
| 3 | Return carrier selection | **PARTIALLY COMPLETE** | `carrier_accounts`, `CarrierAdapter.getRates` (`WMS-CARRIER01`) | Add explicit `supportsReversePickup` capability flag on `CarrierAdapter`. |
| 4 | Reverse pickup booking | **MISSING** | `ShiprocketAdapter.createShipment` is forward-only | Add `createReversePickup` on `CarrierAdapter` & `ShiprocketAdapter` + `ReverseLogisticsService.bookReversePickup`. |
| 5 | Pickup scheduling | **MISSING** | No scheduled pickup date/window on `rma_requests` | Persist `scheduled_pickup_date` and pickup contact/address on `reverse_shipments`. |
| 6 | Return label generation | **PARTIALLY COMPLETE** | `WMS-LABEL01` `generateCode128Svg` + forward `ShiprocketAdapter` SVG label | Generate `REVERSE RETURN` SVG label with RMA + AWB barcode, preview, download, and `label_reprint_count`. |
| 7 | Tracking number assignment | **PARTIALLY COMPLETE** | `carrier_bookings.awb_tracking_number` (forward only) | Persist `awb_tracking_number` on `reverse_shipments` and sync `rma_requests.tracking_number`. |
| 8 | Pickup confirmation | **MISSING** | No pickup milestone on RMAs | Track `pickup_requested` -> `pickup_scheduled` -> `pickup_assigned` -> `picked_up`. |
| 9 | Reverse tracking events | **MISSING** | `carrier_tracking_events` is tied to `shipments` (forward) | Add `reverse_tracking_events` with `uq_reverse_event_dedup`, raw payload preservation, and normalization. |
| 10 | Failed pickup handling | **MISSING** | No `pickup_failed` state | Support `pickup_failed` canonical status and exception notes without auto-closing RMA. |
| 11 | Pickup rescheduling | **MISSING** | No reschedule flow | Allow rescheduling from `pickup_failed` back to `pickup_scheduled` with updated date. |
| 12 | Return shipment cancellation | **MISSING** | `CarrierService.cancelBooking` is forward-only | Add `cancelReverseShipment` calling `adapter.cancelShipment` without cancelling the underlying RMA. |
| 13 | Warehouse arrival | **MISSING** | No distinction between carrier delivery & physical receiving | Track `warehouse_arrival_status` (`not_arrived` -> `carrier_delivered` -> `gate_checked_in` -> `receiving_started` -> `received`). |
| 14 | Gate check-in | **PARTIALLY COMPLETE** | `gate_passes` (`0021_gate_yard_management.sql`) supports `direction = 'inbound'` | Add nullable `gate_passes.rma_id` + `reverse_shipments.gate_pass_id` link endpoint. |
| 15 | Return receiving | **COMPLETE** | `Wh12Service.receiveRmaLine` (`return_receipts` + `WH-06` quarantine ledger) | Keep `Wh12Service.receiveRmaLine` sole authority; sync `warehouse_arrival_status` on receipt. |
| 16 | RMA inspection integration | **COMPLETE** | `Wh12Service.inspectRmaLine` & `dispositionInspection` | Unchanged; remains authoritative downstream of physical receiving. |
| 17 | Exception handling | **COMPLETE** | `return_exceptions` + `Wh12Service.reportException` / `resolveException` | Reuse `WH-12` exceptions alongside carrier `pickup_failed` / `delivery_failed`. |
| 18 | Client notifications | **COMPLETE** | `portal_notifications` (`0026_client_portal.sql`) | Emit client notification on reverse pickup booking / warehouse arrival when portal user exists. |
| 19 | Carrier delivery & pickup history | **MISSING** | No reverse carrier history view | Expose `reverse_tracking_events` timeline in `RmaDetailPage`, `ReturnsWorkspacePage`, and `ClientPortalPage`. |
