# Carrier Integration Capability Matrix (Task #33 Pre-Implementation Audit)

**Date:** 2026-12-01  
**Modules Audited:** `WH-11` (`0015_wh11_dispatch_shipping.sql`, `wh11.service.ts`), `WH-15` (`0019_wh15_integrations_automation.sql`, `wh15.service.ts`), `WMS-LABEL01` (`0024_labels_printing_management.sql`, `label.service.ts`).

| # | Capability | Pre-Task #33 Status | Evidence & Notes |
|---|---|---|---|
| 1 | Carrier Account Configuration | **MISSING** | Only free-text `shipments.carrier_name` in `WH-11` |
| 2 | Carrier Credentials | **PARTIALLY COMPLETE** | `WH-15` has `integration_credentials` + AES-256-GCM encryption (`wh15.crypto.ts`), not linked to carrier accounts |
| 3 | Carrier Service Selection | **PARTIALLY COMPLETE** | `shipments.service_level` exists as free text; no structured service catalog |
| 4 | Shipment Booking | **MISSING** | No carrier booking API or adapter layer |
| 5 | Rate Quotation | **MISSING** | No rate-quote adapter or endpoint |
| 6 | Shipping Label Generation | **PARTIALLY COMPLETE** | `WMS-LABEL01` generates internal `package` Code128/QR/ZPL labels; no carrier AWB label retrieval/association |
| 7 | Tracking Number Management | **PARTIALLY COMPLETE** | `shipments.tracking_number` exists via manual metadata update; not populated by carrier booking |
| 8 | Tracking Event Synchronization | **MISSING** | No `carrier_tracking_events` table or canonical status mapping |
| 9 | Delivery Confirmation | **MISSING** | No carrier delivery event handling |
| 10 | Failed Delivery Handling | **MISSING** | No `delivery_attempted` / `delivery_exception` tracking |
| 11 | Return-to-Origin (RTO) Handling | **PARTIALLY COMPLETE** | `WH-12` supports `carrier_rto` RMAs, but no carrier RTO tracking event trigger |
| 12 | Cancellation & Voiding | **PARTIALLY COMPLETE** | `WH-11` cancels internal shipment; does not void external carrier booking |
| 13 | Webhook Event Processing | **PARTIALLY COMPLETE** | `WH-15` has `integration_inbound_events` + HMAC verification; no carrier tracking webhook normalizer |
| 14 | Scheduled Tracking Synchronization | **MISSING** | No on-demand/scheduled tracking poll sync endpoint |
| 15 | Carrier Integration Monitoring | **PARTIALLY COMPLETE** | `WH-15` monitors generic connectors/outbox; no carrier booking/tracking monitor |
| 16 | Error & Retry Handling | **PARTIALLY COMPLETE** | `WH-15` outbox has retry/DLQ; carrier booking errors & idempotency need dedicated persistence |
