# Mobile-First Operator Scan UI — `SCAN-B01 / SCAN-B02` Proposal & Product Owner Decision Lock

**Initiative:** Mobile-First Operator Scan UI  
**Checkpoints:** `SCAN-B01` (Bounded Implementation Proposal) & `SCAN-B02` (Product Owner Decision Lock)  
**Approval Date:** `2026-11-27`  
**Decision Summary:** `6 LOCKED — PRODUCT OWNER APPROVED`, `0 DEFERRED`, `0 PENDING`  
**Execution Mode:** Proposal & Decision Lock Only (No UI or Application Code Implemented)

---

## 1. Locked Decision Matrix (`OQ-SCAN-01` through `OQ-SCAN-06`)

| Decision ID | Topic | Locked Decision (Product Owner Approved `2026-11-27`) | Deferred to Phase 2+ |
|---|---|---|---|
| **`OQ-SCAN-01`** | **Phase 1 Workflows** | **Receiving (`WH-04`), Putaway (`WH-05`), Picking (`WH-09`), Packing (`WH-10`)** only. | Movements (`WH-07`) and Blind Cycle-Count (`WH-06`) mobile workflows. |
| **`OQ-SCAN-02`** | **Scan Input Mode** | **Hardware keyboard-wedge (RF/Bluetooth HID) + manual entry first** (`Enter`-triggered submission, deterministic auto-focus, pass/error feedback). | Browser camera barcode/QR decoding (`@zxing/browser` / `zxing-wasm`). |
| **`OQ-SCAN-03`** | **Operator Workspace** | **Dedicated `/scan` route** (`/scan` hub + workflow routes `/scan/receiving`, `/scan/putaway`, `/scan/picking`, `/scan/packing`), keeping existing desktop routes (`/inbound`, `/putaway`, `/picking`, `/packing`) and default landing routes intact, with a `/scan` nav/header entry. | Changing default login redirects for `receiving_operator` / `picking_operator`. |
| **`OQ-SCAN-04`** | **Location QR Resolution** | **Client-side `LOC:{warehouseCode}:{locationCode}` parsing** combined with existing `WH-01` location list/search API validation (`wh01Client.ts`). Zero backend changes to `WH-01`. | Dedicated `/api/v1/scan/resolve` backend endpoint. |
| **`OQ-SCAN-05`** | **Packing Barcode Resolution** | **Use existing `WH-03` product barcode lookup** (`GET /api/v1/products/lookup/barcode` via `wh03Client.ts`) to resolve scanned product barcodes to `productId` / `skuCode` before calling `WH-10` `pack-item`. | Inline `PackTaskDetailPage.tsx` refactor (preserved untouched). |
| **`OQ-SCAN-06`** | **Offline Behavior** | **Online-first with idempotent retry** reusing existing `idempotencyKey` support on `WH-04`, `WH-05`, `WH-09`, and `WH-10` mutations. | IndexedDB offline action queue. |

---

## 2. Bounded Phase 1 Implementation Proposal (`SCAN-E01`)

Because `OQ-SCAN-01`–`06` require **zero database migrations, zero contract changes, and zero backend API changes**, the implementation phase proceeds directly to **`SCAN-E01` — Mobile-First Operator Scan Workspace (`/scan`)** inside `frontend/` (`@ops/web`):

### 2.1 Routes & Role Access
- **`/scan`** (`ScanHubPage.tsx`): Mobile-first workflow launcher showing only workflows permitted by the authenticated user's role:
  - **Receiving (`WH-04`)** → `/scan/receiving` (`WH04_RECEIVE_ROLES`)
  - **Putaway (`WH-05`)** → `/scan/putaway` (`WH05_EXECUTE_ROLES`)
  - **Picking (`WH-09`)** → `/scan/picking` (`WH09_EXECUTE_ROLES`)
  - **Packing (`WH-10`)** → `/scan/packing` (`WH10_EXECUTE_ROLES`)
- **Route Guard:** `SCAN_ROUTE_ROLES` = deduplicated union of `WH04_RECEIVE_ROLES`, `WH05_EXECUTE_ROLES`, `WH09_EXECUTE_ROLES`, and `WH10_EXECUTE_ROLES` (excludes `viewer` and `finance_manager`).
- **Navigation Entry:** Add `Operator Scan Mode` (`/scan`) in `AppShell.tsx` gated by `SCAN_ROUTE_ROLES`, leaving all existing desktop routes untouched.

### 2.2 Shared Scan Utilities (`frontend/src/features/scan/`)
1. **`scanParsers.ts`:**
   - Parses `LOC:{warehouseCode}:{locationCode}` QR payloads into `{ warehouseCode, locationCode }` (falling back to raw `locationCode` / `barcodeValue` when plain code is scanned).
   - Resolves scanned product barcodes via `lookupBarcode()` (`wh03Client.ts`) with exact error messages for unknown or ambiguous barcodes.
2. **`ScanInputBar.tsx`:**
   - Touch-friendly (`>=48px` height), auto-focused `<input>` supporting hardware keyboard-wedge `Enter` submit, manual tap submit, clear/reset button, and inline pass/error status banner.
3. **Guided Step-by-Step Workflow Views (`360px`–`430px` single-column, sticky bottom CTA):**
   - **Receiving (`/scan/receiving`):** Select/scan active receipt (`in_progress`) → scan product barcode (`WH-03` lookup) → enter accepted/damaged qty + batch/serial/expiry if tracked → `POST /api/v1/receipts/:id/lines` (`WH-04` blind-receiving rules preserved).
   - **Putaway (`/scan/putaway`):** Claim/start task (`WH-05`) → scan destination location (`LOC:` parser + `WH-01` lookup) → scan/confirm SKU & qty → `POST /api/v1/putaway/tasks/:id/placements` with `idempotencyKey`.
   - **Picking (`/scan/picking`):** Claim/start pick task (`WH-09`) → scan source location (`LOC:` parser + `WH-01` lookup) → scan SKU barcode / serial (`WH-03` lookup) & confirm picked qty → `POST /api/v1/picking/tasks/:id/confirm-pick` with `idempotencyKey`.
   - **Packing (`/scan/packing`):** Claim/start pack task (`WH-10`) → select/create carton → scan SKU barcode (`WH-03` lookup) & confirm qty → `POST /api/v1/packing/tasks/:id/pack-item` with `idempotencyKey`, plus seal package action.

---

## 3. Affected Files, Modules & Existing API Dependencies

### Files to Create / Modify in `SCAN-E01` (Frontend Only)
- **New:** `frontend/src/features/scan/scanParsers.ts`
- **New:** `frontend/src/features/scan/ScanInputBar.tsx`
- **New:** `frontend/src/features/scan/ScanHubPage.tsx`
- **New:** `frontend/src/features/scan/ScanReceivingPage.tsx`
- **New:** `frontend/src/features/scan/ScanPutawayPage.tsx`
- **New:** `frontend/src/features/scan/ScanPickingPage.tsx`
- **New:** `frontend/src/features/scan/ScanPackingPage.tsx`
- **New:** `frontend/test/ScanWorkspace.test.tsx`
- **Modified:** `frontend/src/app/App.tsx` (register `/scan` routes with `ProtectedRoute`)
- **Modified:** `frontend/src/layouts/AppShell.tsx` (add `/scan` nav item gated by `SCAN_ROUTE_ROLES`)

### Unmodified Dependencies Reused
- **Contracts:** `packages/contracts/src/common/roles.ts` (`WH04_RECEIVE_ROLES`, `WH05_EXECUTE_ROLES`, `WH09_EXECUTE_ROLES`, `WH10_EXECUTE_ROLES`, `WH04_BLIND_ROLES`)
- **Existing Frontend Clients:** `frontend/src/services/wh01Client.ts`, `wh03Client.ts`, `wh04Client.ts`, `wh05Client.ts`, `wh09Client.ts`, `wh10Client.ts`
- **Backend / Schema:** **Zero backend files, contracts, or migrations modified.** Closed modules `WH-01`–`WH-15` remain untouched.

---

## 4. Acceptance Criteria & Verification Plan

### Acceptance Criteria (`AC-SCAN-01`–`06`)
1. **`AC-SCAN-01` (Mobile Layout & Role Gating):** `/scan` renders cleanly on `360px`–`430px` viewports with `>=44px` touch targets, zero horizontal overflow, and role-filtered workflow cards (`receiving_operator` sees Receiving & Putaway; `picking_operator` sees Putaway, Picking & Packing; `viewer`/`finance_manager` denied).
2. **`AC-SCAN-02` (Barcode & `LOC:` QR Parsing):** `scanParsers.ts` extracts `warehouseCode`/`locationCode` from `LOC:{whCode}:{locCode}` QR payloads, validates against `WH-01` locations, and resolves product barcodes via `WH-03` `lookupBarcode()`.
3. **`AC-SCAN-03` (4-Workflow Scan Execution):** Operators can execute Receiving (`WH-04`), Putaway (`WH-05`), Picking (`WH-09`), and Packing (`WH-10`) scan steps end-to-end with `Enter`-triggered scan input and `idempotencyKey` retry safety.
4. **`AC-SCAN-04` (RBAC & Blind Receiving Preservation):** `WH04_BLIND_ROLES` expected-quantity hiding and warehouse-scope boundaries remain enforced.
5. **`AC-SCAN-05` (Scan Mismatch Handling):** Wrong location, unknown barcode, or mismatched SKU surfaces inline error feedback without losing active task context.
6. **`AC-SCAN-06` (Zero Desktop Regression):** All existing desktop routes and tests (`@ops/web`) remain intact and passing.

### Verification Plan for `SCAN-E01`
- `npm test --workspace=@ops/web -- --no-file-parallelism` (including new `ScanWorkspace.test.tsx` + all existing `@ops/web` tests)
- `npm run typecheck --workspace=@ops/web`
- `npm run build --workspace=@ops/web`
- `npm run lint`

---

## 5. Exact Next Implementation Checkpoint

- **Next Checkpoint:** **`SCAN-E01` — Mobile-First Operator Scan Workspace (`/scan`)** *(not started; awaiting explicit Product Owner authorization)*.
