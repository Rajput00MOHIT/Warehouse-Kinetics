# Mobile-First Operator Scan UI — `A01` Domain Research & Existing-State Audit

**Initiative:** Mobile-First Operator Scan UI  
**Checkpoint:** `SCAN-A01` — Domain Research & Existing-State Audit  
**Audit Date:** `2026-11-27`  
**Execution Mode:** Research and Existing-State Audit Only (No UI, API, Schema, or Infrastructure Implementation)  
**Product Owner Authorization:** Explicit authorization (`2026-11-27`) for `A01` research & audit only.

---

## 1. Existing Operator Roles & Permissions Audit

Canonical roles and permission sets are defined in `packages/contracts/src/common/roles.ts` and `docs/governance/RBAC_MATRIX.md`:

| Role | Default Landing (`App.tsx`) | Permitted Execution Modules | Excluded Modules (No Execute/Post) |
|---|---|---|---|
| `receiving_operator` | `/inbound` | `WH-04` (`WH04_RECEIVE_ROLES`), `WH-05` (`WH05_EXECUTE_ROLES`), `WH-07` (`WH07_EXECUTE_ROLES`), `WH-12` (`WH12_EXECUTE_ROLES`) | `WH-06` (`WH06_POST_ROLES`), `WH-09` (`WH09_EXECUTE_ROLES`), `WH-10`, `WH-11` |
| `picking_operator` | `/putaway` | `WH-05` (`WH05_EXECUTE_ROLES`), `WH-07` (`WH07_EXECUTE_ROLES`), `WH-09` (`WH09_EXECUTE_ROLES`), `WH-10` (`WH10_EXECUTE_ROLES`), `WH-11` (`WH11_EXECUTE_ROLES`) | `WH-04` (`WH04_RECEIVE_ROLES`), `WH-06` (`WH06_POST_ROLES`), `WH-12` |
| `inventory_controller` | `/inventory` | `WH-04`, `WH-05`, `WH-06` (`WH06_POST_ROLES`), `WH-07`, `WH-09`, `WH-10`, `WH-11`, `WH-12` | `WH-01`/`WH-02` write |
| `operations_supervisor` | `/warehouses` | `WH-04`, `WH-05`, `WH-06`, `WH-07`, `WH-09`, `WH-10`, `WH-11`, `WH-12` | `WH-13` financial approve |
| `warehouse_manager` / `warehouse_admin` | `/warehouses` | All operational execution + management roles | — |

**Key RBAC Observations:**
- **`receiving_operator` and `picking_operator` are excluded from `WH06_POST_ROLES`**, so blind cycle-count submission (`WH-06`) is currently restricted to `inventory_controller`+ unless PO expands it or scopes cycle-count mobile scan to `WH06_POST_ROLES`.
- **Preserved `RBAC_MATRIX.md` Ambiguity:** `WH03_READ_ROLES`, `WH05_READ_ROLES`, `WH06_READ_ROLES`, and `WH07_READ_ROLES` remain `RoleSchema.options` at the API layer, while `WH0*_NAV_ROLES` isolate desktop sidebar navigation (`AppShell.tsx`). A mobile scan workspace must enforce the same `WH0*_EXECUTE_ROLES` / `WH04_RECEIVE_ROLES` guards per workflow card.

---

## 2. Existing Receiving, Putaway, Inventory, Movement, Picking & Packing APIs Audit

| Workflow | Existing Backend Routes | Execution Role Guard | Idempotency / Concurrency | Current Frontend Page |
|---|---|---|---|---|
| **Receiving (`WH-04`)** | `GET /api/v1/receipts`, `GET /api/v1/receipts/:receiptId`, `POST .../lines`, `POST .../submit`, `POST .../complete` | `WH04_RECEIVE_ROLES` (`WH04_BLIND_ROLES` controls expected-qty visibility) | `version` + `idempotencyKey` | `InboundDetailPage.tsx`, `ReceiptDetailPage.tsx` |
| **Putaway (`WH-05`)** | `GET /api/v1/putaway/tasks`, `POST .../claim`, `POST .../start`, `POST .../placements`, `POST .../report-exception` | `WH05_EXECUTE_ROLES` | `version` + `FOR UPDATE` | `PutawayWorkspacePage.tsx`, `PutawayTaskDetailPage.tsx` |
| **Inventory (`WH-06`)** | `GET /api/v1/inventory/balances`, `GET /api/v1/inventory/cycle-counts`, `POST .../counts` | `WH06_READ_ROLES` / `WH06_POST_ROLES` | Server-side blind count redaction | `InventoryWorkspacePage.tsx`, `CycleCountDetailPage.tsx` |
| **Movements (`WH-07`)** | `GET /api/v1/movements/tasks`, `POST .../claim`, `POST .../start`, `POST .../execute`, `POST .../ad-hoc-transfer`, `POST .../report-exception` | `WH07_EXECUTE_ROLES` | `idempotencyKey` + `request_fingerprint` | `MovementsWorkspacePage.tsx`, `MovementTaskDetailPage.tsx` |
| **Picking (`WH-09`)** | `GET /api/v1/picking/tasks`, `POST .../claim`, `POST .../start`, `POST .../confirm-pick`, `POST .../report-exception` | `WH09_EXECUTE_ROLES` | `version` + `idempotencyKey` | `PickingWorkspacePage.tsx`, `PickTaskDetailPage.tsx` |
| **Packing (`WH-10`)** | `GET /api/v1/packing/tasks`, `POST .../claim`, `POST .../start`, `POST .../packages`, `POST .../pack-item`, `POST .../packages/:id/seal` | `WH10_EXECUTE_ROLES` | `version` + `idempotencyKey` | `PackingWorkspacePage.tsx`, `PackTaskDetailPage.tsx` |

All core operational mutations (`WH-04`, `WH-05`, `WH-07`, `WH-09`, `WH-10`) already exist, enforce warehouse scope, validate UOM/batch/serial/expiry/location compatibility, and support idempotency keys.

---

## 3. Supported Barcode / QR Capabilities & Technical Constraints

### Existing Identifier & Lookup Support
1. **Locations (`WH-01`):** Every location stores `locationCode`, `barcodeValue` (unique per warehouse), and `qrPayload` (`LOC:{warehouseCode}:{locationCode}`). Currently queried via `GET /api/v1/warehouses/:warehouseId/locations?search=...` (`wh01.repository.ts:535`).
2. **Products (`WH-03`):** `product_barcodes` (`EAN13`, `UPC`, `CODE128`, etc.) with context-aware lookup endpoint `GET /api/v1/products/lookup/barcode?barcode=...&warehouseId=...&clientId=...` (`wh03.routes.ts:77`, `wh03Client.ts:126`).
3. **Packages / LPNs / Serials (`WH-09`, `WH-10`, `WH-11`):** `serialNumber`, `batchNumber`, `lpnCode` (`LPN-...`), and `packageNumber`. Existing scan-like inputs appear only as basic text fields in `PackTaskDetailPage.tsx` (`packScanInput`, comparing against `skuCode`/`productId` only) and `ShipmentDetailPage.tsx` (`scanLpn`).

### Technical Constraints
1. **No Camera Scanner Package Installed:** `frontend/package.json` includes only `react`, `react-router-dom`, `lucide-react`, `@ops/contracts`, `@ops/ui`. No `@zxing/browser` or `zxing-wasm` package is present.
2. **Browser Camera API Limitations:** `navigator.mediaDevices.getUserMedia` requires HTTPS (or `localhost`), and native `BarcodeDetector` is not supported in Safari/iOS WebKit without a JS/WASM polyfill.
3. **Hardware RF / Bluetooth Wedge Scanners:** Handheld Zebra/Honeywell/Bluetooth scanners act as HID keyboards emitting characters + `Enter`/`Tab`. They work natively in standard `<input>` elements if focus management, `Enter`-key submission, and audio/visual feedback are handled deterministically.

---

## 4. Operator Workflow Requirements & Usability Constraints

1. **Touch-First Ergonomics:** Minimum `44×44px` (`48×48px` preferred) tap targets, single-column layout (`360px–430px` mobile viewports), sticky bottom primary action bar, no horizontal scrolling tables.
2. **Guided Step-by-Step Scan Flow:** Replace multi-tab desktop `DataTable` + drawer workflows with linear state machines:
   - *Select/Scan Task or Receipt* → *Scan Source/Destination Location* → *Scan SKU Barcode* → *Confirm Qty / Batch / Serial / Expiry* → *Submit & Auto-Advance*.
3. **Deterministic Focus & Feedback:** Auto-focus active scan input on step transitions; clear pass (green) / error (red) banners + optional Web Audio beep on scan mismatch; zero raw UUID entry.
4. **Resilient Mutation Handling:** Reuse existing `idempotencyKey` support on `WH-04`/`WH-05`/`WH-07`/`WH-09`/`WH-10` submissions so flaky warehouse Wi-Fi retries never double-post.

---

## 5. Gaps Between Existing Backend Capabilities & Proposed Mobile UI

| # | Gap | Current State | Impact on Mobile Scan UI |
|---|---|---|---|
| **G-01** | **Location Exact-Match & QR Payload Resolution** | `GET /api/v1/warehouses/:whId/locations?search=...` performs `ILIKE` substring matching and does not parse `LOC:{warehouseCode}:{locationCode}` QR strings. | Scanning a location QR/barcode could return multiple substring matches or fail on `LOC:` prefix unless parsed/matched. |
| **G-02** | **Packing SKU Barcode Resolution (`WH-10`)** | `PackTaskDetailPage.tsx` checks `packScanInput` only against `skuCode` or `productId` on the client. | Scanning an `EAN13`/`CODE128` product barcode during packing fails unless resolved via `WH-03` `/api/v1/products/lookup/barcode`. |
| **G-03** | **Desktop-First `AppShell` & Workspace Pages** | `AppShell.tsx` uses a desktop sidebar (`mobileOpen` slide-over), and all operational pages render dense `DataTable`s and multi-field drawers. | Unusable one-handed on 5"–6" handheld/phone screens on the warehouse floor. |
| **G-04** | **No Camera Scan Component** | No camera barcode/QR decoder exists in `@ops/web` or `@ops/ui`. | Phone-camera scanning (without external Bluetooth scanner) is not possible until a camera decoder or fallback is added. |
| **G-05** | **Task Queue Filtering for "My Tasks / Ready Queue"** | Existing pages load full paginated tables with manual filters. | Operators need immediate "My Active Tasks" + "Available to Claim" mobile cards scoped to their warehouse. |

---

## 6. Recommended Bounded Implementation Scope & Acceptance Criteria

**Recommended Phase 1 Scope (`SCAN-01` — Mobile Operator Scan Workspace):**
- **Frontend-First Bounded Slice** at `/scan` (with dedicated mobile sub-views `/scan/receiving`, `/scan/putaway`, `/scan/movements`, `/scan/picking`, `/scan/packing`), **zero database schema or migration changes**, and **zero modifications to closed `WH-01`–`WH-15` business logic**.
- **Supported Input:** Hardware keyboard-wedge RF/Bluetooth scanner + manual barcode/code entry in Phase 1 (with optional `LOC:{whCode}:{locCode}` QR parsing and `WH-03` `/api/v1/products/lookup/barcode` resolution).
- **Role Gating:** Only modules permitted by the user's canonical role (`WH04_RECEIVE_ROLES`, `WH05_EXECUTE_ROLES`, `WH07_EXECUTE_ROLES`, `WH09_EXECUTE_ROLES`, `WH10_EXECUTE_ROLES`) appear in `/scan`.
- **Proposed Acceptance Criteria (`AC-SCAN-01`–`06`):**
  1. `AC-SCAN-01`: Authenticated operators access `/scan` on `360px`–`430px` viewports with zero horizontal overflow and role-filtered workflow tiles.
  2. `AC-SCAN-02`: Barcode/QR scan input resolves `WH-03` product barcodes via `/api/v1/products/lookup/barcode` and `WH-01` location codes/`LOC:` QR payloads accurately.
  3. `AC-SCAN-03`: Receiving (`WH-04`), Putaway (`WH-05`), Movement (`WH-07`), Picking (`WH-09`), and Packing (`WH-10`) tasks can be claimed, started, scanned, and confirmed end-to-end using existing backend endpoints and `idempotencyKey`.
  4. `AC-SCAN-04`: Blind receiving (`WH04_BLIND_ROLES`) and non-self/warehouse-scope rules remain strictly enforced.
  5. `AC-SCAN-05`: Scan mismatches (wrong SKU, wrong location, wrong serial) surface clear inline error feedback without losing task state.
  6. `AC-SCAN-06`: Existing desktop routes (`/inbound`, `/putaway`, `/movements`, `/picking`, `/packing`) remain completely intact.

---

## 7. Dependencies, Risks & Product Owner Decisions Required (`OQ-SCAN-01`–`06`)

| ID | Decision Question | Recommended Option (Option A) | Alternative (Option B) |
|---|---|---|---|
| **`OQ-SCAN-01`** | Which workflows are in Phase 1 Mobile Scan UI? | **Option A:** Receiving (`WH-04`), Putaway (`WH-05`), Movements (`WH-07`), Picking (`WH-09`), Packing (`WH-10`); exclude `WH-06` cycle counts (`WH06_POST_ROLES` restricted). | **Option B:** Subset (e.g., Putaway + Picking only) or include `WH-06` cycle counts. |
| **`OQ-SCAN-02`** | Scanner input mode in Phase 1? | **Option A:** Keyboard-wedge RF/Bluetooth scanner + manual entry first (zero new camera WASM bundle risk); defer camera `zxing` to Phase 2. | **Option B:** Include browser camera scanning (`@zxing/browser` / `zxing-wasm`) in Phase 1. |
| **`OQ-SCAN-03`** | Default landing route for `receiving_operator` and `picking_operator`? | **Option A:** Keep `/inbound` & `/putaway` as default landing and add `/scan` launcher in nav/header (or make `/scan` opt-in). | **Option B:** Redirect `receiving_operator` and `picking_operator` directly to `/scan` on login. |
| **`OQ-SCAN-04`** | Location QR/Barcode resolution strategy? | **Option A:** Client-side `LOC:{whCode}:{locCode}` parser + existing `WH-01` location list query (zero backend changes to closed `WH-01`). | **Option B:** Add a new read-only `GET /api/v1/scan/resolve` endpoint. |
| **`OQ-SCAN-05`** | Packing SKU barcode resolution? | **Option A:** Resolve scanned product barcodes via `WH-03` `GET /api/v1/products/lookup/barcode` before calling `WH-10` `pack-item`. | **Option B:** Keep `skuCode`/`productId` string match only. |
| **`OQ-SCAN-06`** | Offline support in Phase 1? | **Option A:** Online-only with `idempotencyKey` retry on transient network failure. | **Option B:** IndexedDB offline action queue. |
