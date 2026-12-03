# WMS-REVERSE01 — Carrier-Linked Reverse Logistics Implementation Report

**Task:** Task #34 (`WMS-REVERSE01`)  
**Date:** 2026-12-01  
**Status:** Complete (`DEVELOPMENT FIRST` — verified with live PostgreSQL integration tests, frontend UI tests, workspace `typecheck`, and `build`)

---

## 1. Existing-State Findings
- `WH-12` (`0016_wh12_returns_rma.sql`, `Wh12Service`) owned RMA intake, quarantine receiving (`return_receipts` + `WH-06` `return_receipt` ledger), inspection, and disposition, but only had scalar `carrier_name`/`tracking_number` fields on `rma_requests`.
- `WMS-CARRIER01` (`0028_carrier_integration.sql`, `CarrierAdapter`, `ShiprocketAdapter`) supported forward shipment booking and tracking, but lacked explicit `supportsReversePickup` capability and reverse pickup booking.
- `WH-GATE` (`0021_gate_yard_management.sql`) supported inbound `gate_passes` without an RMA link.
- `WMS-PORTAL03` (`PortalService`) exposed client RMAs and evidence, but lacked reverse carrier tracking and return label downloads.

---

## 2. Database & Contract Changes
- [0029_reverse_logistics.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0029_reverse_logistics.sql) (applied to live PostgreSQL):
  - Added `gate_passes.rma_id` (`UUID REFERENCES rma_requests(id)`).
  - Created `reverse_shipments` (`uq_reverse_ship_active_rma`, `uq_reverse_ship_idem`, `pickup_status`, `booking_status`, `warehouse_arrival_status`, `gate_pass_id`, `label_reprint_count`).
  - Created `reverse_tracking_events` (`uq_reverse_event_dedup`, `raw_payload` preservation).
- [reverse.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/reverse/reverse.contract.ts) & [index.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/index.ts): Exported Zod schemas and TypeScript types for `ReverseShipment`, `ReverseTrackingEvent`, `PortalReverseShipment`, booking, rescheduling, gate pass linking, and cancellation.

---

## 3. Backend Implementation (`@ops/api`)
- [carrier.adapter.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/carrier/carrier.adapter.ts) & [shiprocket.adapter.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/carrier/shiprocket.adapter.ts):
  - Added `supportsReversePickup` capability flag, `createReversePickup`, `REVERSE RETURN` SVG label (`WMS-LABEL01` `generateCode128Svg`), `mapRawToReverseStatus`, and `shouldAdvanceReverseStatus` (monotonic rank + `pickup_failed -> pickup_scheduled` reschedule + terminal guard).
- [reverse.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/reverse/reverse.repository.ts), [reverse.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/reverse/reverse.service.ts), [reverse.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/reverse/reverse.routes.ts), and [app.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/app.ts):
  - Implemented `/api/v1/reverse-shipments/*` and `/api/v1/returns/:rmaId/reverse-*` endpoints.
  - Enforced RMA eligibility (`expected`/`partially_received` only), idempotency, duplicate `409` prevention, carrier capability check, HMAC-SHA256 webhook verification, deduplication, gate pass linking, and `WH-12` physical receiving boundary (carrier delivery sets `warehouse_arrival_status = 'carrier_delivered'` without marking RMA `received` or posting `WH-06` inventory).
- [wh12.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh12/wh12.service.ts): Synced `reverse_shipments.warehouse_arrival_status` (`receiving_started` / `received`) when physical `receiveRmaLine` runs.
- [portal.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/portal/portal.service.ts) & [portal.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/portal/portal.routes.ts): Added client-scoped `GET /api/v1/portal/returns/:rmaId/reverse-shipment` and `/label` endpoints, hiding internal warehouse fields (`gatePassId`, `bookedBy`, `rawPayload`).

---

## 4. Frontend Implementation (`@ops/web`)
- [reverseClient.ts](file:///Users/webkorps/Desktop/new%20product/frontend/src/services/reverseClient.ts)
- [ReverseShipmentPanel.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/returns/ReverseShipmentPanel.tsx) & [RmaDetailPage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/returns/RmaDetailPage.tsx)
- [ReverseShipmentsTab.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/returns/ReverseShipmentsTab.tsx) & [ReturnsWorkspacePage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/returns/ReturnsWorkspacePage.tsx)
- [ClientPortalPage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/portal/ClientPortalPage.tsx)

---

## 5. Verification & Boundaries
- **Backend Live PostgreSQL Tests** ([reverse.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/reverse.postgres.test.ts)): `6/6` passed against live PostgreSQL (`warehouse_ops`).
- **Frontend UI Tests** ([ReverseLogistics.test.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/test/ReverseLogistics.test.tsx)): `1/1` passed (`jsdom`, mocked `fetch`).
- **Workspace Typecheck & Build** (`npm run typecheck && npm run build`): Passed (`exit 0`) across all 5 workspaces.
- **External API Boundary:** Live Shiprocket reverse pickup API calls were not executed without live credentials; all carrier interactions were verified in `sandbox_fixture` mode.
