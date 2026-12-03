# 07 — Role-Based Employee Training Manuals (Sabhi 10 Canonical Roles)

Har employee ke liye alag practical pocket manual — sirf wahi screens aur powers jo codebase mein actually verified hain.

---

## 1. `warehouse_admin` (Platform / System Admin)
1. **Job:** Poora WMS configure karna (warehouses, zones, locations, integrations, client portal users) aur kisi bhi operational bottleneck ko unblock karna.
2. **Login:** Web `/login` & Mobile Scan `/login` (`admin@ops.local`).
3. **Dashboard:** `/dashboard` (Operations Dashboard) + full sidebar + `/dev`, `/dev/design-system`, `/dev/health`.
4. **Modules:** Sabhi 30+ modules + `/integrations` (`WH15_MANAGE_ROLES`).
5. **Daily Work:** Warehouses/Locations setup (`WH-01`), Client onboarding & portal memberships (`/portal` -> Manage Portal Users), Integrations (`WH-15`), emergency operational overrides.
6. **Errors / Escalation:** Agar 403/validation error aaye toh user ka `user_warehouse_scopes` ya contract/allocation check karein.
7. **Never Do Without Permission:** Production DB par dev seeds mat chalayein; apni hi submit ki hui contract/adjustment khud approve karne ki koshish na karein (non-self rule block karega).

---

## 2. `warehouse_owner` (Business Owner / Executive)
1. **Job:** Business KPIs, financial health, aur high-risk approvals (Contracts, Billing runs, Damage dispositions) supervise karna.
2. **Login:** Web `/login` (`owner@ops.local`).
3. **Dashboard:** `/dashboard`.
4. **Modules:** Read access across Warehouses, Clients, Products, Inbound..Dispatch, Returns, Billing, Reports (`/reports`), Portal Admin.
5. **Daily Work:** `/clients` par pending contracts approve karna, `/billing` par billing runs approve/finalize karna, `/damage` par write-off/restock approve karna, `/reports` par operational & financial KPIs review karna.
6. **Errors:** Self-approval error aaye toh kisi doosre `finance_manager` ya `warehouse_admin` se approve karwayein.
7. **Never Do:** Floor execution (picking/receiving) ya master location edits (owner role ko `WH01_WRITE_ROLES` / `WH08_MANAGE_ROLES` nahi hai).

---

## 3. `warehouse_manager` (Warehouse Manager)
1. **Job:** Assigned warehouse (`WH-BLR-01`) ke daily inbound, outbound, labour, aur inventory operations ko chalana.
2. **Login:** Web `/login` & Mobile `/login` (`manager@ops.local`).
3. **Dashboard:** `/dashboard`.
4. **Modules:** All operational modules (`WH-01`..`WH-13`, Gate, Labour, Equipment, Labels, Damage, Work, Portal Admin), except `/integrations` manage aur `/dev*`.
5. **Daily Work:** Inbound orders & Outbound orders create/confirm/release karna, Labour shifts manage karna (`/labour`), Work queue balance karna (`/work`), Billing runs prepare karna (`/billing`).
6. **Never Do:** Khud ke banaye contracts ya adjustments khud approve mat karein; `warehouse_manager` billing run `finalize` nahi kar sakta (`WH13_APPROVE_ROLES` chahiye).

---

## 4. `finance_manager` (Finance & 3PL Billing Manager)
1. **Job:** Client contracts & rate cards manage/approve karna aur 3PL billing cycles finalize karna.
2. **Login:** Web `/login` (`finance@ops.local`).
3. **Dashboard:** `/dashboard`.
4. **Modules:** `/clients` (full write + approve), `/billing` (prepare + approve + finalize), `/reports` (financial + operational), `/portal` (admin), `/inbound`, `/orders`, `/inventory` (read-only).
5. **Daily Work:** Rate cards verify karna, `pending_approval` contracts approve karna, EOD storage snapshots capture karna, billing runs prepare/approve/finalize karna, adjustments review karna.
6. **Never Do:** Floor tasks (putaway, picking, packing, dispatch, stock adjustments) execute karne ki koshish na karein (403 Forbidden milega).

---

## 5. `operations_supervisor` (Floor Supervisor)
1. **Job:** Floor team ko tasks assign karna, exceptions resolve karna, aur receiving/inventory/order approvals handle karna.
2. **Login:** Web `/login` & Mobile `/login` (`supervisor@ops.local`).
3. **Dashboard:** `/dashboard` -> zyada tar time `/work` (`Work Orchestration`).
4. **Modules:** `WH-01` (status), `WH-04`..`WH-12`, Gate, Labour, Equipment, Labels, Damage, Operational Reports (`/reports`).
5. **Daily Work:** `/work` par `Sync Operational Tasks` chalana, operators ko Putaway/Pick/Pack/Dispatch tasks assign karna, discrepancies/pick exceptions/adjustments/damage approve karna.
6. **Never Do:** Client contracts, rate cards, ya products edit nahi kar sakta; billing runs approve/finalize nahi kar sakta.

---

## 6. `inventory_controller` (Inventory & Quality Controller)
1. **Job:** Product master (`WH-03`), stock accuracy (`WH-06`), cycle counts, replenishment, aur damage/RMA quality inspection manage karna.
2. **Login:** Web `/login` & Mobile `/login` (`inventory@ops.local`).
3. **Dashboard:** `/dashboard` -> primary `/inventory` & `/products`.
4. **Modules:** Products (`WH-03`), Inbound..Dispatch, Inventory (`WH-06`), Count Governance, Movements/Slotting/Replenishment, Returns, Damage, Equipment (execute), Labels (execute), Reports (op read).
5. **Daily Work:** Naye SKUs/barcodes banana, cycle count sessions chalana (Web + Scan `/cycle-counts`), stock state transfers (`available` <-> `quarantined`), damage inspect karna, replenishment evaluate karna.
6. **Never Do:** Warehouse/Locations create/edit (`WH-01` write), Clients/Contracts (`WH-02`), ya Billing (`WH-13`) access nahi hai.

---

## 7. `receiving_operator` (Inbound & Putaway Operator)
1. **Job:** Dock par aaya maal count/receive karna, putaway karke racks mein rakhna, aur return RMAs receive karna.
2. **Login:** Mobile Scan `/login` (primary) & Web `/login` (`receiver@ops.local`).
3. **Dashboard:** Mobile Scan Hub (`/`) par sirf permitted tiles dikhti hain (`Receiving`, `Inbound Palletize`, `Putaway`, `Movements`, `Returns`, `Product Lookup`, `Location Check`).
4. **Daily Work:**
   - `/receiving` par `in_progress` GRN kholkar barcodes scan & count karna,
   - `/putaway` par task claim/start karke destination bin scan karke maal rakhna,
   - `/returns` par returned items quarantine location mein receive karna.
5. **Errors:** Barcode nahi mile ya qty mismatch ho toh count save karke supervisor ko batayein (`receipt_discrepancies` banegi).
6. **Never Do:** Bina supervisor approval ke GRN discrepancy override na karein; picking/packing/orders/billing access nahi hai.

---

## 8. `picking_operator` (Outbound, Packing & Dispatch Operator)
1. **Job:** Orders pick karna, cartons pack & seal karna, aur dispatch dock par LPNs load karna.
2. **Login:** Mobile Scan `/login` (primary) & Web `/login` (`picker@ops.local`).
3. **Dashboard:** Mobile Scan Hub (`/`) par `Picking`, `Packing`, `Dispatch`, `Putaway`, `Movements`, `Product Lookup`, `Location Check`.
4. **Daily Work:**
   - `/picking` par assigned/claimed pick task ya wave kholkar Source Bin -> SKU scan karke pick confirm karna,
   - `/packing` par carton create karke SKU scan -> Pack -> Seal karna,
   - `/dispatch` par shipment LPNs verify karke dispatch confirm karna.
5. **Errors:** Bin mein stock kam ho toh **`Report Short/Issue`** (`Stock Short`) submit karein aur supervisor ko inform karein.
6. **Never Do:** Galat bin se bina movement ke stock mat uthayein; receiving (`WH-04`) ya stock adjustments (`WH-06`) access nahi hai.

---

## 9. `viewer` (Auditor / Read-Only Observer)
1. **Job:** Operations, inventory, audit logs aur reports monitor karna bina kisi data ko modify kiye.
2. **Login:** Web `/login` (`viewer@ops.local`).
3. **Modules:** Read-only view on Warehouses, Clients, Products, Inbound..Dispatch, Returns, Billing, Reports.
4. **Never Do:** Koi bhi Create/Edit/Approve/Print/Scan mutation button kaam nahi karega (`403` / hidden).

---

## 10. `client_user` (External 3PL Client Portal User)
1. **Job:** Apne brand ka stock dekhna, naye Outbound Orders / Inbound ASNs / Return RMAs submit karna, aur finalized PDF billing statements download karna.
2. **Login:** Web `/login` (`client@trn.local`) -> Automatically `/portal` par redirect hota hai.
3. **Modules:** **Sirf `/portal`** (Dashboard, Inventory, Catalog, Orders, Receiving/ASNs, Shipments, Movements, Returns, Damage, Billing Statements + PDF, Contracts, Reports, Documents, Notifications, Client Integrations).
4. **Never Do:** Internal warehouse screens (`/dashboard`, `/inventory`, `/picking`, etc.) accessible nahi hain; doosre client ka data strictly blocked (`403`) hai.
