# WMS Label Management & Printing Audit (`WMS-LABEL01`)

**Audit Date:** 2026-12-02  
**Files Inspected:** `backend/src/modules/label/label.service.ts`, `label.repository.ts`, `label.routes.ts`, `frontend/src/features/labels/LabelsWorkspacePage.tsx`, `backend/test/label.postgres.test.ts`, `frontend/test/LabelsPage.test.tsx`

## 1. Capability Verification Matrix

| Capability | Status | Evidence |
|---|---|---|
| **Barcode Generation (Code128 SVG)** | **Verified** | `generateCode128Svg` in `label.service.ts` |
| **QR Code Generation (SVG)** | **Verified** | `generateQrSvg` in `label.service.ts` |
| **ZPL II Stream & Download** | **Verified** | `generateZplLabel` + `Copy ZPL` & `Download ZPL` in `LabelsWorkspacePage.tsx` |
| **Browser Printing (HTML/PDF)** | **Verified** | `renderLabelHtml` + `window.open` / `printWin.print()` in `LabelsWorkspacePage.tsx` |
| **Templates & Sizes (`2x1`, `4x2`, `4x6`)** | **Verified** | `label_templates` CRUD + default template resolution |
| **Print Job Logging & Audited Reprint** | **Verified** | `label_print_logs` (`isReprint`, `reprintReason` required `400` if missing, `copies`) |
| **Physical Thermal Printer Connectivity** | **Unverified (External Hardware)** | No physical Zebra/network printer connected in test environment |
