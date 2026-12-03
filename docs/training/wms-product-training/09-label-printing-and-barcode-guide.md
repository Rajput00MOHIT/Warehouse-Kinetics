# 09 — Label Printing & Barcode Guide

## 1. Current Printing Architecture (Software-Only Reality)

`Labels & Printing Management` (`/labels`, `backend/src/modules/label/`) ek **software-based label generation aur audit logging system** hai. Ismein aur physical printer ke beech farq samajhna zaroori hai:
- **Implemented (Software):**
  - `CODE128` SVG barcode, `QR` SVG code, **ZPL II** (`zplPayload` text), aur **HTML** (`htmlPayload` with `@media print`) generate hota hai.
  - Har `Print Label` aur `Reprint` action PostgreSQL table `label_print_logs` mein audit record save karta hai.
  - HTML format select karne par browser ka `window.print()` dialog khulta hai (jahan se aap OS-connected printer ya "Save as PDF" choose kar sakte hain).
  - ZPL format mein aap `Copy ZPL` ya `Download ZPL` (`.zpl` file) kar sakte hain.
- **Not Implemented (Hardware Spooler):**
  - Backend mein **koi direct physical printer network integration (TCP port 9100, IPP, CUPS, ya Zebra Print Server) nahi hai**. `printerName` sirf ek audit string ke roop mein log hota hai.

---

## 2. Supported Labels, Sizes & Formats

| Setting | Options |
|---|---|
| **Target Entity Types** | `location` (Bin / Rack), `product` (SKU), `package` (Shipping Carton / LPN), `equipment` (Asset Tag), `gate_pass` (Gate Entry Pass) |
| **Physical Sizes** | `4x6` (4" x 6" Shipping / Gate), `4x2` (4" x 2" Standard Bin / SKU / Asset), `2x1` (2" x 1" Compact Shelf) |
| **Output Formats** | `svg` (Vector SVG screen preview), `zpl` (ZPL II for Zebra thermal printers), `html` (Browser `@media print` / PDF) |
| **Copies** | `1` to `99` (`50` max on Reprint) |

---

## 3. Role Permissions for Labels

- **View / Preview / Print / Reprint (`LABEL_EXECUTE_ROLES`):** `warehouse_admin`, `warehouse_manager`, `warehouse_owner`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`.
- **Create / Edit Templates (`LABEL_MANAGE_ROLES`):** `warehouse_admin`, `warehouse_manager`, `warehouse_owner`, `operations_supervisor`.
- **Read-Only (`viewer`):** Sirf `/labels` dekh sakta hai; `Add Template`, `Print Label`, aur `Reprint` buttons disabled/hidden rehte hain.

---

## 4. Templates & Audit Reprinting

- **Pre-seeded Templates:** Migration `0024_labels_printing_management.sql` mein **12 default `label_templates`** pre-seeded hain.
- **Reprinting:** `Print & Reprint History` tab mein kisi bhi purane print log par **`Reprint`** click karke mandatory `Reprint Reason` (`damaged_label`, `scuffed_barcode`, `printer_jam`, `packaging_change`, `lost_label`, `quality_reinspection`, `other`) ke saath dubara print log kar sakte hain.
- **Note on Carrier Labels:** `WH-11` / `carrier` (`ShiprocketAdapter`) aur `reverse` module alag se shipping/reverse AWB labels (`/api/v1/carriers/bookings/:bookingId/label`) generate karte hain (sandbox mode mein SVG label, live mode mein Shiprocket PDF URL).
