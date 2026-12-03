# 08 — Practical Data-Entry Workbook (16 Hands-On Exercises)

Is workbook ko **Exercise 1 se Exercise 16 tak** sequence mein execute karein. Har exercise ke liye training environment (`WH-BLR-01`, password `OpsDev@2026!`) ready hai.

---

### Exercise 1: Initial Admin Access & Permissions Verify Karein
- **Prerequisites:** Backend (`4000`) aur Frontend (`5173`) chal rahe hon.
- **Login as:** `admin@ops.local` / `OpsDev@2026!`
- **Navigation:** `/dashboard` -> Sidebar check karein.
- **Pass Criteria:** Sabhi 5 nav groups dikhein, koi error banner na aaye.

### Exercise 2: Employee Onboarding & Role Boundaries Test Karein
- **Prerequisites:** Exercise 1 pass.
- **Action:**
  1. `admin@ops.local` se `/portal` -> **`Manage Portal Users`** kholein -> check karein `client@trn.local` (`TRN-CLIENT-01`, `admin`) listed hai.
  2. Logout karke `viewer@ops.local` se login karein -> `/warehouses` kholein (`Create Warehouse` button nahi dikhega).
  3. `client@trn.local` se login karein -> seedha `/portal` khulega; URL mein `/inventory` type karne par `Access denied` dikhega.
- **Pass Criteria:** Har role ko sirf uski permitted screens/buttons dikhti hain.

### Exercise 3: Client Onboarding Verify / Create Karein
- **Login as:** `admin@ops.local` -> `/clients`
- **Action:** `TRN-CLIENT-01` ("Training Retail Pvt Ltd", `active`) kholein aur verify karein ki Contact (`Aarav Sharma`) aur Warehouse Allocation (`WH-BLR-01`) active hain. *(Optional: Second client `TRN-CLIENT-02` banakar `Create -> Contact -> Allocate -> Activate` flow khud test karein.)*
- **Pass Criteria:** Client status `active` aur allocation `shared_allowed` dikhe.

### Exercise 4: Contract & Rate Card Lifecycle Verify Karein
- **Login as:** `finance@ops.local` -> `/clients` -> `TRN-CLIENT-01`
- **Action:** `TRN-CON-01` verify karein (`status = active`, 7 rate rules).
- **Pass Criteria:** `storage_daily_unit`, `inbound_receiving`, `putaway`, `picking`, `packing_carton`, `dispatch_order`, `return_intake` rules visible hon.

### Exercise 5: Warehouse & Minimum Locations Verify Karein
- **Login as:** `admin@ops.local` -> `/warehouses` -> `WH-BLR-01`
- **Action:** Zone `TRN-AMB` aur 8 locations (`RCV-DOCK-01`, `STG-RACK-01`, `TRN-A01 -> TRN-R01 -> TRN-S01 -> PCK-BIN-01`, `QRN-ZONE-01`, `DSP-DOCK-01`) verify karein.
- **Pass Criteria:** Sabhi locations `active` status mein dikhein.

### Exercise 6: Product, UOM & Barcode Verify Karein
- **Login as:** `inventory@ops.local` -> `/products`
- **Action:** `TRN-SKU-001` ("Training Ceramic Mug 350ml") kholein -> `Barcodes` tab mein `8901234567890` (`EAN13`) aur `Packaging & UOMs` tab mein `unit` verify karein.
- **Pass Criteria:** Product status `active`.

### Exercise 7: Inbound Receiving (`WH-04`)
- **Login as:** `manager@ops.local` -> `/inbound`
- **Action:**
  1. **`Create Inbound Order`**: `Warehouse`: `WH-BLR-01`, `Client`: `TRN-CLIENT-01`, `Reference Type`: `PO`, `Reference Number`: `PO-TRN-1001` -> **`Create Draft`**.
  2. **`Add Line`**: `TRN-SKU-001`, `unit`, Qty `50` -> **`Add Line`**.
  3. **`Release to Dock`** -> **`Check In Delivery`** (`BlueDart`, `KA01TR1234`) -> **`Start Receiving Session`** (`RCV-DOCK-01`, `QRN-ZONE-01`).
  4. Ab `receiver@ops.local` se Mobile Scan `/receiving` kholein -> GRN open -> `8901234567890` scan -> `Accepted Qty: 50` -> **`Save Count`**.
  5. Web par `/inbound/receipts/:receiptId` kholkar **`Complete GRN`** -> **`Issue Immutable GRN`**.
- **Pass Criteria:** GRN status `completed`, Inbound Order status `completed`.

### Exercise 8: Putaway (`WH-05`)
- **Prerequisites:** Exercise 7 pass.
- **Action:**
  1. `supervisor@ops.local` se Web `/putaway` -> **`Awaiting Putaway`** tab -> **`Materialize Task`** (Planned: `PCK-BIN-01`).
  2. `receiver@ops.local` se Mobile Scan `/putaway` -> Task **`Claim`** & **`Start`** -> Scan `PCK-BIN-01` -> Qty `50` -> **`Submit Placement`**.
- **Pass Criteria:** Putaway task status `completed`, `WH-06 Posting Confirmed`.

### Exercise 9: Inventory Verification (`WH-06`)
- **Prerequisites:** Exercise 8 pass.
- **Login as:** `inventory@ops.local` -> `/inventory`
- **Action:** `Balances` tab mein `TRN-SKU-001` at `PCK-BIN-01` (`Available: 50`) aur `Ledger` tab mein `putaway_in (+50)` verify karein.
- **Pass Criteria:** `Available = 50`, `Reserved = 0`, Ledger sum = `50`.

### Exercise 10: Outbound Order & Allocation (`WH-08`)
- **Prerequisites:** Exercise 9 pass (`Available >= 10`).
- **Login as:** `manager@ops.local` -> `/orders`
- **Action:** **`Create Order`** (`WH-BLR-01`, `TRN-CLIENT-01`, Ref `SO-TRN-2001`, Line `TRN-SKU-001` Qty `10`) -> **`Confirm Order`** -> **`Allocate Stock`** -> **`Release to Picking`**.
- **Pass Criteria:** Order status `released_to_picking`; `/inventory` par `Available: 40`, `Reserved: 10`.

### Exercise 11: Picking via Mobile Scan (`WH-09`)
- **Prerequisites:** Exercise 10 pass.
- **Action:**
  1. `supervisor@ops.local` se Web `/picking` -> **`Materialize Pick Task`** (`SO-TRN-2001`) -> **`Assign Operator`** (`picker@ops.local`).
  2. `picker@ops.local` se Mobile Scan `/picking` -> **`Start`** -> Scan `PCK-BIN-01` -> Scan `8901234567890` -> Qty `10` -> Confirm.
- **Pass Criteria:** Pick task `completed`; `/inventory` par `Available: 40`, `Reserved: 0`, Ledger mein `pick_out (-10)`.

### Exercise 12: Packing & Label Generation (`WH-10` & `label`)
- **Prerequisites:** Exercise 11 pass.
- **Login as:** `picker@ops.local`
- **Action:**
  1. Web `/packing` -> **`Materialize Pack Task`** (Order UUID copy karein) -> Mobile Scan `/packing` -> **`Claim`** & **`Start`** -> **`Create Package`** -> Scan `8901234567890`, Qty `10` -> **`Seal Package`** -> **`Complete Packing`**.
  2. Web `/labels` -> `Target Entity Type`: `package`, LPN daalein, `4x6`, `svg` -> **`Preview Label`** & **`Print Label`**.
- **Pass Criteria:** Pack task `packed`, Package `sealed`, `label_print_logs` mein entry dikhe.

### Exercise 13: Dispatch (`WH-11`)
- **Prerequisites:** Exercise 12 pass.
- **Login as:** `supervisor@ops.local` (or `picker@ops.local`) -> `/dispatch`
- **Action:** **`Create Shipment`** (`SO-TRN-2001`, `DSP-DOCK-01`, Consignee `Rohan Verma`, `MG Road Bengaluru`) -> **`Assign Packages`** (sealed package UUID) -> **`Start Loading`** -> **`Verify LPN`** -> **`Confirm Dispatch`**.
- **Pass Criteria:** Shipment status `dispatched`.

### Exercise 14: Returns (`WH-12`)
- **Prerequisites:** Exercise 13 pass.
- **Action:**
  1. `supervisor@ops.local` se `/returns` -> **`Create RMA`** (`WH-BLR-01`, `TRN-CLIENT-01`, `Customer Return`, Order `SO-TRN-2001`, `TRN-SKU-001` Qty `2`).
  2. `receiver@ops.local` se Mobile Scan `/returns` -> Location `QRN-ZONE-01`, SKU `8901234567890`, Qty `2` -> Confirm.
  3. `inventory@ops.local` se Web `/returns/rmas/:rmaId` -> **`Inspect`** (`Grade A`) -> `supervisor@ops.local` se **`Disposition`** (`Restock to Available` -> `PCK-BIN-01`).
- **Pass Criteria:** RMA `dispositioned`, `/inventory` mein `PCK-BIN-01` `Available` `40 -> 42` ho gaya!

### Exercise 15: Billing (`WH-13`)
- **Prerequisites:** Exercises 7–14 pass.
- **Action:**
  1. `finance@ops.local` se `/billing` -> **`Capture Storage Snapshot`** (`WH-BLR-01`, `TRN-CLIENT-01`, Today UTC date).
  2. **`Prepare Billing Run`** (`WH-BLR-01`, `TRN-CLIENT-01`, month start to tomorrow UTC ISO).
  3. `owner@ops.local` se **`Approve`** -> **`Finalize`**.
  4. `client@trn.local` se `/portal` -> `Billing Statements` tab -> **`Download PDF`**.
- **Pass Criteria:** Statement `finalized` aur PDF download ho.

### Exercise 16: Reporting (`WH-14`)
- **Login as:** `finance@ops.local` & `viewer@ops.local` -> `/reports`
- **Action:** `Operational Summary`, `Inventory Health` (`42` units), aur `Financial Summary` check karein.
- **Pass Criteria:** Sabhi completed operations aur finalized billing figures dashboard par reflect hon.
