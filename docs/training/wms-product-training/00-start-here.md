# WMS Product Training & Operational User Manual — Start Here

**Platform:** Warehouse Operations Platform (`warehouse-ops-platform`)  
**Apps:** Web Admin & Operations (`@ops/web` — `http://localhost:5173`), Mobile Scan (`@ops/scan-web`), Backend API (`@ops/api` — `http://localhost:4000`), PostgreSQL (`warehouse_ops`)  
**Language:** Hinglish (Simple Hindi + English technical terms, 100% repository-verified)  
**Last Verified:** 2026-12-02

---

## Yeh Guide Kisliye Hai?

Agar aap pehli baar is **Warehouse Management System (WMS)** ke saamne baithe hain aur samajhna chahte hain:
1. Ye software **kya karta hai** aur har module ka **kya kaam hai**,
2. **Kaunsa kaam sabse pehle** shuru hota hai (Warehouse -> Client -> Contract -> SKU -> Inbound -> Putaway -> Inventory -> Outbound -> Picking -> Packing -> Dispatch -> Returns -> Billing -> Reports),
3. **Kaunse employee** ko **kaunsa role** milta hai, login kaise hota hai, aur **Web vs Mobile Scan** par kaam kaise hota hai,
4. Ek **real end-to-end warehouse operation** step-by-step kaise chalate hain (exact screen names, buttons, form fields, aur database impact ke saath),

toh ye guide aapke liye **complete practical manual** hai. Ismein koi bhi imaginary field, button, role, ya feature nahi likha gaya hai — sab kuch aapke actual codebase aur live database se verify kiya gaya hai.

---

## Training Environment Quick Access

Aapke local development database (`127.0.0.1:5432/warehouse_ops`) ko safely backup karke clean **TRAINING** dataset ke saath ready kar diya gaya hai.

| Purpose | URL / Value |
|---|---|
| **Web Application (`@ops/web`)** | `http://localhost:5173` |
| **Mobile Scan App (`@ops/scan-web`)** | `npm run dev:scan` (Vite dev server) |
| **Backend API (`@ops/api`)** | `http://localhost:4000/api/v1` |
| **Default Training Password (All Accounts)** | `OpsDev@2026!` |
| **Training Warehouse** | `WH-BLR-01` — Bengaluru Peenya 3PL Hub |
| **Training Client** | `TRN-CLIENT-01` — Training Retail Pvt Ltd |
| **Training Contract** | `TRN-CON-01` (`active`, 7 rate card rules) |
| **Training SKU & Barcode** | `TRN-SKU-001` ("Training Ceramic Mug 350ml") / `8901234567890` (`EAN13`) |

### Training Login Accounts (Sabhi 10 Canonical Roles)

| Email | Role | Scope | Primary App |
|---|---|---|---|
| `admin@ops.local` | `warehouse_admin` | Global (All Warehouses) | Web + Mobile |
| `owner@ops.local` | `warehouse_owner` | Global (All Warehouses) | Web (Read + Approvals) |
| `finance@ops.local` | `finance_manager` | Global (All Warehouses) | Web (Contracts, Billing, Reports) |
| `manager@ops.local` | `warehouse_manager` | `WH-BLR-01` | Web + Mobile |
| `supervisor@ops.local` | `operations_supervisor` | `WH-BLR-01` | Web + Mobile |
| `inventory@ops.local` | `inventory_controller` | `WH-BLR-01` | Web + Mobile |
| `receiver@ops.local` | `receiving_operator` | `WH-BLR-01` | Mobile Scan + Web |
| `picker@ops.local` | `picking_operator` | `WH-BLR-01` | Mobile Scan + Web |
| `viewer@ops.local` | `viewer` | `WH-BLR-01` | Web (Read-Only) |
| `client@trn.local` | `client_user` (`admin`) | `TRN-CLIENT-01` | Web (`/portal` only) |

---

## Reading Order — Kahan Se Shuru Karein?

### Agar aap Owner / Admin / Product Learner hain (Complete Understanding):
1. [01-complete-product-overview.md](./01-complete-product-overview.md) — WMS kya hai, architecture aur glossary
2. [02-module-and-dependency-map.md](./02-module-and-dependency-map.md) — Sabhi modules, unka status aur business dependency order
3. [03-user-onboarding-and-rbac-guide.md](./03-user-onboarding-and-rbac-guide.md) — Employee accounts, passwords, 10 roles aur permissions
4. [04-fresh-training-environment-setup.md](./04-fresh-training-environment-setup.md) — Safe DB reset, backup aur training dataset details
5. [05-complete-end-to-end-warehouse-workflow.md](./05-complete-end-to-end-warehouse-workflow.md) — Har step ki practical training (Setup se Billing/Reports tak)
6. [06-web-and-mobile-scan-training.md](./06-web-and-mobile-scan-training.md) — Web aur Mobile Scan ek saath kaise kaam karte hain
7. [08-practical-data-entry-workbook.md](./08-practical-data-entry-workbook.md) — Khud data enter karke test karne ka 16-exercise workbook

### Agar aap kisi Specific Job Role ko train kar rahe hain:
- Seedha [07-role-based-employee-training.md](./07-role-based-employee-training.md) aur [11-multi-employee-workflow-examples.md](./11-multi-employee-workflow-examples.md) padhein.

### Reference, Printing, Gaps & Troubleshooting:
- [09-label-printing-and-barcode-guide.md](./09-label-printing-and-barcode-guide.md) — Labels, ZPL, SVG, HTML print aur physical printer gap
- [10-data-flow-and-database-reference.md](./10-data-flow-and-database-reference.md) — Module-to-module data flow aur DB tables
- [12-known-gaps-and-unimplemented-features.md](./12-known-gaps-and-unimplemented-features.md) — Verified product gaps, broken/partial cheezein aur external config requirements
- [13-troubleshooting-and-verification-guide.md](./13-troubleshooting-and-verification-guide.md) — Common errors aur verification checklist
