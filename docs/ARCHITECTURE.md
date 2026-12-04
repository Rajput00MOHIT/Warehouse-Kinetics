# System Architecture

## 1. Monorepo Structure

- **`packages/contracts` (`@ops/contracts`):** Zod request/response schemas, shared TypeScript types, RBAC role constants (`packages/contracts/src/common/roles.ts`), and label rendering utilities (HTML-escaped SVG/ZPL/HTML).
- **`packages/ui` (`@ops/ui`):** Shared React primitives (`Button`, `Input`, `Select`, `DataTable`, `Drawer`, `Modal`, `StatusBadge`, `ToastProvider`) and CSS design tokens.
- **`backend` (`@ops/api`):** Fastify 5 API under `/api/v1` using hand-written parameterized SQL repositories over `pg` (`DbPool`, `withTransaction`).
- **`frontend` (`@ops/web`):** React 19 + React Router 7 operations console and `/portal` client portal.
- **`scan-web` (`@ops/scan-web`):** React 19 handheld operator app with camera scanning (`BarcodeDetector` + `@zxing/browser` fallback) and user-scoped offline queue.

## 2. Backend Modules (41 Directories)

- **Core WMS (`WH-01`–`WH-15`):**
  - `wh01` (Warehouses & Locations), `wh02` (Clients & Contracts), `wh03` (Products & Barcodes)
  - `wh04` (Inbound Orders & Receiving), `wh05` (Putaway & Storage), `wh06` (Inventory Ledger & Cycle Counts), `wh07` (Internal Movements)
  - `wh08` (Outbound Orders & Allocation), `wh09` (Picking & Zone Segments), `wh10` (Packing & Cartonization), `wh11` (Dispatch & Loads)
  - `wh12` (Returns / RMA), `wh13` (Billing & Storage Snapshots), `wh14` (Reporting & KPIs), `wh15` (Integrations & Webhook Outbox)
- **Supporting & Platform Modules:**
  - `auth`, `users`, `files`, `notifications`, `portal`, `health`, `scheduler`
  - `gate`, `labour`, `equipment`, `label`, `damage`
  - `carrier`, `reverse`, `wave`, `slotting`, `routing`, `replenishment`, `work`, `consolidation`, `crossdock`, `capacity`, `inboundOps`, `countGovernance`, `orderPromise`, `supplierReturns`

## 3. Database & Shared Plumbing

- **Migrations:** `backend/src/db/migrations/0001_*.sql` through `0048_scheduler_jobs.sql`.
- **Date Handling:** `pg` `DATE` OID (`1082`) returns raw `YYYY-MM-DD` strings without local-timezone midnight shifts; warehouse-local "today" is computed in the warehouse's configured timezone.
- **Global Error Handler (`backend/src/app.ts`):** Maps PostgreSQL `23505` -> `409`, `23514`/`22003` -> `422`, `23503` -> `409`/`400`, Fastify `4xx` -> native status codes, and Zod errors -> `400`.
- **Idempotency:** Critical write paths use `INSERT ... ON CONFLICT` with request payload fingerprinting so concurrent retries replay safely and mismatched payloads return `409`.

## 4. Background Job Scheduler & Task Automation

- **Postgres Job Scheduler (`backend/src/modules/scheduler/`):**
  - Backed by `scheduled_jobs` (`0048_scheduler_jobs.sql`) using `FOR UPDATE SKIP LOCKED` and 5-minute worker leases.
  - Registered jobs: `wh15.outbox_dispatch`, `wh13.storage_snapshot`, `wh07.replenishment_scan`, `wh06.count_policy_check`, `gate.dwell_alerts`, `wh05.expiry_warnings`.
  - Admin endpoints: `GET /api/v1/scheduler/jobs` and `POST /api/v1/scheduler/jobs/:jobKey/run`.
- **Auto-Create Next Tasks on State Change:**
  - `wh04` `completeReceipt` -> auto-materializes pending `putaway_tasks` (`wh05`).
  - `wh08` `releaseToPicking` -> auto-materializes `pick_tasks` (`wh09`).
  - `wh09` `confirmPick` (on task completion/short-close) -> auto-materializes `pack_tasks` (`wh10`).
