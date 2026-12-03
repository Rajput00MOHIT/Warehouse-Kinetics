# WMS-CARRIER01 — Carrier Integration Implementation Report

**Task:** Task #33 (`WMS-CARRIER01`)  
**Status:** Complete (`DEVELOPMENT FIRST` — verified with live PostgreSQL integration tests, frontend UI tests, workspace `typecheck`, and `build`)  
**Date:** 2026-12-01  

---

## 1. Summary

Implemented a reusable **Carrier Integration, Shipment Tracking & Logistics Connectivity** capability integrated directly into `WH-11` Dispatch & Shipping and `WH-15` Integrations security/encryption primitives, with **Shiprocket** as the first concrete provider adapter (`ShiprocketAdapter`).

---

## 2. Architecture & Delivered Components

### 2.1 Database Schema
- [0028_carrier_integration.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0028_carrier_integration.sql) (applied to live PostgreSQL):
  - `carrier_accounts`: warehouse-scoped carrier configurations with AES-256-GCM encrypted API credentials (`encrypted_credentials`, `iv_b64`, `auth_tag_b64`) and optional HMAC webhook secret (`webhook_secret_*`), plus `masked_hint` and optimistic `version`.
  - `carrier_bookings`: idempotent shipment bookings (`uq_carrier_bookings_idempotency`), one active non-cancelled booking per shipment (`uq_carrier_bookings_active_shipment`), execution mode (`sandbox_fixture` | `live_api`), AWB tracking number, label format/payload, booking status, and canonical tracking status.
  - `carrier_tracking_events`: append-only normalized tracking timeline with deduplication (`uq_carrier_tracking_events_dedup`) across `booking`, `webhook`, `poll`, and `manual` sources.

### 2.2 Shared Contracts & RBAC
- [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts): Added `CARRIER_READ_ROLES`, `CARRIER_MANAGE_ROLES`, and `CARRIER_EXECUTE_ROLES`.
- [carrier.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/carrier/carrier.contract.ts) & [index.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/index.ts): Zod schemas and TypeScript types for accounts, rate quotes, bookings, tracking events, and list queries.

### 2.3 Backend Adapter, Service & Routes (`@ops/api`)
- [carrier.adapter.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/carrier/carrier.adapter.ts): Provider-agnostic `CarrierAdapter` interface and monotonic status transition guard (`shouldAdvanceCarrierStatus`).
- [shiprocket.adapter.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/carrier/shiprocket.adapter.ts): `ShiprocketAdapter` supporting:
  - `sandbox_fixture` mode (deterministic rate quotes, AWB assignment, SVG shipping label via `WMS-LABEL01` `generateCode128Svg`, simulated tracking progression, and cancellation) when running in `sandbox` without live API credentials.
  - `live_api` mode for Shiprocket Open API v1 (`/v1/external/auth/login`, `/courier/serviceability/`, `/orders/create/adhoc`, `/courier/assign/awb`, `/courier/generate/label`, `/courier/track/awb/:awb`, `/orders/cancel`).
- [carrier.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/carrier/carrier.repository.ts) & [carrier.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/carrier/carrier.service.ts):
  - Reuses `WH-15` `encryptSecret` / `decryptSecret` (`AES-256-GCM`) and `INTEGRATION_SECRET_KEY`.
  - Updates `shipments.carrier_name`, `shipments.service_level`, and `shipments.tracking_number` upon booking **without** altering `shipments.status` (`WH-11` physical dispatch remains authoritative).
  - Enforces warehouse scope isolation, idempotency replay, duplicate booking `409` protection, HMAC-SHA256 webhook verification, and event deduplication.
- [carrier.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/carrier/carrier.routes.ts) & [app.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/app.ts): Registered `/api/v1/carriers/*` endpoints.

### 2.4 Frontend Dispatch & Carrier UI (`@ops/web`)
- [carrierClient.ts](file:///Users/webkorps/Desktop/new%20product/frontend/src/services/carrierClient.ts): Typed API client for all carrier endpoints.
- [CarrierBookingPanel.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/dispatch/CarrierBookingPanel.tsx) & [ShipmentDetailPage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/dispatch/ShipmentDetailPage.tsx): Rate quoting, carrier booking drawer, SVG/PDF label preview & download drawer, live tracking sync, booking cancellation, and normalized tracking timeline.
- [CarrierOperationsTab.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/dispatch/CarrierOperationsTab.tsx) & [DispatchWorkspacePage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/dispatch/DispatchWorkspacePage.tsx): `Carrier & Tracking` tab for managing carrier accounts and monitoring AWB bookings & tracking statuses.

### 2.5 Documentation
- [carrier-integration-capability-matrix.md](file:///Users/webkorps/Desktop/new%20product/docs/research/carrier/carrier-integration-capability-matrix.md)
- [carrier-connector-architecture.md](file:///Users/webkorps/Desktop/new%20product/docs/research/carrier/carrier-connector-architecture.md)

---

## 3. Verification & Mode Boundaries

- **Backend Live PostgreSQL Tests** ([carrier.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/carrier.postgres.test.ts)): `8/8` passed against live PostgreSQL (`warehouse_ops`) covering RBAC (`403` viewer, `403` warehouse isolation), AES-256-GCM secret masking, rate quotes, booking + AWB persistence without marking `shipments.status = 'dispatched'`, idempotency replay + `409` duplicate booking, SVG label retrieval, HMAC-SHA256 webhook verification + deduplication, polling sync, and booking cancellation.
- **Frontend UI Tests** ([CarrierDispatch.test.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/test/CarrierDispatch.test.tsx)): `1/1` passed (`jsdom`, mocked `fetch`) verifying rate quoting, carrier booking, tracking timeline rendering, and SVG label preview/download.
- **External API Boundary:** Live external Shiprocket API calls were not executed because live Shiprocket account credentials were not configured; all adapter flows were verified in `sandbox_fixture` mode.
