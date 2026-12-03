# 01 — Complete Product Overview (WMS Kya Hai aur Kaise Kaam Karta Hai)

## 1. Is WMS Product Ka Purpose Kya Hai?

Yeh ek **3PL (Third-Party Logistics) Multi-Client Warehouse Management System (WMS)** hai (`warehouse-ops-platform`). Iska main kaam hai:
- Ek ya zyada **Warehouses** ke andar alag-alag **Clients** (brands/sellers) ka maal (inventory) safely store karna,
- Maal aane (**Inbound / Receiving / Putaway**) se lekar maal jaane (**Outbound / Picking / Packing / Dispatch**) aur wapas aane (**Returns / RMA / Damage**) tak har movement ko track karna,
- Har single unit ke stock ka **immutable audit ledger (`inventory_ledger_entries`)** maintain karna taaki kabhi bhi stock mismatch na ho,
- Clients ke saath hue **Contracts & Rate Cards** ke basis par automatically **3PL Billing Statements** generate karna,
- Aur clients ko apna stock, orders, ASNs, returns, aur PDF invoices dekhne ke liye **Client Self-Service Portal (`/portal`)** dena.

---

## 2. System Architecture — 5 Workspaces Ka Connection

Is monorepo mein 5 main parts hain (`package.json`):

```mermaid
flowchart LR
  Web["@ops/web (React + Vite)\nAdmin, Supervisors, Finance, Client Portal\nhttp://localhost:5173"] -->|REST + Cookie/CSRF or Bearer| API
  Scan["@ops/scan-web (React + Vite)\nMobile Floor Operators (Barcode/QR)\nReceiving, Putaway, Pick, Pack, Count"] -->|REST + Cookie/CSRF or Bearer| API
  Contracts["@ops/contracts (Zod + TypeScript)\nShared Schemas & 10 Canonical Roles"] -.->|Validates| Web
  Contracts -.->|Validates| Scan
  Contracts -.->|Validates| API
  UI["@ops/ui\nShared Design System"] -.-> Web
  UI -.-> Scan
  API["@ops/api (Fastify)\nAuth, RBAC, Business Rules,\nLedger Engine, PDF/Label Gen"] -->|SQL Transactions| DB[("PostgreSQL\n135 Tables, 43 Migrations")]
```

1. **Web Application (`@ops/web`, `frontend/`):**
   - Office staff, managers, supervisors, finance team, auditors, aur external clients (`/portal`) ke liye.
   - Yahan master data banta hai (Warehouses, Clients, Contracts, Products), orders create/allocate/release hote hain, work queue manage hota hai, billing runs aur reports bante hain.
2. **Mobile Scan Application (`@ops/scan-web`, `scan-web/`):**
   - Warehouse floor par ghoomne wale operators (`receiving_operator`, `picking_operator`, `inventory_controller`, etc.) ke liye mobile-friendly screen.
   - Hardware keyboard-wedge barcode scanner, manual code entry, ya phone camera (`BarcodeDetector` API, Chrome/Android par supported) se bin aur SKU barcode scan karke tasks complete karne ke liye.
3. **Backend API (`@ops/api`, `backend/`):**
   - Fastify REST API (`/api/v1/*`). Har request par session check (`ops_session` cookie + `x-csrf-token` ya `Authorization: Bearer`), role check (`requireRole`), warehouse scope check (`assertWarehouseScope`), aur Zod validation chalata hai.
4. **PostgreSQL Database (`warehouse_ops`):**
   - 135 tables, 43 SQL migrations (`0001` se `0043`). Financial/stock integrity ke liye `audit_logs`, `receipts`, `inventory_ledger_entries`, `billing_statements`, etc. par database-level immutability triggers lage hain (update/delete allowed nahi).
5. **Shared Contracts (`@ops/contracts`, `packages/contracts/`):**
   - Frontend, Scan-Web aur Backend teeno ek hi Zod schemas aur role matrices (`roles.ts`) share karte hain.

---

## 3. Warehouse Mein Kaun Kya Kaam Karta Hai? (High-Level)

| Team / Role | System Role(s) | Main Kaam |
|---|---|---|
| **Warehouse Admin** | `warehouse_admin` | System master setup (warehouses, zones, locations, integrations, portal memberships), full operational access across all warehouses. |
| **Warehouse Owner** | `warehouse_owner` | High-level read access across operations + high-risk approvals (Contracts, Billing runs, Damage disposition). |
| **Warehouse Manager** | `warehouse_manager` | Warehouse setup, clients, products, inbound/outbound planning, work orchestration, billing preparation. |
| **Operations Supervisor** | `operations_supervisor` | Floor work queue assign karna, task priorities override karna, exceptions resolve karna, discrepancies/adjustments approve karna. |
| **Finance Manager** | `finance_manager` | Contracts & rate cards banana aur approve karna (`WH-02`), billing runs prepare/approve/finalize karna (`WH-13`), financial reports dekhna (`WH-14`). |
| **Inventory Controller** | `inventory_controller` | Products/SKUs manage karna, cycle counts, stock adjustments request/approve, state transitions (`available`/`quarantined`), damage inspection, replenishment. |
| **Receiving Operator** | `receiving_operator` | Gate/dock par aaya maal receive karna (GRN), putaway karke shelf par rakhna, RMA return intake scan karna. |
| **Picking Operator** | `picking_operator` | Mobile Scan se pick tasks/waves complete karna, packing karna, dispatch loading confirm karna, internal movements karna. |
| **Viewer / Auditor** | `viewer` | Sirf read-only monitoring aur reports/audit logs dekhna; koi data change nahi kar sakta. |
| **Client User** | `client_user` | Sirf `/portal` par login karke apna stock, orders, ASNs, returns, documents aur finalized PDF billing statements dekhna/submit karna. |

---

## 4. Simple Hinglish WMS Glossary (Actual Software Context Mein)

- **SKU (Stock Keeping Unit):** Har unique product ki pehchan (e.g. `TRN-SKU-001` — "Training Ceramic Mug 350ml"). `WH-03` (`products` table) mein store hota hai.
- **UOM (Unit of Measure):** Product kis unit mein gina jaata hai — base unit (`unit`, `kg`, `litre`) aur packaging UOM (`inner_pack`, `carton`, `pallet`) with conversion factor (`product_uoms`).
- **GRN (Goods Receipt Note):** Jab truck se maal dock par aata hai aur operator uski ginti karke verify karta hai, toh `WH-04` mein ek `receipt` (GRN) banta hai. Complete hone par GRN immutable (lock) ho jaata hai.
- **Putaway:** Receiving dock se maal utha kar warehouse ke actual storage rack ya bin mein rakhne ka process (`WH-05`). Jab putaway placement post hoti hai, tabhi stock `WH-06` inventory mein add hota hai!
- **Inventory Ledger (`inventory_ledger_entries`):** Bank passbook jaisa immutable record. Jab bhi stock badhta, ghatta, move, reserve, ya pick hota hai, ek `+` ya `-` entry ledger mein likhi jaati hai, aur usi ke sum se `inventory_balances` update hota hai.
- **Allocation & Reservation:** Jab client ka outbound order confirm hota hai (`WH-08`), system available stock mein se utni quantity us order ke liye **lock (reserve)** kar deta hai taaki koi aur order wo stock na le le.
- **Wave Picking:** Alag-alag orders ko ek saath group karke (`Batch` ya `Cluster` tote cart) pick karna taaki picker ko baar-baar ek hi aisle mein na jaana pade (`wave` module + `ScanPickingPage`).
- **Replenishment:** Jab forward-pick bin (chhota picking bin) khali hone lagta hai, toh bulk reserve rack se wahan maal shift karne ka task (`WH-07` / `replenishment`).
- **Cycle Count:** Poora warehouse band kiye bina, chhote-chhote batches mein shelf par rakhe stock ki physical ginti karke system balance se match karna (`WH-06` + `countGovernance`).
- **RMA (Return Merchandise Authorization):** Customer ya courier (RTO) se wapas aane wale maal ka official return record (`WH-12`).
- **3PL Billing & Rate Card:** Client ke saath tay hue rates (`rate_card_rules` — e.g. ₹5/unit receiving, ₹1.5/unit/day storage) ke hisaab se operational events ko billable charges mein badalna (`WH-13`).
