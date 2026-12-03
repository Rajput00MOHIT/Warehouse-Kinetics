# 06 — Web Application & Mobile Scan Working Together

Floor operations mein **Web (`@ops/web`)** aur **Mobile Scan (`@ops/scan-web`)** dono ek hi PostgreSQL database aur Backend API (`/api/v1/*`) par real-time kaam karte hain. Koi alag sync server nahi hai — Mobile Scan par button dabate hi Web dashboard par status turant update hota hai.

---

## 1. Web vs Mobile Scan Responsibility Matrix

| Operation | Web Action (`@ops/web`) | Mobile Action (`@ops/scan-web`) | Responsible Role | Result |
|---|---|---|---|---|
| **Receiving (`WH-04`)** | Create Inbound Order, Release to Dock, Check-In, Start Receiving Session, Resolve Discrepancies, Complete GRN | `/receiving`: Open `in_progress` GRN, scan SKU barcode, enter accepted/damaged qty, save count | Manager/Supervisor (Web) + `receiving_operator` (Mobile) | `receipt_lines` recorded -> GRN completed |
| **Inbound Palletize** | `/inbound-operations`: Create containers, QC inspections | `/inbound-palletize`: Enter Warehouse UUID + LPN, add items, close pallet | `receiving_operator` | `inbound_pallets` created & closed |
| **Putaway (`WH-05`)** | `/putaway`: Materialize task from completed GRN, assign operator, resolve exceptions | `/putaway`: Claim/Start task, scan destination bin QR/barcode, confirm placed qty | Supervisor (Web) + `receiving_operator`/`picking_operator` (Mobile) | `WH-06` ledger `putaway_in` + `inventory_balances` updated |
| **Cycle Count (`WH-06`)** | `/inventory`: Create blind/non-blind session, start draft, approve variance | `/cycle-counts`: Start draft, scan location + SKU, submit blind physical count | `inventory_controller` / Supervisor | `cycle_count_lines` counted -> variance approved |
| **Movements & Replenishment (`WH-07`)** | `/movements`, `/replenishment`: Create tasks/policies, evaluate recommendations | `/movements`: Claim/Start, scan source bin -> SKU -> dest bin, execute move/replenish | `inventory_controller` / Operators | `transfer_out` + `transfer_in` posted to `WH-06` |
| **Picking (`WH-09`)** | `/picking`: Materialize pick task or wave, assign picker, resolve exceptions | `/picking`: Claim/Start, scan source bin -> SKU barcode, confirm qty (+ tote for cluster wave) | Supervisor (Web) + `picking_operator` (Mobile) | `pick_out` posted in `WH-06`, task completed |
| **Packing (`WH-10`)** | `/packing`: Materialize pack task, put-wall/cartonization, void package | `/packing`: Claim/Start, create carton, scan SKU to pack, seal carton | `picking_operator` / Supervisor | Sealed `pack_packages` with LPN ready for dispatch |
| **Dispatch (`WH-11`)** | `/dispatch`: Create shipment, assign packages, start loading, verify LPN, confirm dispatch | `/dispatch`: Select shipment, scan LPNs (client-side check), confirm dispatch | Supervisor / `picking_operator` | `shipments.status = 'dispatched'` |
| **Returns (`WH-12`)** | `/returns`: Create RMA, inspect, approve/execute disposition | `/returns`: Select RMA line, scan quarantine loc + SKU, post return intake | Supervisor (Web) + `receiving_operator` (Mobile) | Stock added to `quarantined` in `WH-06` |
| **Lookup & Capacity** | `/products`, `/capacity-environment` | `/product-lookup`, `/location-check` (manual input) | Internal operators | Read-only SKU & bin capacity check |

---

## 2. Mobile Scan Par Barcode Scanning Kaise Kaam Karta Hai?

`scan-web/src/components/ScanInputBar.tsx` 3 tareeke support karta hai:
1. **Hardware Keyboard-Wedge Scanner:** Bluetooth/USB scanner scan karke `Enter` bhejta hai — auto-focused input turant submit hota hai.
2. **Manual Typing:** Floor par sticker kharab ho toh operator code type karke `Enter` / Go daba sakta hai.
3. **Phone Camera (`CameraScanner.tsx`):** `Camera` button dabane par rear camera khulta hai aur browser ka native `window.BarcodeDetector` (`code_128`, `ean_13`, `upc_a`, `qr_code`, etc.) read karta hai.
   - **Important Browser Limit:** Safari/iOS par `BarcodeDetector` supported nahi hota; wahan camera fallback alert dikhata hai aur manual/hardware scanner use karna padta hai. Chrome on Android par camera scanning chalti hai.
   - **Location QR Format:** `LOC:{warehouseCode}:{locationCode}` (e.g. `LOC:WH-BLR-01:PCK-BIN-01`) ya seedha `PCK-BIN-01` dono accept hote hain (`scanParsers.ts`).

---

## 3. Floor Par Error Aaye Toh System Kya Karta Hai?

- **Wrong SKU Scan:** `GET /api/v1/products/lookup/barcode` ya task line check fail hota hai — error banner dikhta hai ki scanned barcode task ke expected product se match nahi karta.
- **Wrong Shelf / Non-Storable Location Scan:** Putaway mein agar aapne `dock` ya `rack` (structural) scan kar diya jahan `isPutawayEligible` / `isLeafStorable` false hai, toh `ScanPutawayPage` error dekar placement block kar dega.
- **Barcode Missing / Unreadable:** Operator Web `/labels` se reprint kar sakta hai ya manual SKU/Location code type kar sakta hai.
- **Quantity Does Not Match:**
  - Receiving mein kam/zyada count karne par `receipt_discrepancies` create hoti hai (supervisor approval required).
  - Picking mein kam stock mile toh **`Report Short/Issue`** (`mobile-exception`) use karein — task `exception_hold` par jaata hai.
- **Task Already Completed / Another Employee Working:** Backend state check aur optimistic locking error (`400` / `409 Conflict`) return karta hai; doosra employee same pending task claim nahi kar sakta jab pehle ne claim kar liya ho.
- **Network Connection Fails (Offline Queue Warning):** `ScanShell` mein ek offline indicator aur sync button (`offlineQueue.ts`) bana hua hai, **lekin** koi bhi scan page abhi `enqueueOfflineMutation` call nahi karta aur `syncQueue()` `x-csrf-token` header nahi bhejta — isliye **current version mein offline scanning supported nahi hai; active Wi-Fi/4G zaroori hai**.
- **Employee Cannot See Assigned Task:** Check karein: (1) Employee ke `user_warehouse_scopes` mein sahi warehouse assigned hai, (2) Task ka status `pending`/`assigned`/`in_progress` hai, (3) Mobile Scan par sahi role logged in hai (note: `ScanCycleCountPage` currently `WH06_POST_ROLES` se gated hai, isliye `receiving_operator`/`picking_operator` ko nahi dikhega).
- **Supervisor Needs to Reassign Work:** Web par `/work` (ya module detail page -> `Assign Operator`) kholkar doosre eligible employee ko assign karein.
