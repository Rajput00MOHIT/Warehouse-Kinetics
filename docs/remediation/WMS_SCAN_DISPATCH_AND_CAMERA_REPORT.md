# WMS Scan Dispatch, Cycle Count & Camera Report (`GAP-08`, `GAP-09`, `GAP-13`)

- **`GAP-08` (Mobile Dispatch LPN Verification):**
  - `scan-web/src/services/scanApi.ts`: Added `startLoadingShipment`, `verifyShipmentLpn` (`POST /api/v1/dispatch/shipments/:shipmentId/verify-lpn`), and fixed `confirmDispatch` endpoint from `/confirm-dispatch` to `/confirm`.
  - `scan-web/src/features/dispatch/ScanDispatchPage.tsx`: Replaced client-only array push with server-side LPN verification and added `showBack` on `ScanShell`.
- **`GAP-09` (Cycle Count Role Gate):**
  - `scan-web/src/app/App.tsx` & `ScanHubPage.tsx`: Updated `/cycle-counts` route and hub tile from `WH06_POST_ROLES` to `WH06_COUNT_ROLES` (matching backend `wh06.routes.ts`).
- **`GAP-13` (Cross-Browser Camera Barcode Scanning):**
  - `scan-web/src/components/CameraScanner.tsx`: Added `@zxing/browser` `BrowserMultiFormatReader` fallback when `window.BarcodeDetector` is unavailable (Safari/Firefox/iOS), plus flashlight (`torch`) toggle.
  - Added `<ScanInputBar>` + `showBack` to `ScanInboundPalletizePage.tsx`, `ScanProductLookupPage.tsx`, and `ScanLocationCheckPage.tsx`.
  - **Hardware Note:** Physical iOS/Android camera hardware verification remains pending.
