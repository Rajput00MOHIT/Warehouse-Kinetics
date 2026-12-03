# 13 — Troubleshooting & Verification Guide

## 1. Common Errors & Exact Solutions

| Error Message / HTTP Code | Kahan Aata Hai | Actual Cause | Kaise Fix Karein |
|---|---|---|---|
| `400 VALIDATION_ERROR: Client must have at least one active warehouse allocation before activation.` | `WH-02` Client Activate | Client ko warehouse allot kiye bina `active` karne ki koshish | Pehle `Allocate Warehouse` karein, phir `Activate` karein |
| `400 VALIDATION_ERROR: Contract must contain at least one rate card rule before submission.` | `WH-02` Contract Submit | Khali draft contract submit kiya | Pehle kam se kam 1 `Add Rate Rule` add karein |
| `400 VALIDATION_ERROR: Level type "bin" requires a parent location of type: shelf.` | `WH-01` Add Location | `bin` ko bina `shelf` parent ke create kiya | `aisle -> rack -> shelf -> bin` hierarchy banayein ya `floor_bay` use karein |
| `403 PERMISSION_DENIED` on Approve (Contract / Adjustment / Discrepancy / Billing / RMA Disposition) | `WH-02`, `WH-04`, `WH-06`, `WH-12`, `WH-13` | **Non-self approval rule:** Jis user ne create/submit/count kiya, wahi approve kar raha hai | Doosre authorized user (e.g. `finance@ops.local`, `owner@ops.local`, `supervisor@ops.local`) se login karke approve karein |
| `403 PERMISSION_DENIED` on Warehouse Data | Any module | User ke `user_warehouse_scopes` mein wo warehouse nahi hai | Global user (`admin@ops.local`) use karein ya DB mein `user_warehouse_scopes` add karein |
| `400/409` on Putaway / Pick / Order Allocation | `WH-05`, `WH-08`, `WH-09` | Insufficient available stock, wrong location type, ya task already claimed | `/inventory` mein `available_qty_base` aur location `is_putaway_eligible` / `active` status check karein |
| `System Error: Request validation failed` on `/labels` | `LabelsWorkspacePage` | Non-UUID `warehouseId` (already fixed in `LabelsWorkspacePage.tsx` on 2026-12-02) | Dropdown se valid warehouse (`WH-BLR-01`) select karein |
| Camera Scan Not Working on iPhone/Safari | `scan-web` | Safari `window.BarcodeDetector` support nahi karta | Chrome on Android use karein, ya Bluetooth keyboard-wedge / manual code entry use karein |

---

## 2. Quick Health & Environment Verification Checklist

1. **Backend API Check:** `curl http://localhost:4000/api/v1/health` -> `200 OK` (`database: connected`).
2. **Web App Check:** Browser mein `http://localhost:5173/login` kholein -> `admin@ops.local` / `OpsDev@2026!` se login karein.
3. **Mobile Scan App Check:** `npm run dev:scan` chalayein -> `receiver@ops.local` ya `picker@ops.local` se login karein.
4. **Ledger Integrity Check:** Har completed putaway/pick/adjustment ke baad `/inventory` -> `Balances` aur `Ledger` ka sum match hona chahiye.
5. **Backup Restore Reference:** Agar kabhi training data reset se pehle ka purana data wapas chahiye ho, toh compressed backup `/Users/webkorps/.gemini/antigravity/brain/844bd35b-e767-40da-a354-bff9a5cecb2f/scratch/warehouse_ops_backup_20261202.json.gz` mein safely stored hai.
