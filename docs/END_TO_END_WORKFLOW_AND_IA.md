# Warehouse Kinetics — Complete Project Workflow, Information Architecture (IA) & Role Guide

This document explains the **complete end-to-end operational flow** of Warehouse Kinetics from scratch (creating an employee and assigning roles) through physical warehouse setup, inbound, putaway, inventory control, outbound fulfillment, returns, and 3PL billing — across **Admin Web (`@ops/web`)**, **Handheld Scanner (`@ops/scan-web`)**, and **Client Portal**.

---

## 1. Canonical Roles & What Assigning a Role Unlocks

Every user in the system is assigned one or more canonical roles (`packages/contracts/src/common/roles.ts`) plus **Warehouse Scope** (`hasGlobalWarehouseAccess` or specific `warehouseIds`) and optional **Client Scope** (`clientIds` for `client_user`).

| Role | Primary Responsibility | Web Admin (`@ops/web`) Access | Mobile Scan (`@ops/scan-web`) Access | Key Approval / Authority |
| --- | --- | --- | --- | --- |
| `warehouse_admin` | System & tenant setup, employees, warehouses, integrations | All internal modules, `/users`, `/integrations`, `/scheduler` | All scan workflows (when warehouse-scoped) | Full admin; cannot self-approve own contracts/discrepancies/adjustments |
| `warehouse_owner` | Executive oversight, contract & commercial sign-off | Setup, Inventory, Outbound, Finance, Reports | Read/lookup | Approves `WH-02` client contracts & rate cards |
| `warehouse_manager` | Warehouse operations lead | Setup, Inbound, Storage, Inventory, Outbound, People, Reports | All floor workflows | Approves operational exceptions, discrepancies, adjustments |
| `finance_manager` | 3PL contracts, rate cards, billing runs, financial reports | `/clients`, `/billing`, `/reports`, `/supplier-returns` | — | Approves `WH-02` contracts, executes `WH-13` billing runs & adjustments |
| `operations_supervisor` | Shift & floor supervision, exception resolution | Inbound, Storage, Inventory, Outbound, Yard, People, Control Tower | All floor execution + supervisor overrides | Resolves discrepancies, pick/putaway exceptions, shift assignments |
| `inventory_controller` | Stock accuracy, cycle counts, adjustments, slotting, replenishment | `/products`, `/inventory`, `/count-governance`, `/replenishment`, `/movements`, `/slotting`, `/damage` | `/cycle-counts`, `/movements`, `/product-lookup`, `/location-check` | Creates/manages count policies, freezes, stock state transfers |
| `receiving_operator` | Dock receiving, palletization, putaway, RMA physical intake | `/inbound`, `/putaway`, `/gate`, `/work` | `/receiving`, `/inbound-palletize`, `/putaway`, `/returns`, `/cycle-counts`, `/product-lookup`, `/location-check` | Executes physical receiving, palletization, putaway |
| `picking_operator` | Order picking, packing, dispatch loading, movements | `/picking`, `/packing`, `/dispatch`, `/movements`, `/work` | `/picking`, `/packing`, `/dispatch`, `/movements`, `/cycle-counts`, `/product-lookup` | Executes picks, carton packing/LPN sealing, trailer loading |
| `viewer` | Read-only audit/observer | Read-only views across authorized warehouses | `/product-lookup` (read-only) | Zero mutation permissions (`403` on writes) |
| `client_user` | External 3PL brand/client portal user | `/portal` only (blocked from internal WMS routes) | Blocked | Submits portal ASNs, outbound orders, RMAs; views own stock & invoices |

> **Important Security Rule:** Assigning a role alone does **not** grant access to a warehouse. A user must also have `hasGlobalWarehouseAccess = true` OR explicit `warehouseIds` assigned; otherwise warehouse-scoped routes and the Scan Hub deny access.

---

## 2. Complete Information Architecture (IA)

### A. Admin Web (`@ops/web` — `http://localhost:5173`)
1. **Home / Control Tower (`/`)** — Role focus banner, live pipeline counts, **Approval Inbox** (discrepancies, adjustments, cycle counts, contracts), **Exception Ageing** (`<4h`, `4–24h`, `>24h`), and **Shift Handover** readiness.
2. **Setup:**
   - `/warehouses` (`WH-01`) — Warehouses, Zones, Aisles/Racks/Shelves/Bins, GLNs, Location Labels
   - `/routing` (`Routing`) — Pick path sequencing & zone travel order
   - `/clients` (`WH-02`) — Clients, Warehouse Allocations, Contracts, Rate Cards & Approvals
   - `/products` (`WH-03`) — SKU Master, Base/Alt UOMs, Packaging Hierarchy, GS1 Barcodes, Media
3. **Inbound:**
   - `/inbound` (`WH-04`) — Inbound Orders (PO/ASN/Transfer), Receiving Sessions / GRNs, Discrepancy Approvals
   - `/inbound-operations` (`InboundOps`) — Containers, Dock Pallets (SSCC/LPN), QC Inspections
   - `/cross-docking` (`CrossDock`) — Direct dock-to-outbound cross-dock allocations
4. **Storage:**
   - `/putaway` (`WH-05`) — Putaway Tasks, Directive Locations, Placements, Exceptions
   - `/slotting` (`Slotting`) — Dynamic slotting velocity & bin recommendations
   - `/capacity-environment` (`Capacity`) — Bin weight/volume utilization & temperature/humidity rules
5. **Inventory:**
   - `/inventory` (`WH-06`) — Stock Balances, Global Availability & Ledger Reconciliation, Immutable Ledger, State Transfers, Adjustments
   - `/count-governance` (`Count Governance`) — ABC/Event Count Policies, Wall-to-Wall/Zone Freezes, Dual-Blind Verifications
   - `/replenishment` (`Replenishment`) — Min/Max & Wave Replenishment Policies & Recommendations
   - `/movements` (`WH-07`) — Internal Bin-to-Bin Transfers & Ad-hoc Movements
6. **Outbound:**
   - `/orders` (`WH-08`) — Outbound Orders & FIFO/FEFO Inventory Allocation
   - `/order-promise` (`Order Promise`) — Shelf-life rules, ATP checks, Capacity-throttled Release
   - `/picking` (`WH-09`) — Single & Wave/Batch/Cluster Picking Tasks & Exceptions
   - `/packing` (`WH-10`) — Packing Stations, LPN Carton Sealing, Weight/Dims
   - `/consolidation` (`Consolidation`) — Putwall & Multi-order Consolidation
   - `/dispatch` (`WH-11` + `Carrier`) — Dispatch Manifests, Carrier Rate Shopping, AWB Booking, Loading
7. **Exceptions:**
   - `/returns` (`WH-12` + `Reverse`) — Customer RMAs, Intake Inspection, Disposition, Reverse Pickups
   - `/supplier-returns` (`Supplier Returns`) — Vendor Returns & Debit Notes
   - `/damage` (`Damage`) — Damage Incidents, Photo Evidence, Quarantine & Write-off/Recovery
8. **Yard & Assets:**
   - `/gate` (`Gate`) — Vehicle Gate Passes, Dock Assignment, Dwell Monitoring
   - `/equipment` (`Equipment`) — Forklift/MHE Fleet, Maintenance, Check-out
   - `/labels` (`Labels`) — ZPL/HTML/SVG Templates, Printers (TCP/9100, Browser, CUPS), Test Print, Reprint Audit
9. **People:**
   - `/users` (`Users`) — Employee Accounts, Role Assignment, Warehouse Scope, Password Reset / Invites
   - `/labour` (`Labour`) — Worker Profiles & Skills, Shift Schedules, Attendance Clock-In
   - `/work` (`Work`) — Unified Cross-Module Work Queue & Worker Suggestions
10. **Finance & Admin:**
    - `/billing` (`WH-13`) — Storage Snapshots, Billable Events, Billing Runs, Statements, Credit/Debit Adjustments
    - `/reports` (`WH-14`) — Operational, Inventory Health, Occupancy, Exceptions, Financial Reports & CSV Exports
    - `/integrations` (`WH-15`) — Connectors, Encrypted Credentials, Event Catalog, Outbox & DLQ Replay
    - `/portal` (`Portal`) — Client Self-Service Portal

### B. Handheld Scanner (`@ops/scan-web` — `http://localhost:5174`)
- `/` (`ScanHubPage`) — Role/Warehouse/Skill-aware **Unified Task Inbox** (`/api/v1/work/my-queue?includeEligible=true`) + `GuidedStepBanner` + authorized workflow tiles:
  - `/receiving` (`WH-04`) — Guided GRN barcode scan & counting
  - `/inbound-palletize` (`InboundOps`) — Dock pallet/SSCC building
  - `/putaway` (`WH-05`) — Claim task, scan destination bin, confirm placement
  - `/picking` (`WH-09`) — Discrete & Batch/Cluster pick confirmation
  - `/packing` (`WH-10`) — Scan items into cartons & seal LPN
  - `/dispatch` (`WH-11`) — Scan LPNs onto trailer & confirm dispatch
  - `/movements` (`WH-07`) — Bin-to-bin & replenishment execution
  - `/cycle-counts` (`WH-06`) — Blind cycle count submission
  - `/returns` (`WH-12`) — Physical RMA intake into quarantine
  - `/product-lookup` (`WH-03`) — Packaging, UOM, & handling rules lookup
  - `/location-check` (`Capacity`) — Pre-placement bin capacity check

---

## 3. Step-by-Step Connected Workflow (Scratch to Finish)

```mermaid
flowchart LR
  S0["0. Employees, Roles & Shifts"] --> S1["1. Warehouse, Client, Contract & SKU"]
  S1 --> S2["2. Gate & Inbound GRN"]
  S2 --> S3["3. Putaway & WH-06 Ledger"]
  S3 --> S4["4. Counts & Replenishment"]
  S3 --> S5["5. Order, Pick, Pack & Dispatch"]
  S2 --> S6["6. Damage & Returns"]
  S5 --> S6
  S3 --> S7["7. 3PL Billing, Reports & Webhooks"]
  S5 --> S7
```

### Stage 0 — Employee Creation, Role Assignment & Shift Readiness (`Users` + `Labour` + `Work`)
1. **Create Employee (`/users`):** `warehouse_admin` creates an employee with email, name, **Role(s)**, and **Warehouse Scope** (or sends an invite link `/accept-invite`). Optionally enables **TOTP MFA** in `/change-password`.
2. **Effect of Role + Scope Assignment:**
   - Backend RBAC (`requireRole`, `assertWarehouseScope`) immediately enforces what APIs the user can call.
   - Web sidebar (`AppShell.tsx`) and Scan Hub (`ScanHubPage.tsx`) dynamically show only the tiles allowed for that user's roles and assigned warehouses.
3. **Assign Skills & Shifts (`/labour`):** `operations_supervisor` sets `worker_profiles` (`primary_role`, `skills` e.g. `forklift`, `cold_chain`, `hazmat`) and clocks workers into active shifts (`labour_schedules`).
4. **Work Queue Sync (`/work`):** `/api/v1/work/sync` pulls open tasks from `WH-05`, `WH-07`, `WH-09`, `WH-10`, and `WH-13` into `work_items`, ranking eligible workers by warehouse scope, active shift, and skill match. On mobile (`scan-web`), the operator sees their assigned + skill-matched tasks in **Unified Task Inbox**.

---

### Stage 1 — Physical Warehouse, Client Contract & Product Master (`WH-01`, `WH-02`, `WH-03`)
1. **Warehouse Structure (`/warehouses`):** `warehouse_admin` creates Warehouse (with optional 13-digit GS1 `GLN`), Zones (`ambient`/`chilled`/`frozen`, `non_hazardous`/`flammable`, `shared`/`dedicated`), and hierarchical Locations (Aisle → Rack → Shelf → Bin) with `location_type`, `capacity_enforcement` (`strict`/`advisory`/`none`), and printable barcode/QR labels (`/labels`).
2. **Pick Path (`/routing`):** Sequence bins for optimal picking travel order.
3. **Client & Commercial Onboarding (`/clients`):**
   - Create Client → Allocate Client to Warehouse (`client_warehouse_allocations`) → Create Contract & Rate Card Rules (`storage`, `inbound_handling`, `outbound_pick`, `pack`, etc.).
   - **Non-Self Approval:** Creator submits contract; `finance_manager` or `warehouse_owner` (a different user) approves and activates it. Without an active approved contract, `WH-13` holds billable events as `held_missing_rate`.
4. **Product & Packaging Master (`/products`):**
   - `inventory_controller` / `warehouse_manager` creates SKU (unique per `client_id`), sets tracking flags (`track_batch`, `track_serial`, `track_expiry`, `min_remaining_shelf_life_days`), environment/hazard rules, base UOM (`unit`/`kg`/`litre`), alternate UOM multipliers (`inner_pack`, `carton`, `pallet`), multi-level packaging hierarchy, and GS1 barcodes (`EAN13`/`UPC`/`GTIN14`/`SSCC` mod-10 validated) + product photos.

---

### Stage 2 — Gate Arrival, Receiving & QC (`Gate`, `Inbound`, `InboundOps`)
1. **Gate Check-In (`/gate`):** Register inbound vehicle/driver, assign dock door, track dwell time.
2. **Inbound Order (`/inbound`):** Create Inbound Order (`PO`/`ASN`) with expected SKUs/UOMs (`draft` → `expected` → `arrived`). (Can also be submitted by `client_user` via `/portal`).
3. **Receiving & GRN (`/inbound` or Scan-Web `/receiving`):**
   - Start Receiving Session (supports Normal or Blind mode) → scan SKU/GS1 barcode (`parseGs1Barcode` extracts GTIN, batch, expiry, serial).
   - System converts counted UOM × `base_quantity_multiplier` → base qty, enforces batch/serial/expiry rules, rejects duplicate serials, and reconciles `accepted` vs `damaged` tracking quantities.
   - **Discrepancies:** `overage`, `wrong_product`, `unexpected_sku`, `damaged`, or `shelf_life_override` auto-flag the receipt; completion requires **non-self approval** by a supervisor/manager.
   - **Important:** Completing a GRN sets `receipt_lines.putaway_status = 'awaiting_putaway'` — stock is **NOT** yet available in storage inventory.
4. **Dock Palletization & QC (`/inbound-operations` or Scan-Web `/inbound-palletize`):** Group received lines onto dock SSCC pallets (GS1 check-digit validated) and run QC inspections (`passed`/`quarantined`/`rejected`).

---

### Stage 3 — Putaway & Authoritative Inventory Ledger (`WH-05` → `WH-06`)
1. **Materialize & Claim Putaway Task (`/putaway` or Scan-Web `/putaway`):** System suggests directive bin; operator claims and starts task.
2. **Destination Validation:** Backend hard-blocks environment mismatches (`ambient` vs `chilled`), hazard mismatches, dedicated-client violations, and `strict` capacity limits (or requires `confirmAdvisoryCapacity` on `advisory`).
3. **Placement & Atomic Ledger Posting:**
   - Recording placement commits `putaway_placements` and atomically posts `WH-06` `inventory_balances` + immutable `inventory_ledger_entries` (`putaway_receipt`).
   - Only when 100% of `accepted_base_qty` is placed (or reconciled) does the receipt line transition to `putaway_completed`.
4. **Global Availability (`/inventory`):** `GET /api/v1/inventory/availability` provides one authoritative view of `onHand`, `available`, `reserved`, `blocked`, `damaged`, `expired`, `qc` (`quarantined`), `picked`, `staged`, and `ledgerVarianceBase`.

---

### Stage 4 — Inventory Governance, Replenishment & Internal Movements (`Count Governance`, `WH-07`, `WH-06`)
1. **Cycle Counts (`/count-governance` + Scan-Web `/cycle-counts`):** Triggered by periodic schedules (`wh06.count_policy_check`) or floor events (`zero_pick_confirmation`, `pick_discrepancy`). Counters execute **blind counts** (expected qty hidden); dual-blind verification requires two distinct counters.
2. **Approvals & Freezes:** Warehouse/zone freezes block stock adjustments; variance postings require non-self approval and write traceable `cycle_count_variance_in`/`out` ledger entries.
3. **Replenishment & Movements (`/replenishment`, `/movements`, Scan-Web `/movements`):** Generate min/max or wave-driven replenishment moves from reserve bulk bins to forward pick faces.

---

### Stage 5 — Outbound Fulfillment: Order → Pick → Pack → Dispatch (`WH-08` to `WH-11`, `Carrier`)
1. **Outbound Order & Allocation (`/orders`, `/order-promise`):** Create order (or receive via `/portal` / webhook) → evaluate shelf-life & ATP rules → reserve stock (`inventory_balances.reserved_qty_base`) using FIFO/FEFO/LIFO.
2. **Wave & Picking (`/picking` or Scan-Web `/picking`):** Release order/wave → materialize Pick Task → operator scans source bin + SKU/serial/batch to confirm pick; short-picks trigger pick exceptions & auto-cycle-count triggers.
3. **Packing & LPN Sealing (`/packing` or Scan-Web `/packing`):** Pack picked items into cartons, capture weight/dimensions, assign LPN, seal carton (`status = 'sealed'`), and print 4×6 shipping/LPN label (`/labels`).
4. **Consolidation & Shipping (`/consolidation`, `/dispatch`, Scan-Web `/dispatch`):** Consolidate multi-package orders → create Dispatch Manifest → shop carrier rates / book AWB (`ShiprocketAdapter` sandbox or live) → scan LPNs onto trailer → confirm dispatch → Gate check-out.

---

### Stage 6 — Exceptions, Damage & Returns (`Damage`, `WH-12`, `Reverse`, `Supplier Returns`)
- **Damage (`/damage`):** Report damaged stock with photo evidence (`MediaAssetPicker` / `/api/v1/files/upload`), move stock to `quarantined`/`damaged`, approve disposition (write-off, rework, supplier claim).
- **Customer Returns (`/returns` + Scan-Web `/returns`):** Create RMA → schedule reverse pickup (`reverse`) → physical intake on Scan-Web into quarantine → inspect & disposition (restock to `available`, quarantine, or scrap).
- **Supplier Returns (`/supplier-returns`):** Return defective vendor stock and issue debit notes.

---

### Stage 7 — 3PL Billing, Control Tower, Reporting & Integrations (`WH-13`, `WH-14`, `WH-15`, `Scheduler`)
1. **3PL Billing (`/billing`):**
   - Operational activities (receiving, putaway, pick, pack, returns) emit idempotent `billable_events` (`uq_bill_evt_source`).
   - Daily `billing_storage_snapshots` capture occupied stock per client/day.
   - Events snapshot the active `contract_version` & `rate_card_rule` (or hold as `held_missing_rate` until fixed and re-rated).
   - Finance runs Billing Run → generates finalized Statement + PDF + Credit/Debit Adjustments.
2. **Control Tower & Analytics (`/`, `/reports`):** Role-specific Control Tower surfaces pending approvals, exception ageing, shift handover, OTIF, Dock-to-Stock, inventory health, and CSV exports.
3. **Background Scheduler & Integrations (`/integrations`):**
   - `scheduler` runs `wh15.outbox_dispatch`, `wh06.count_policy_check`, `gate.dwell_alerts`, `wh05.expiry_warnings` using `FOR UPDATE SKIP LOCKED` + lease protection.
   - `wh15` delivers versioned domain events (`WMS_EVENT_CATALOG`) to external ERPs/webhooks with HMAC signatures, correlation/causation IDs, retries, and DLQ replay.
