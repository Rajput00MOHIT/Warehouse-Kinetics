# WMS Mobile / Scan Application Audit (`@ops/scan-web`)

**Audit Date:** 2026-12-02  
**Scope:** 12 Routes (`scan-web/src/app/App.tsx`), 45 `<Button>` elements, 44 scan/form inputs

---

## 1. Existing Mobile Workflows (12 Routes)

| Route | Component | Backend Integration | Status |
|---|---|---|---|
| `/login` | `LoginPage.tsx` | `/api/v1/auth/login` | Verified (mocked Vitest) |
| `/` | `ScanHubPage.tsx` | Role-filtered workflow launcher | Verified |
| `/receiving` | `ScanReceivingPage.tsx` | `WH-04` blind receiving + barcode scan | Verified |
| `/putaway` | `ScanPutawayPage.tsx` | `WH-05` task claim + bin scan | Verified |
| `/picking` | `ScanPickingPage.tsx` | `WH-09` discrete picking only | **Partial (`P1` for batch/cluster/zone)** |
| `/packing` | `ScanPackingPage.tsx` | `WH-10` pack task verification | Verified |
| `/movements` | `ScanMovementsPage.tsx` | `WH-07` + `WMS-REPLENISH01` execution | Verified |
| `/cycle-counts` | `ScanCycleCountPage.tsx` | `WH-06` blind cycle counting | Verified |
| `/returns` | `ScanReturnsPage.tsx` | `WH-12` mobile RMA intake | Verified |
| `/product-lookup` | `ScanProductLookupPage.tsx` | `WH-03` read-only barcode/packaging lookup | Verified |
| `/location-check` | `ScanLocationCheckPage.tsx` | `R02` capacity & compatibility check | Verified |
| `/inbound-palletize` | `ScanInboundPalletizePage.tsx` | `R03` container palletization | Verified |

## 2. Software Gaps vs. Hardware/Platform Boundaries

- **Software Gaps (`@ops/scan-web`):**
  1. **Batch & Cluster Picking (`P1`):** `ScanPickingPage.tsx` cannot execute `WMS-WAVE01` batch/cluster waves or scan-verify cart `tote_code`.
  2. **Zone Picking & Pick-and-Pass (`P1`):** No mobile zone segment handoff workflow (proposed in `B10-A01`).
  3. **Mobile Short-Pick Exception (`P2`):** `ScanPickingPage.tsx` lacks a direct short-pick/damaged-stock exception button.
  4. **Mobile Dispatch Loading (`P2`):** `WH-11` dispatch LPN loading scan is web-only (`DispatchWorkspacePage`).
- **Hardware / Deferred Boundaries:**
  - Camera barcode scanning (WebRTC/ZXing), Bluetooth/Zebra wedge SDKs, direct ZPL thermal printing, offline IndexedDB store-and-forward (`DM16-03`), and native Android/iOS apps are **DEFERRED / EXTERNAL DEPENDENCY**.
