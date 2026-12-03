# 03 — Employee Onboarding, Login, IDs, Passwords & RBAC Guide

Yeh section batata hai ki aapke actual software mein accounts kaise bante hain, passwords kaise handle hote hain, aur 10 roles ki exact powers kya hain.

---

## A. Initial Access & Account Creation Reality Check

### 1. Pehla Admin Account Kaise Banta Hai?
- Current implementation mein **koibhi self-registration (`/register`) ya public signup screen nahi hai**.
- Internal employees (Admin, Owner, Manager, Supervisor, Finance, Operators, Viewer) banane ke liye **Web UI mein koi "Users / Employees" page ya `/api/v1/users` API endpoint abhi exist nahi karta** *(yeh ek verified product gap hai — `12-known-gaps-and-unimplemented-features.md` dekhein)*.
- **Abhi internal accounts kaise bante hain?**
  - Development/Training environment mein `backend/src/db/seed.ts` (`npm run seed --workspace=@ops/api`) ya direct database script se bante hain.
  - **Sirf `client_user` (Client Portal users)** ke liye Web UI aur API exist karta hai: **Client Portal (`/portal`) -> `Manage Portal Users` drawer -> `POST /api/v1/portal/memberships`**.

### 2. Login Kaise Hota Hai?
- **Web App (`@ops/web`):** `http://localhost:5173/login`
- **Mobile Scan (`@ops/scan-web`):** `/login`
- **Backend Endpoint:** `POST /api/v1/auth/login` (`LoginRequestSchema`: `email` + `password`).
- **Session & Security:**
  - Password database mein **never plain-text** store hota — `backend/src/modules/auth/password.ts` Node `crypto.scrypt` (`N=16384, r=8, p=1, keyLen=64`, 16-byte random salt) use karta hai.
  - Login hone par backend 12-hour session (`sessions` table) banata hai, `ops_session` httpOnly cookie + `x-csrf-token` set karta hai, aur API clients ke liye `bearerToken` return karta hai.
  - **Admin kisi bhi existing employee ka stored password dekh nahi sakta** (kyunki `scrypt` one-way hash hai).

---

## B. Client Portal User Creation Screen (Verified Fields)

**Kaun bana sakta hai?** `PORTAL_ADMIN_ROLES` = `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`.  
**Kahan?** Web App -> `/portal` -> **Manage Portal Users** button (`CreatePortalMembershipSchema`):

| Field | Example Value | Explanation | Required? |
|---|---|---|---|
| `Email` | `client@trn.local` | Client user ka login email (`users.email`) | Required (agar existing `userId` select nahi kiya) |
| `Full Name` | `Training Client Admin` | User ka display name (`users.full_name`) | Required (new user ke liye, min 2 chars) |
| `Password` | `OpsDev@2026!` | Initial password (min 8, max 128 chars, `scrypt` hashed) | Required (new user ke liye) |
| `Client` | `TRN-CLIENT-01` | Kis client ka data yeh user dekh/manage kar payega (`user_client_scopes.client_id`) | Required |
| `Client Role` | `admin` / `member` / `viewer` | Client portal ke andar sub-role (`admin` = full, `member` = create orders/ASNs/RMAs, `viewer` = read-only) | Required (default `member`) |

**Disable / Reactivate / Revoke:**
- Client portal memberships ko `/portal` -> Manage Portal Users drawer mein **Activate / Deactivate** (`PATCH /api/v1/portal/memberships/:membershipId` -> `isActive: true/false`) ya **Revoke** (`DELETE`) kiya ja sakta hai.
- Internal employees ke `users.is_active` toggle karne ka UI/API abhi exist nahi karta (DB level par hota hai).
- **Password Reset / Temp Password / First-Login Force Change:** Current implementation mein **Not Implemented**.

---

## C. Sabhi 10 Canonical Roles & Exact Permission Matrix

Yeh matrix `packages/contracts/src/common/roles.ts` se 100% verified hai:

| Canonical Role | Landing Page | Web Access | Mobile Scan Access | Main Capabilities (Kya Kar Sakta Hai) | Restricted Actions (Kya NAHI Kar Sakta) |
|---|---|---|---|---|---|
| `warehouse_admin` | `/dashboard` | All operational + `/integrations` + `/dev*` | All scan screens | Full system & master setup, portals, integrations (`WH-15` manage), labels, overrides | Self-approval jahan non-self rule hai (e.g. own contract/adjustment/discrepancy) |
| `warehouse_owner` | `/dashboard` | Read across all + Approvals | No (Read/Approve focus) | Contracts approve (`WH-02`), Billing approve/finalize (`WH-13`), Damage approve, Reports (`WH-14`) | Warehouse/Location create/edit (`WH-01` write), Orders/Picking/Packing execute |
| `warehouse_manager` | `/dashboard` | All operational except `/dev*` | All scan screens | Warehouses, Clients, Products, Inbound, Outbound, Work Dispatch, Billing prepare | Contract approve (`WH-02`), Billing approve/finalize (`WH-13`), `WH-15` Manage |
| `finance_manager` | `/dashboard` | Clients/Contracts, Billing, Reports, Portal Admin, Inventory/Orders (Read) | No | Clients/Contracts write & approve (`WH-02`), Billing prepare/approve/finalize (`WH-13`), Financial Reports (`WH-14`) | Floor operations (Putaway, Picking, Packing, Dispatch, Gate, Labour, Equipment) |
| `operations_supervisor` | `/dashboard` | Operational modules (WH-01 status, Inbound..Dispatch, Work, Gate, Labour, Damage, Reports) | All floor scan screens | Task assign/reassign (`Work`, `Putaway`, `Pick`, `Pack`, `Dispatch`), approve orders/discrepancies/adjustments/damage | Client/Contract write (`WH-02`), Product write (`WH-03`), Billing (`WH-13`) |
| `inventory_controller` | `/dashboard` | Products, Inbound..Dispatch, Inventory, Count Gov, Slotting, Replenishment, Damage, Reports | Receiving, Putaway, Pick, Pack, Cycle Count, Movements, Returns | Product/SKU write (`WH-03`), Stock adjustments, state transfers, cycle counts, replenishment, damage inspect | Warehouse/Location write (`WH-01`), Client/Contract (`WH-02`), Billing (`WH-13`), Gate/Labour manage |
| `receiving_operator` | `/dashboard` | Limited (Inbound, Putaway, Inventory read, Movements, Returns, Gate/Labour/Equip/Labels/Damage) | `/receiving`, `/inbound-palletize`, `/putaway`, `/movements`, `/returns`, `/product-lookup`, `/location-check` | Dock receiving (GRN lines), putaway execution, internal movements, RMA intake, gate/equip execute, report damage | Master setup, Order management, Picking/Packing/Dispatch, Billing, Approvals |
| `picking_operator` | `/dashboard` | Limited (Putaway, Movements, Picking, Packing, Dispatch, Gate/Labour/Equip/Labels/Damage) | `/putaway`, `/picking`, `/packing`, `/dispatch`, `/movements`, `/product-lookup`, `/location-check` | Picking, Wave batch picking, Packing, Dispatch loading, Putaway, Movements, Carrier execute | Master setup, Receiving (`WH-04`), Orders create/approve (`WH-08`), Billing, Approvals |
| `viewer` | `/dashboard` | Read-only operational + Reports | No | View dashboards, lists, audit logs, reports (`WH-14` operational) | Koi bhi create, edit, approve, scan, ya state-change action |
| `client_user` | `/portal` | **Sirf `/portal`** | No (redirected/blocked) | Apne assigned `clientIds` ka stock, orders, ASNs, returns, PDF statements aur notifications dekhna/submit karna (based on `clientRole`) | Kisi bhi internal warehouse screen (`/dashboard`, `/inventory`, `/billing`, etc.) ya doosre client ka data |

---

## D. Account vs Role vs Scope vs Task Assignment (Farq Samjhein)

Bahut important distinction:
1. **User Account (`users`):** Employee ki identity (`email`, `full_name`, `password_hash`, `is_active`).
2. **System Role (`user_roles`):** Software mein kya permissions hain (e.g. `picking_operator`).
3. **Warehouse Scope (`user_warehouse_scopes` & `has_global_warehouse_access`):** Employee kis warehouse ka data dekh/chala sakta hai (e.g. sirf `WH-BLR-01` ya Global).
4. **Client Scope (`user_client_scopes`):** Sirf `client_user` ke liye — kaunse client ka data aur kaunsa `clientRole` (`admin`/`member`/`viewer`).
5. **Work / Task Assignment (`work_items`, `putaway_tasks.assigned_to`, `pick_tasks.assigned_to`, etc.):** Daily floor par **kaunsa specific task** (e.g. `PCK-001`) kis employee ko diya gaya hai.
   - **Important:** Role milne ka matlab yeh nahi ki employee ko task apne aap mil gaya. Supervisor `/work` (ya module detail page) se task assign karta hai, ya employee Mobile Scan par **Claim** button dabakar unassigned (`pending`) task khud le sakta hai!
   - **Labour Eligibility Check (`work.service.ts`):** Jab supervisor `/work` se task assign karta hai, toh system check karta hai ki employee active shift par hai ya nahi aur uski `workforce_profiles` skill/capacity match hoti hai ya nahi (`WMS-LABOUR01`).
