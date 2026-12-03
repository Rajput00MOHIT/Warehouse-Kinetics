# 04 — Fresh Training Environment Setup & Reset Verification

## 1. Active Database Environment Verification

Training reset karne se pehle environment verify kiya gaya (`backend/.env`):
- **`NODE_ENV`:** `development`
- **Database Engine:** Local PostgreSQL (`embedded-postgres` / `127.0.0.1:5432`)
- **Database Name:** `warehouse_ops`
- **Confirmation:** Production database nahi hai. Local development database par safely operations perform kiye gaye.

---

## 2. Backup & Safe Reset Record (2026-12-02)

1. **Restorable Snapshot Created:**
   - Sabhi **135 tables** (`44,581` rows) ka compressed JSON backup banaya gaya:
   - Path: `/Users/webkorps/.gemini/antigravity/brain/844bd35b-e767-40da-a354-bff9a5cecb2f/scratch/warehouse_ops_backup_20261202.json.gz` (`7,599,534` bytes).
2. **Preserved Infrastructure & Reference Data:**
   - `schema_migrations` (**43 migrations**, `0001`–`0043` preserved)
   - `billing_activity_catalog` (**10 seeded canonical activities** preserved)
   - `label_templates` (**12 seeded label templates** preserved)
   - Note: `audit_logs`, `receipts`, `inventory_ledger_entries` par row-level `BEFORE UPDATE OR DELETE` immutability triggers hain, isliye clean dev reset ke liye `TRUNCATE TABLE ... RESTART IDENTITY CASCADE` use kiya gaya (schema aur triggers intact rahe).

---

## 3. Seeded Fresh Training Dataset (Verified Live via Backend API)

Reset ke baad `npm run seed --workspace=@ops/api` + role accounts + live `/api/v1/*` API calls se yeh clean **TRAINING** baseline banaya gaya hai:

### A. Employee & Portal Accounts (Password: `OpsDev@2026!`)
- `admin@ops.local` (`warehouse_admin`, Global)
- `owner@ops.local` (`warehouse_owner`, Global)
- `finance@ops.local` (`finance_manager`, Global)
- `manager@ops.local` (`warehouse_manager`, `WH-BLR-01`)
- `supervisor@ops.local` (`operations_supervisor`, `WH-BLR-01`)
- `inventory@ops.local` (`inventory_controller`, `WH-BLR-01`)
- `receiver@ops.local` (`receiving_operator`, `WH-BLR-01`)
- `picker@ops.local` (`picking_operator`, `WH-BLR-01`)
- `viewer@ops.local` (`viewer`, `WH-BLR-01`)
- `client@trn.local` (`client_user` / `admin` on `TRN-CLIENT-01`)

### B. Master Data (`WH-BLR-01`)
- **Warehouse:** `WH-BLR-01` — *Bengaluru Peenya 3PL Hub* (`3pl_multi_client`, `Asia/Kolkata`, `active`, 6 docks)
- **Zone:** `TRN-AMB` — *Training Ambient Zone* (`ambient`, `non_hazardous`, `shared`)
- **Minimum Operational Locations (8 created):**
  - `RCV-DOCK-01` (`dock`, operationalType: `receiving`) — Inbound trucks unload karne ke liye
  - `STG-RACK-01` (`floor_bay`, operationalType: `storage`, max 500 kg / 50 cartons) — Bulk reserve storage
  - `TRN-A01` (`aisle`) -> `TRN-R01` (`rack`) -> `TRN-S01` (`shelf`) -> `PCK-BIN-01` (`bin`, operationalType: `picking`, max 100 kg / 20 cartons) — Forward-pick bin
  - `QRN-ZONE-01` (`floor_bay`, operationalType: `quarantine`) — Damaged / RMA inspection stock ke liye
  - `DSP-DOCK-01` (`dock`, operationalType: `dispatch`) — Outbound loading dock
- **Client:** `TRN-CLIENT-01` — *Training Retail Pvt Ltd* (`active`, GSTIN `29AABCT1234F1Z5`, `INR`), Contact: `Aarav Sharma` (`operations`), Allocated to `WH-BLR-01` (`shared_allowed`)
- **Contract:** `TRN-CON-01` (`active`, monthly billing) with 7 Rate Card Rules:
  - `storage_daily_unit`: ₹1.50 / `unit`
  - `inbound_receiving`: ₹5.00 / `unit`
  - `putaway`: ₹4.00 / `unit`
  - `picking`: ₹6.00 / `unit`
  - `packing_carton`: ₹25.00 / `carton`
  - `dispatch_order`: ₹50.00 / `order`
  - `return_intake`: ₹10.00 / `unit`
- **Product / SKU:** `TRN-SKU-001` — *Training Ceramic Mug 350ml* (`unit`, `FIFO`, `ambient`, `non_hazardous`, `0.35 kg`, `10x10x12 cm`, `active`), Primary Barcode: `8901234567890` (`EAN13`)

### C. Transactional State (Clean Zero Baseline)
Sabhi transactional tables (`inbound_orders`, `receipts`, `putaway_tasks`, `inventory_balances`, `inventory_ledger_entries`, `outbound_orders`, `pick_tasks`, `pack_tasks`, `shipments`, `rma_requests`, `billing_runs`, `billing_statements`) **0 rows** par hain taaki aap `08-practical-data-entry-workbook.md` follow karke apna pehla complete cycle khud run kar sakein!
