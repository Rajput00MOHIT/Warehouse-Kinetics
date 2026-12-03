# Carrier Connector Architecture (`WMS-CARRIER01`)

## 1. Architectural Separation
The core WMS (`WH-11` Dispatch) never couples directly to a specific logistics provider's HTTP schema. Instead:
- **`CarrierAdapter` Interface (`backend/src/modules/carrier/carrier.adapter.ts`):**
  Defines normalized operations: `createShipment`, `getRates`, `generateLabel`, `getTracking`, `cancelShipment`, and `parseWebhook`.
- **`ShiprocketAdapter` (`backend/src/modules/carrier/shiprocket.adapter.ts`):**
  Implements `CarrierAdapter` for Shiprocket Open API v1 (with deterministic sandbox fixture mode when `environment === 'sandbox'` or live credentials are absent, clearly reporting `mode: 'sandbox_fixture' | 'live_api'`).
- **Credential Security:** Reuses `WH-15` `encryptSecret` / `decryptSecret` (`wh15.crypto.ts`, AES-256-GCM) so carrier API credentials are never stored in plaintext or returned to frontend clients.

## 2. Canonical Tracking Statuses & Monotonic Guard
Provider statuses map into 10 canonical statuses:
`shipment_created`, `picked_up`, `in_transit`, `arrived_at_facility`, `out_for_delivery`, `delivered`, `delivery_attempted`, `delivery_exception`, `returned_to_origin`, `cancelled`.
- Terminal statuses (`delivered`, `returned_to_origin`, `cancelled`) are never overwritten by out-of-order earlier events.
- `carrier_bookings.carrier_tracking_status` stays separate from `shipments.status` (`staged`, `loading`, `dispatched`, `exception_hold`, `cancelled`), preserving `WH-11` physical handover controls.

## 3. Idempotency & Deduplication
- `carrier_bookings`: `UNIQUE (warehouse_id, idempotency_key)` + partial unique active booking per `shipment_id`.
- `carrier_tracking_events`: `UNIQUE (booking_id, provider_event_id)` prevents duplicate event insertion on repeated webhook or poll deliveries.
