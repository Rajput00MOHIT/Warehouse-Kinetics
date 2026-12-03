# 05 — Complete End-to-End Practical Warehouse Workflow

Yeh guide aapko **zero se lekar billing aur reporting tak** poora WMS operation practical steps mein sikhata hai. Har step actual UI screens, buttons, form fields, aur PostgreSQL tables par based hai.

---

## A. Business & Warehouse Setup (Master Data)

> **Note:** Training environment mein `WH-BLR-01`, `TRN-CLIENT-01`, `TRN-CON-01`, aur `TRN-SKU-001` already bane hue hain. Agar aap naya setup kar rahe hain (ya `08-practical-data-entry-workbook.md` mein second set bana rahe hain), toh yeh exact steps follow karein.

### STEP 01 — Warehouse, Zone & Locations Setup (`WH-01`)

**Purpose:** Warehouse ka physical structure (docks, storage racks, picking bins, quarantine) banana jahan maal rakha aur nikala jayega.  
**Login as:** `warehouse_admin` (`admin@ops.local`) or `warehouse_manager` (`manager@ops.local`)  
**Open:** `Warehouse & Location Management` (`/warehouses`) -> Click warehouse (`WH-BLR-01`) to open `/warehouses/:warehouseId`

1. **Create Warehouse** (agar naya banana ho): Click **`Create Warehouse`**
   | Field | Example Value | Explanation | Required? |
   |---|---|---|---|
   | `Warehouse Code` | `WH-BLR-01` | Unique uppercase code | Yes |
   | `Warehouse Name` | `Bengaluru Peenya 3PL Hub` | Display name | Yes |
   | `Warehouse Type` | `3pl_multi_client` | Dropdown (`3PL Multi-Client`, `Fulfilment Centre`, etc.) | Yes |
   | `Timezone` | `Asia/Kolkata` | Warehouse local timezone (cutoff rules isi par chalte hain) | Yes |
   | `Working Days` | `Mon`–`Sat` | Checkboxes | Yes |
   | `Shift Start (24h)` / `Shift End (24h)` | `09:00` / `18:00` | Default shift window | No |
   | `Address Line 1`, `City`, `State`, `Postal Code` | `Plot 42...`, `Bengaluru`, `Karnataka`, `560058` | Physical address | Yes |
   | `Dock Count` | `6` | Number of dock doors | No |
   | `Activate immediately` | `true` | Switch (`active` vs `draft`) | No |

2. **Create Zone**: Warehouse detail page par click **`Add Zone`**
   | Field | Example Value | Explanation | Required? |
   |---|---|---|---|
   | `Zone Code` | `TRN-AMB` | Unique uppercase zone code | Yes |
   | `Zone Name` | `Training Ambient Zone` | Zone label | Yes |
   | `Environment` | `ambient` | `ambient`, `chilled`, `frozen`, `climate_controlled` | Yes |
   | `Hazard Class` | `non_hazardous` | `non_hazardous`, `flammable`, `corrosive`, `fragile`, `high_value` | Yes |
   | `Client Ownership Mode` | `shared` | `shared` (multi-client) ya `dedicated` (single client) | Yes |

3. **Create Locations**: Click **`Add Location`** (minimum 5 operational types chahiye):
   - `RCV-DOCK-01` (`Hierarchy Level Type`: `dock`, `Operational Type`: `receiving`)
   - `STG-RACK-01` (`floor_bay`, `storage`, `Max Weight`: `500`, `Max Cartons`: `50`)
   - `TRN-A01` (`aisle`, `storage`) -> `TRN-R01` (`rack`, parent `TRN-A01`) -> `TRN-S01` (`shelf`, parent `TRN-R01`) -> `PCK-BIN-01` (`bin`, `picking`, parent `TRN-S01`)
   - `QRN-ZONE-01` (`floor_bay`, `quarantine`)
   - `DSP-DOCK-01` (`dock`, `dispatch`)

**Expected Result & DB Impact:** `warehouses`, `zones`, `locations`, `audit_logs` mein active records save hote hain.  
**Common Errors:** Agar aap `bin` banate waqt `Parent Location` mein `shelf` select nahi karenge, toh backend `400 VALIDATION_ERROR: Level type "bin" requires a parent location of type: shelf` dega.  
**Learning Checkpoint:** Warehouse + Zone + Locations ke bina koi bhi client allocation, receiving, ya putaway nahi ho sakta.

---

### STEP 02 — Client Onboarding, Allocation & Contract Approval (`WH-02`)

**Purpose:** 3PL Client register karna, usko warehouse allot karna, aur billing rate card approve karna.  
**Login as:** `warehouse_admin` (`admin@ops.local`) -> Approval ke liye `finance_manager` (`finance@ops.local`)  
**Open:** `Client & Contract Management` (`/clients`)

1. **Create Client:** Click **`Create Client`** -> Fill `Client Code` (`TRN-CLIENT-01`), `Display Name` (`Training Retail Pvt Ltd`), `Legal Entity Name`, `Tax Country` (`IN`), `Currency` (`INR`), `Tax ID Type` (`IN_GSTIN`), `Tax Identifier`, `Billing Email`, `Billing Address` -> Click **`Create Client`** (`status = onboarding`).
2. **Add Contact & Allocation:** Client detail page (`/clients/:clientId`) par:
   - Click **`Add Contact`** (`Name`, `Role`: `operations`/`billing`/`admin`, `Email`, `Phone`).
   - Click **`Allocate Warehouse`** (`Warehouse`: `WH-BLR-01`, `Ownership Rule`: `shared_allowed`).
   - Ab header/row action se **`Activate`** click karein -> **`Confirm`**. *(Allocation ke bina activation fail hota hai!)*
3. **Create & Approve Contract:**
   - Click **`New Contract`** (`Allocated Warehouse`: `WH-BLR-01`, `Contract Number`: `TRN-CON-01`, `Effective Date`, `Billing Frequency`: `monthly`, `Initial Storage Activity`: `storage_daily_unit`, `Rate`: `1.5`) -> **`Create Draft`**.
   - Row action **`Add Rate Rule`** se handling/packaging rules (`inbound_receiving`, `putaway`, `picking`, `packing_carton`, `dispatch_order`, `return_intake`) add karein.
   - Click **`Submit for Approval`** (`status = pending_approval`).
   - **Ab `finance@ops.local` se login karein** -> `/clients/:clientId` par **`Approve & Activate`** click karein (`status = active`). *(Creator khud approve nahi kar sakta — non-self rule!)*

**DB Impact:** `clients`, `client_contacts`, `client_warehouse_allocations`, `client_contracts`, `rate_card_rules`, `audit_logs`.

---

### STEP 03 — Product / SKU, UOM & Barcode Setup (`WH-03`)

**Purpose:** Client ke liye SKU register karna taaki receiving, inventory, scanning aur picking chal sake.  
**Login as:** `inventory_controller` (`inventory@ops.local`) or `warehouse_admin`  
**Open:** `Product & Master Data` (`/products`)  
**Click:** **`Create Product`**

| Field | Example Value | Explanation | Required? |
|---|---|---|---|
| `Client` | `TRN-CLIENT-01` | Non-offboarded client | Yes |
| `SKU Code` | `TRN-SKU-001` | Uppercase unique SKU | Yes |
| `Product Name` | `Training Ceramic Mug 350ml` | Item description | Yes |
| `Initial Status` | `active` | `draft` ya `active` | Yes |
| `Base UOM` | `unit` | `unit`, `kg`, `litre` | Yes |
| `Picking Rule` | `FIFO` | `FIFO`, `FEFO`, `LIFO` | Yes |
| `Environment Type` | `ambient` | Zone environment se match hona chahiye | Yes |
| `Hazard / Handling Class` | `non_hazardous` | Handling rule | Yes |
| `Primary Barcode` | `8901234567890` | Scanner se scan hone wala barcode | No (Recommended) |
| `Barcode Type` | `EAN13` | `EAN13`, `UPC`, `GTIN14`, `CODE128`, `INTERNAL` | Yes (if barcode entered) |

**DB Impact:** `products`, `product_uoms` (base UOM auto-created), `product_barcodes`.

---

## B. Inbound & Receiving (`WH-04`)

```mermaid
flowchart LR
  D["Draft Inbound Order"] -->|Add Line + Release to Dock| E["Expected"]
  E -->|Check In Delivery| A["Arrived"]
  A -->|Start Receiving Session| R["Receiving (GRN In Progress)"]
  R -->|Scan & Record Lines| C["Complete GRN (Immutable)"]
  C -->|Auto Awaiting Putaway| P["WH-05 Putaway Task"]
```

### STEP 04 — Create & Release Inbound Order (`WH-04`)

**Purpose:** Warehouse ko batana ki client ka kaunsa maal aur kitni quantity aane wali hai (ASN/PO).  
**Login as:** `warehouse_manager` (`manager@ops.local`) or `operations_supervisor` (`supervisor@ops.local`)  
**Open:** `Inbound & Receiving` (`/inbound`)  
**Click:** **`Create Inbound Order`**

| Field | Example Value | Explanation | Required? |
|---|---|---|---|
| `Warehouse` | `WH-BLR-01` | Target warehouse | Yes |
| `Client` | `TRN-CLIENT-01` | Client jiska maal aa raha hai | Yes |
| `Reference Type` | `Purchase Order (PO)` | `PO`, `ASN`, `Transfer`, `Manual` | Yes |
| `Reference Number` | `PO-TRN-1001` | Client PO/ASN number | Yes |
| `Supplier Name` | `Ceramic Makers India` | Vendor name | No |
| `Expected Arrival` | Today + 1h | Scheduled arrival | No |

**Save/Submit:** **`Create Draft`** (`status = draft`).  
Ab Inbound Detail page (`/inbound/:inboundId`) par:
1. Click **`Add Line`** -> `Active Product`: `TRN-SKU-001`, `Expected UOM`: `unit`, `Expected Quantity`: `50` -> **`Add Line`**.
2. Click **`Release to Dock`** -> **`Release`** (`status = expected`).
3. Truck gate/dock par aane par click **`Check In Delivery`** -> `Carrier Name`: `BlueDart Freight`, `Vehicle Number`: `KA01TR1234` -> **`Confirm Check-In`** (`status = arrived`).
4. Click **`Start Receiving Session`** -> `Receiving Location`: `RCV-DOCK-01`, `Quarantine Location`: `QRN-ZONE-01` -> **`Start Session`**. Isse ek **GRN (`receipt`)** create hota hai (`status = in_progress`).

**Next Responsible Employee:** `receiving_operator` (`receiver@ops.local`).

### STEP 05 — Physical Receiving & Complete GRN (`WH-04`)

**Login as:** `receiving_operator` (`receiver@ops.local`)  
**Open:** Mobile Scan `/receiving` (ya Web `/inbound/receipts/:receiptId`)  
**Action:**
- Mobile Scan par `in_progress` GRN open karein -> Barcode `8901234567890` scan karein -> `Accepted Quantity`: `50` (`Damaged`: `0`, `Rejected`: `0`) -> **`Save Count`**. *(Agar counted qty expected se kam/zyada ho ya damaged > 0 ho, toh `receipt_discrepancies` create hoti hai aur supervisor/manager ko non-self approval dena padta hai.)*
- Sab lines count hone ke baad Web (`/inbound/receipts/:receiptId`) par **`Complete GRN`** -> **`Issue Immutable GRN`** click karein.

**Database Impact:** `receipts.status = 'completed'` (immutable trigger locks it), `inbound_orders.status = 'completed'`, `receipt_lines` ready for putaway (`WH-05`), aur `WH-13` `billable_events` mein `inbound_receiving` charge generate ho sakta hai.  
**Learning Checkpoint:** GRN complete hone par stock **abhi `inventory_balances` mein `available` nahi hua hai** — jab tak **Putaway (`WH-05`)** nahi hota, stock staging/receiving mein hi mana jaata hai!

---

## C. Putaway & Storage (`WH-05`)

### STEP 06 — Materialize & Complete Putaway (`WH-05`)

**Purpose:** Receiving dock (`RCV-DOCK-01`) se maal utha kar storage location (`STG-RACK-01` ya `PCK-BIN-01`) mein rakhna aur `WH-06` inventory ledger mein stock credit karna.  
**Login as:** `operations_supervisor` (`supervisor@ops.local`) -> phir `receiving_operator` (`receiver@ops.local`)  
**Open:** `Putaway & Storage` (`/putaway`)

1. **Supervisor (`supervisor@ops.local`):** Tab **`Awaiting Putaway`** kholein -> GRN row par **`Materialize Task`** click karein -> `Planned Destination`: `PCK-BIN-01` (ya `STG-RACK-01`), `Priority`: `Normal` -> **`Create Putaway Task`**.
2. **Operator (`receiver@ops.local`):** Mobile Scan `/putaway` kholein -> Task par **`Claim`** & **`Start`** karein -> Destination bin `PCK-BIN-01` scan karein -> `Placed Quantity`: `50` -> **`Submit Placement`**.

**Database Impact:** `putaway_tasks.status = 'completed'`, `putaway_placements` created, aur **`WH-06` automatically `inventory_ledger_entries` (`putaway_in`, `+50`) aur `inventory_balances` (`available_qty_base = 50` at `PCK-BIN-01`) update karta hai!**

---

## D. Inventory Control (`WH-06`)

```mermaid
flowchart LR
  P["Putaway Placement (+50)"] --> L["inventory_ledger_entries (Immutable)"]
  L --> B["inventory_balances (Available: 50)"]
  B -->|Order Allocate| R["Reserved: 10, Available: 40"]
  B -->|State Transfer / Damage| Q["Quarantined / Blocked / Damaged"]
  B -->|Cycle Count Variance + Approve| A["Adjustment Posting (+/-)"]
```

### STEP 07 — Verify Stock, State Transfers, Adjustments & Cycle Counts (`WH-06`)

**Login as:** `inventory_controller` (`inventory@ops.local`)  
**Open:** `Inventory Control` (`/inventory`)
- **`Balances` Tab:** `TRN-SKU-001` at `PCK-BIN-01` par `Available: 50` dikhega. Yahan se **`Transfer State`** button se stock ko `quarantined` / `blocked` / `damaged` mein move kar sakte hain.
- **`Ledger` Tab:** Har movement (`putaway_in`, `pick_out`, `adjustment_in`, etc.) ka immutable audit log dikhega.
- **`Adjustments` Tab:** **`Request Adjustment`** se `+`/`-` adjustment request banती hai (`pending_approval`), jisse doosra authorized user (`supervisor` ya `manager` — non-self) **`Approve & Post`** karta hai.
- **`Cycle Counts` Tab:** **`New Cycle Count`** (with `Blind count` checkbox) banakar `Start Session` karein -> Operator Mobile Scan `/cycle-counts` par physical count submit karta hai -> Supervisor **`Approve Variance`** karta hai.

---

## E. Replenishment & Internal Movement (`WH-07` & `replenishment`)

### STEP 08 — Internal Transfer / Forward-Pick Replenishment

**Purpose:** Agar bulk stock `STG-RACK-01` mein hai aur forward-pick bin `PCK-BIN-01` kam ho gaya hai, toh stock move karna.  
**Login as:** `inventory_controller` or `operations_supervisor`  
**Open:** `Replenishment` (`/replenishment`) ya `Movements & Replenishment` (`/movements`)
- `/replenishment` par **`New Policy`** (`Min / Max`, `PCK-BIN-01`, `Min Qty: 10`, `Max Qty: 50`) banayein aur **`Evaluate Replenishment`** dabayein, ya `/movements` par **`Ad-Hoc Transfer`** / **`+ Create Movement Task`** use karein.
- Operator Mobile Scan `/movements` par source bin -> SKU -> destination bin scan karke move execute karta hai (`WH-06` ledger mein `transfer_out` + `transfer_in` post hota hai).

---

## F. Outbound Order & Allocation (`WH-08` & `orderPromise`)

### STEP 09 — Create, Confirm, Allocate & Release Outbound Order (`WH-08`)

**Purpose:** Client ke customer order ke liye available stock reserve karna aur picking ke liye release karna.  
**Login as:** `warehouse_manager` (`manager@ops.local`) or `operations_supervisor` (`supervisor@ops.local`)  
**Open:** `Order & Fulfillment` (`/orders`)  
**Click:** **`Create Order`**

| Field | Example Value | Explanation | Required? |
|---|---|---|---|
| `Warehouse` | `WH-BLR-01` | Fulfillment warehouse | Yes |
| `Client` | `TRN-CLIENT-01` | Order client | Yes |
| `Order Reference` | `SO-TRN-2001` | Unique order number | Yes |
| `Priority` | `Normal` | `Normal`, `High`, `Urgent` | Yes |
| `Allow Partial Allocation` | `checked` | Partial stock ho toh bhi allocate ho | No |
| `Order Lines -> Product / SKU` | `TRN-SKU-001` | SKU | Yes |
| `Order Lines -> Quantity` | `10` | Ordered qty | Yes |

**Order Detail (`/orders/:orderId`) Lifecycle Actions:**
1. **`Confirm Order`** (`draft` -> `confirmed`)
2. **`Allocate Stock`** (`confirmed` -> `allocated`, `order_allocations` create hota hai aur `inventory_balances.reserved_qty_base` +10 hota hai, `available_qty_base` 50 -> 40 ho jaata hai!)
3. **`Release to Picking`** (`allocated` -> `released_to_picking`). *(Optional: `/order-promise` par client shelf-life MRSL aur cutoff capacity rules ke saath bhi evaluate/release kar sakte hain.)*

---

## G. Picking (`WH-09` & `wave`)

```mermaid
flowchart LR
  O["Order Released (WH-08)"] -->|Materialize Pick Task / Wave| PT["Pick Task (pending)"]
  PT -->|Assign / Claim & Start| IP["in_progress"]
  IP -->|Mobile Scan Bin + SKU + Qty| C["Pick Completed (pick_out in WH-06)"]
  C -->|Materialize Pack Task| PK["WH-10 Packing"]
```

### STEP 10 — Materialize & Execute Picking (`WH-09`)

**Supervisor (`supervisor@ops.local`):**
1. Open `Picking Execution` (`/picking`) -> Click **`Materialize Pick Task`** -> Select `SO-TRN-2001` -> **`Materialize`**. *(Ya `Picking Waves` tab se multiple orders ka Batch/Cluster wave banayein.)*
2. Task detail par **`Assign Operator`** -> `Picking Operator` (`picker@ops.local`) select karein (ya operator khud Mobile Scan par Claim kare).

**Picker (`picker@ops.local`) on Mobile Scan (`/picking`):**
1. Open `/picking` -> Task select karein -> **`Start`**.
2. **Step 1:** Source bin `PCK-BIN-01` scan karein.
3. **Step 2:** Product barcode `8901234567890` scan karein -> Quantity `10` confirm karein.

**Database Impact:** `pick_executions` insert hota hai, `pick_tasks.status = 'completed'`, aur `WH-06` ledger mein `pick_out` (`-10`) post hota hai (`reserved_qty_base` 10 -> 0).

---

## H. Packing & Consolidation (`WH-10` & `consolidation`)

### STEP 11 — Materialize Pack Task, Pack Carton & Seal (`WH-10`)

**Login as:** `picking_operator` (`picker@ops.local`) or `operations_supervisor`  
**Open:** Web `/packing` (`Materialize Pack Task` using Outbound Order ID) -> phir Mobile Scan `/packing` (ya Web `/packing/tasks/:taskId`):
1. Task **`Claim`** / **`Start`** karein.
2. **`Create Package`** click karein (LPN auto-generate hota hai, e.g. `LPN-...`; weight/dimensions optional).
3. SKU `8901234567890` scan karein -> `Quantity to Pack`: `10` -> **`Confirm Pack`**.
4. **`Seal Package`** (`status = sealed`) -> **`Complete Packing`** (`pack_tasks.status = 'packed'`).

---

## I. Labels & Printing (`label`)

### STEP 12 — Generate & Print Label

**Login as:** Any internal ops user (`picker@ops.local`, `supervisor@ops.local`, etc.)  
**Open:** `Labels & Printing` (`/labels`)  
**Fill:** `Target Entity Type`: `package` (or `product` / `location`), Identifier: LPN / `TRN-SKU-001` / `PCK-BIN-01`, `Physical Size`: `4x6`, `Output Format`: `svg` / `zpl` / `html`.  
**Click:** **`Preview Label`** ya **`Print Label`** (HTML format mein browser print dialog khulta hai; ZPL mein Zebra ZPL II code copy/download hota hai; `label_print_logs` mein audit record save hota hai). *Note: Direct physical thermal printer network spooling implemented nahi hai (`09-label-printing-and-barcode-guide.md` dekhein).*

---

## J. Dispatch & Shipment (`WH-11` & `carrier`)

### STEP 13 — Create Shipment, Verify LPN & Confirm Dispatch (`WH-11`)

**Login as:** `operations_supervisor` or `picking_operator`  
**Open:** `Dispatch & Shipping` (`/dispatch`)
1. Click **`Create Shipment`** -> Select `SO-TRN-2001`, `Dispatch Location`: `DSP-DOCK-01`, `Consignee Name`, `Delivery Address`, `City`, `Carrier Name` -> **`Create Shipment`** (`status = staged`).
2. Shipment Detail (`/dispatch/shipments/:shipmentId`) par **`Assign Packages`** click karke sealed package UUID attach karein.
3. **`Start Loading`** -> Har package ke liye **`Verify LPN`** karein -> **`Confirm Dispatch`** (`status = dispatched`).
   *(Optional: `Carrier & Tracking` tab se Shiprocket sandbox/live AWB book aur label fetch kar sakte hain.)*

---

## K. Returns & Reverse Logistics (`WH-12`)

### STEP 14 — Create RMA, Receive, Inspect & Disposition (`WH-12`)

**Login as:** `operations_supervisor` / `receiving_operator` / `inventory_controller`  
**Open:** `Returns & RMA` (`/returns`) (ya Client Portal `/portal` se `client_user` khud RMA submit kar sakta hai)
1. Click **`Create RMA`** -> `Warehouse`: `WH-BLR-01`, `Client`: `TRN-CLIENT-01`, `Return Type`: `Customer Return`, `Outbound Order ID`: `SO-TRN-2001`, Line: `TRN-SKU-001`, `Expected Base Qty`: `2` -> **`Create RMA`** (`status = expected`).
2. **Receive (`receiving_operator` on Scan `/returns` ya Web):** Location `QRN-ZONE-01`, Qty `2` -> **`Confirm Receipt`** (`WH-06` mein `quarantined` stock `+2` add hota hai).
3. **Inspect (`inventory_controller`):** **`Inspect`** -> `Return Grade`: `Grade A — Sellable` (ya `Grade D — Scrap`) -> **`Submit Inspection`**.
4. **Disposition (Non-self Senior Role for Restock/Scrap/RTV):** **`Disposition`** -> `Restock to Available` -> Target `PCK-BIN-01` -> **`Confirm Disposition`**. (`WH-06` ledger mein `quarantined` -> `available` transfer hota hai.)

---

## L. Billing & Finance (`WH-13`)

```mermaid
flowchart LR
  E["Operational Events (Receive/Putaway/Pick/Pack/Dispatch/Storage Snapshot)"] --> BE["billable_events (Rated via TRN-CON-01)"]
  BE -->|Prepare Billing Run| BR["billing_runs (pending_review)"]
  BR -->|Non-Self Approve + Finalize| ST["billing_statements (finalized) + Client PDF"]
```

### STEP 15 — Capture Storage Snapshot, Prepare & Finalize Billing Run (`WH-13`)

**Login as:** `finance_manager` (`finance@ops.local`) (aur approval ke liye non-self `warehouse_owner` `owner@ops.local` ya `warehouse_admin`)  
**Open:** `Billing & Reconciliation` (`/billing`)
1. **`Capture Storage Snapshot`:** `Warehouse`: `WH-BLR-01`, `Client`: `TRN-CLIENT-01`, `Snapshot Date (UTC)`: Today `YYYY-MM-DD` -> **`Capture Snapshot`**.
2. **`Prepare Billing Run`:** `Warehouse`: `WH-BLR-01`, `Client`: `TRN-CLIENT-01`, `Period Start` & `Period End` (UTC ISO) -> **`Prepare Billing Run`** (`status = pending_review`).
3. **Approve (Non-Self User, e.g. `owner@ops.local`):** Run row par **`Approve`** -> **`Confirm`**.
4. **Finalize:** **`Finalize`** -> **`Confirm`**. Isse `billing_statements` finalize ho jaata hai aur `client@trn.local` ko `/portal` par notification + **Download PDF** mil jaata hai!

---

## M & N. Reporting (`WH-14`) & Integrations (`WH-15`)

- **Reporting (`/reports`):** `WH14_OP_READ_ROLES` operational KPIs/inventory health/open exceptions dekhte hain; `WH14_FIN_READ_ROLES` (`admin`, `owner`, `finance_manager`) financial summary aur CSV export dekhte hain.
- **Integrations (`/integrations`):** `warehouse_admin` webhooks/connectors setup kar sakta hai (live delivery HMAC-SHA256 ke saath hoti hai; production mein `INTEGRATION_SECRET_KEY` required hai).
