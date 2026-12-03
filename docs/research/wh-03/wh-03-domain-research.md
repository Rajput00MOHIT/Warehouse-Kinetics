# Module 03 · Product & Master Data (WH-03) — Domain Research, Workflows & Business Rules

**Module / Process ID:** Module 03 / WH-03  
**Process Name:** Product and SKU Master  
**Master Process Register Position:** #3 (Critical Priority — immediately following `WH-02 Client and contract setup` and preceding `WH-04 Inbound planning` / `WH-06 Receiving`)  
**Current Phase / Step:** Phase B · Step 01 — Product Workflows, UX & Business Rules  
**Status:** Phase A Research Approved · Phase B Workflow Design Ready for Review (Do Not Implement Until Approved)  
**Linked Documents:**
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
- [ux-master-instructions.md](file:///Users/webkorps/Desktop/new%20product/docs/design/ux-master-instructions.md)
- [api-conventions.md](file:///Users/webkorps/Desktop/new%20product/docs/architecture/api-conventions.md)
- [warehouse-operations-deep-dive-workbook.md](file:///Users/webkorps/Desktop/new%20product/docs/research/warehouse-operations-deep-dive-workbook.md)
- [wh-01-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-01/wh-01-domain-research.md)
- [wh-02-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-02/wh-02-domain-research.md)

---

## Epistemic Labeling

- **VERIFIED EXISTING IMPLEMENTATION:** Directly observed in repository source files, migrations, contracts, or UI.
- **DOMAIN RESEARCH:** Operational reality and WMS domain requirements derived from 3PL/fulfillment warehouse workflows and the deep-dive workbook.
- **PROPOSED DESIGN / DECISION:** Concrete workflow, UX, or business-rule recommendation for Module 03, pending product-owner review.
- **UNRESOLVED QUESTION (`OQ-WH03-*`):** Open decision with a documented recommendation that **still requires explicit product-owner approval** before Phase C schema/migration planning.

---

## 1. Existing-State Audit Findings (Verified Implementation)

- **Platform & Identity (Module 00 — Verified):**
  - PostgreSQL-backed sessions (`ops_session` `HttpOnly` cookie + `x-csrf-token` + optional `Bearer`) are implemented in [0005_auth_users_sessions.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0005_auth_users_sessions.sql) and [auth.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/middleware/auth.ts).
  - Canonical roles (`RoleSchema`) are defined once in [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts): `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, `viewer`.
  - `RequestPrincipal` carries `hasGlobalWarehouseAccess: boolean` and `warehouseIds: string[]`; `assertWarehouseScope` in [auth.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/middleware/auth.ts) enforces warehouse access on the backend.
  - Immutable `audit_logs` supports `warehouse_id = NULL` for global entities ([0004_wh02_wh01_client_fk_conversion.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0004_wh02_wh01_client_fk_conversion.sql)). `AuditEntityTypeSchema` in [audit.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh01/audit.contract.ts) currently enumerates `'warehouse' | 'zone' | 'location' | 'client' | 'client_contract'` and will need `'product'` added in Phase D.
- **Warehouse & Location (WH-01 — Verified):**
  - [zone.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh01/zone.contract.ts) defines `EnvironmentTypeSchema` (`ambient`, `chilled`, `frozen`, `climate_controlled`) and `HazardClassSchema` (`non_hazardous`, `flammable`, `corrosive`, `fragile`, `high_value`).
  - [location.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh01/location.contract.ts) defines `CapacityEnforcementSchema` (`strict`, `advisory`, `none`), `WeightUnitSchema` (`kg`, `g`, `lb`), `DimensionUnitSchema` (`cm`, `m`, `in`), and `UnitOfMeasureSchema` (`unit`, `carton`, `pallet`).
- **Client & Contract (WH-02 — Verified):**
  - [0003_wh02_client_contract_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0003_wh02_client_contract_setup.sql) and [client.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh02/client.contract.ts) define `clients` (`onboarding | active | suspended | offboarded`) and `client_warehouse_allocations` (`(client_id, warehouse_id)`, `is_active`, `ownership_rule`).
  - As verified in [wh02.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh02/wh02.service.ts), `clients` are currently global entities, while allocations and contracts are `(client_id, warehouse_id)`-scoped.
- **Frontend & UX Patterns (Verified):**
  - [AppShell.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/layouts/AppShell.tsx) renders role-filtered operational modules (`/warehouses`, `/clients`) with `AuthProvider` and `ProtectedRoute`.
  - [ClientsListPage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/clients/ClientsListPage.tsx) establishes the standard pattern: `AppShell` + `TableToolbar` + `DataTable` + `Pagination` + `Drawer` for creation + `ConfirmationDialog` for status changes.
- **Product Master Gap (Verified):** No `products`, `product_barcodes`, or `product_uoms` tables, contracts, API routes, or UI pages exist yet.

---

## 2. Actor and Permission Matrix (RBAC & Warehouse Scope)

### 2.1 Role-to-Action Matrix (`RoleSchema` — No Roles Added or Removed)

Mapped strictly to the 9 canonical roles in [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts). **Backend middleware (`requireRole` + scope checks) is always authoritative**; frontend visibility (`hasAnyRole`) only hides unavailable actions to keep the workspace clean.

| Canonical Role | View Products | Create Product | Edit Product | Import CSV | Activate / Discontinue | Operational Rationale |
|---|---|---|---|---|---|---|
| `warehouse_admin` | Yes | Yes | Yes | Yes | Yes | Full platform & master-data administration |
| `warehouse_manager` | Yes | Yes | Yes | Yes | Yes | Manages warehouse readiness, storage compatibility, and catalog onboarding |
| `inventory_controller` | Yes | Yes | Yes | Yes | Yes | Primary owner of SKU identity, tracking flags, UoM integrity, and lifecycle |
| `operations_supervisor` | Yes | No | No | No | No | Needs read visibility into handling/tracking rules on the floor |
| `receiving_operator` | Yes | No | No | No | No | Needs SKU, barcode, and carton-to-unit conversion lookup at dock |
| `picking_operator` | Yes | No | No | No | No | Needs SKU, barcode, fragile/hazard flags, and picking rule visibility |
| `finance_manager` | Yes | No | No | No | No | Needs SKU/UoM/dimension visibility for `WH-02`/`WH-20` billing checks |
| `warehouse_owner` | Yes | No | No | No | No | Executive read visibility without mutating master data |
| `viewer` | Yes | No | No | No | No | Read-only audit/reporting access |

**Proposed Contract Groups:**
- `WH03_READ_ROLES`: All 9 canonical roles (`RoleSchema.options`).
- `WH03_WRITE_ROLES`: `['warehouse_admin', 'warehouse_manager', 'inventory_controller']`.
- `WH03_IMPORT_ROLES`: `['warehouse_admin', 'warehouse_manager', 'inventory_controller']`.
- `WH03_STATUS_ROLES`: `['warehouse_admin', 'warehouse_manager', 'inventory_controller']`.

### 2.2 Warehouse-Scoped Access Model

**PROPOSED DESIGN (linked to `OQ-WH03-05`):**
Products are **client-owned** (`products.client_id → clients.id`), whereas users in `Module 00` are scoped via `hasGlobalWarehouseAccess` and `warehouseIds`:
- **Global Users (`hasGlobalWarehouseAccess = true`):** Can view (and, if in `WH03_WRITE_ROLES`, mutate) products across all clients.
- **Warehouse-Scoped Users (`hasGlobalWarehouseAccess = false` with `warehouseIds.length > 0`):** Can view/mutate products **only for clients that have an active `client_warehouse_allocations` row (`is_active = true`) in at least one of the user's assigned `warehouseIds`**.
- **Unassigned Users (`hasGlobalWarehouseAccess = false` and `warehouseIds = []`):** Default-deny — product list returns 0 rows, and direct `GET`/`POST`/`PATCH` on any client/product returns `403 PERMISSION_DENIED`.
- **Cross-Client/Unauthorized Rejection:** Any attempt by a scoped user to create, edit, import, or read a product belonging to an unallocated client is rejected by the backend service layer with HTTP `403 PERMISSION_DENIED`.

---

## 3. Product Catalog Information Architecture (UX)

Aligned with [ux-master-instructions.md](file:///Users/webkorps/Desktop/new%20product/docs/design/ux-master-instructions.md) and `@ops/ui`:

### 3.1 Navigation & Routes
- **Operational Sidebar (`AppShell.tsx`):** Add `Product & Master Data` (`/products`) visible to `WH03_READ_ROLES`.
- **Primary Routes (wrapped in `ProtectedRoute`):**
  - `/products` — Product Catalog Workspace
  - `/products/:productId` — Product Detail Workspace

### 3.2 `/products` — Product Catalog Workspace
- **Header:** Breadcrumbs (`Operations > Product & Master Data`), title `Products & SKUs`, short subtitle, and primary action `Create Product` + secondary action `Import CSV` (both gated on `WH03_WRITE_ROLES`).
- **Toolbar (`TableToolbar`):**
  - Search input: Instant/debounced search across `skuCode`, `clientSku`, `name`, and **exact/prefix `barcodeValue`** (so controllers can scan a barcode directly into the catalog search box).
  - Filters: `Client` selector (scoped to authorized clients), `Status` (`All | Draft | Active | Discontinued`), `Environment` (`All | Ambient | Chilled | Frozen | Climate Controlled`), and `Tracking` (`All | Batch | Serial | Expiry`).
- **Main Content (`DataTable` + `Pagination`):**
  - Columns: `SKU Code` (links to `/products/:productId`), `Product Name`, `Client` (`clientCode`), `Primary Barcode`, `Base UoM`, `Tracking` (compact badges: `Batch`, `Serial`, `Expiry`), `Handling` (`environmentType` / `hazardClass`), `Picking` (`FIFO`/`FEFO`/`LIFO`), `Status` (`StatusBadge`), and row `DropdownMenu` (`Edit`, `Activate`, `Discontinue` — gated on write/status roles).
- **Required UI States:**
  - **Loading:** Table skeleton / `LoadingState`.
  - **Empty (no products):** `EmptyState` explaining how to create or import SKUs for an allocated client.
  - **Empty (filtered):** Clear-filters action.
  - **Error:** `ErrorState` with `Retry`.
  - **Permission Denied:** `403` `ErrorState` on unauthorized direct route/product access, and hidden mutation buttons for read-only roles.

### 3.3 `/products/:productId` — Product Detail Workspace
Structured with `@ops/ui` `Tabs` (matching `WarehouseDetailPage` / `ClientDetailPage`):
1. **Overview & Dimensions:** Client badge, SKU identity (`skuCode`, `clientSku`, `name`, `category`, `description`), dimensions (`lengthCm`, `widthCm`, `heightCm`), `weightKg`, and inline edit drawer/form.
2. **Barcodes & Packaging (UoM):** Primary/alternate barcode table (`barcodeValue`, `barcodeType`, `uomCode`, `isPrimary`) with `Add Barcode` / `Remove Barcode` actions; packaging hierarchy table (`uomCode`, `baseQuantityMultiplier`, carton/pallet dimensions & weight) with `Add UoM Level`.
3. **Storage & Tracking Rules:** `baseUom`, `trackBatch`, `trackSerial`, `trackExpiry`, `shelfLifeDays`, `minRemainingShelfLifeDays`, `pickingRule`, `environmentType`, `hazardClass`, with clear lock indicators when inventory exists.
4. **Audit Log:** Immutable `audit_logs` table for this `productId` (`timestamp`, `action`, `actor`, `reason`, `changes`).

---

## 4. Core Operational Workflows

### 4.1 Workflow A: Product Creation (`Drawer` or Multi-Section Form)
1. **Select Client:** Choose an authorized `Client` (`onboarding` or `active`; `offboarded` clients are blocked).
2. **Product Identity:** Enter `skuCode` (uppercase alphanumeric/dash/underscore, unique per client), `name`, optional `clientSku`, `category`, `description`.
3. **Tracking & Base UoM:** Select `baseUom` (`unit | kg | litre`), `pickingRule` (`FIFO | FEFO | LIFO`), and tracking toggles (`trackBatch`, `trackSerial`, `trackExpiry`). If `trackExpiry = true`, optionally/conditionally enter `shelfLifeDays` and `minRemainingShelfLifeDays`.
4. **Storage & Handling:** Select `environmentType` (default `ambient`) and `hazardClass` (default `non_hazardous`).
5. **Dimensions & Weight:** Enter unit `weightKg` and `lengthCm × widthCm × heightCm` (if any dimension is entered, all three are required).
6. **Primary Barcode & Packaging:** Optionally add primary barcode (`barcodeValue`, `barcodeType`) and packaging conversions (`carton = N × baseUom`, etc.).
7. **Save Mode:**
   - **Save as Draft (`draft`):** Permitted even if dimensions, weight, or barcodes are not yet finalized.
   - **Save & Activate (`active`):** Transitions directly to `active` if activation validation passes (per `OQ-WH03-02`).

**Field Classification Summary:**
- **Mandatory:** `clientId`, `skuCode`, `name`, `baseUom`, `status`, `environmentType`, `hazardClass`, `trackBatch`, `trackSerial`, `trackExpiry`, `pickingRule`.
- **Conditional:** `shelfLifeDays` / `minRemainingShelfLifeDays` (when `trackExpiry = true`); all 3 dimensions (`lengthCm`, `widthCm`, `heightCm`) when any dimension is given; dimensions/weight/barcode at activation (pending `OQ-WH03-02`).
- **Optional:** `clientSku`, `category`, `description`, alternate barcodes, packaging hierarchy (`inner_pack`, `carton`, `pallet`).
- **Deferred (Out of Phase 1):** `hsnCode`, `gstRate`, `mrp`, `costPrice`, numeric `temperatureMinC`/`temperatureMaxC`, product images, kitting/BOM, variant matrices.

### 4.2 Workflow B: Product Editing & Post-Inventory Lifecycle
- **Editable After Activation (`active`):** `name`, `description`, `category`, `clientSku`, `dimensions`, `weightKg`, `shelfLifeDays` / `minRemainingShelfLifeDays`, `environmentType`, `hazardClass`, `pickingRule` (subject to `FEFO` ↔ `trackExpiry` rule), alternate barcodes, and non-base packaging levels.
- **Locked Once Inventory or Operational Transactions Exist:**
  - `clientId`, `skuCode`, `baseUom`, `trackBatch`, `trackSerial`, `trackExpiry`.
  - **Why:** Changing `baseUom` or tracking flags after stock exists corrupts ledger balances and batch/serial stock keys.
  - **Correction Path:** If a tracking flag or `baseUom` was misconfigured before any stock was received, it may be edited; once stock/transactions exist (`WH-06`/`WH-12`), the UI shows these fields as locked with helper text, and the backend rejects changes with `409 CONFLICT`. (Post-stock correction requires inventory write-off/reconciliation or creating a replacement SKU.)
- **Deactivation (`active` → `discontinued`):**
  - Requires `ConfirmationDialog` with mandatory `reason` (min 5 chars).
  - Blocked (`409 CONFLICT`) when active on-hand inventory or open inbound/outbound tasks exist (enforced via ledger/order check hook once `WH-06`/`WH-12`/`WH-14` exist).
- **Reactivation (`discontinued` → `active`):**
  - **Allowed** with mandatory `reason` via `ConfirmationDialog` (e.g., seasonal SKU brought back into catalog), provided the owning client is not `offboarded` and activation validation passes.
- **Auditability:** Every create, field edit, barcode/UoM change, and status transition writes an immutable `audit_logs` record (`entityType = 'product'`, `warehouseId = NULL`, `actorId`, `actorRole`, `previousValue`, `newValue`, `reason`).

### 4.3 Workflow C: Barcode & Identifier Management
- **Primary vs. Alternate:** Each product may designate 1 primary barcode (`isPrimary = true`) and multiple alternate barcodes (`isPrimary = false`), each bound to a `uomCode` (`unit | inner_pack | carton | pallet`) and `barcodeType` (`EAN13 | UPC | GTIN14 | CODE128 | INTERNAL`).
- **Uniqueness & Conflict Detection:** Within a `clientId`, `(clientId, barcodeValue)` must be unique (`409 CONFLICT` on collision). Different clients may share the same manufacturer EAN/UPC (`OQ-WH03-01`).
- **Search Behavior:** Searching by barcode in `/products` returns exact/prefix matches across all barcodes of authorized products, displaying the matched SKU and UoM.
- **Correction & Reuse Policy:**
  - Mis-entered barcodes on a SKU can be removed or corrected (audited) if no active scan/ledger dependency blocks removal.
  - **Deactivated Product Barcode Reuse:** Keeping `(clientId, barcodeValue)` reserved on `discontinued` SKUs prevents ambiguous historical return/audit scans. If a client genuinely needs to reassign an internal barcode from a discontinued SKU to a new SKU, an authorized `inventory_controller` / `warehouse_admin` must explicitly delete/unlink the barcode from the discontinued SKU (audited) before assigning it to the new SKU.

### 4.4 Workflow D: Bulk Product Import (CSV — Phase D · Step 02 Implemented)
- **Format & Limits:** UTF-8 CSV (optional BOM), comma `,` delimiter, RFC-4180 double-quote escaping, max **2 MiB** (`2,097,152` bytes) and **1,000 data rows** per batch.
- **Multi-UOM / Multi-Barcode Grouping:** Rows are grouped by `(clientId, skuCode)`. The first row defines the product attributes (and optionally a UOM/barcode); subsequent rows with the same `skuCode` add additional `uomCode` packaging levels or `barcodeValue` entries without repeating/conflicting product metadata.
- **Required Columns:** `skuCode`, `name` (plus `clientCode` if `clientId` is not supplied in the request body).
- **Optional Columns:** `clientSku`, `description`, `category`, `baseUom` (`unit|kg|litre`, default `unit`), `status` (`draft|active`, default `draft`), `environmentType`, `hazardClass`, `pickingRule` (`FIFO|FEFO|LIFO`), `trackBatch`, `trackSerial`, `trackExpiry`, `shelfLifeDays`, `minRemainingShelfLifeDays`, `weightKg`, `lengthCm`, `widthCm`, `heightCm`, `uomCode`, `uomMultiplier`, `uomWeightKg`, `uomLengthCm`, `uomWidthCm`, `uomHeightCm`, `barcodeValue`, `barcodeType` (`EAN13|UPC|GTIN14|CODE128|INTERNAL`), `isPrimaryBarcode`.
- **Sample CSV:**
  ```csv
  clientCode,skuCode,name,baseUom,status,pickingRule,trackBatch,trackExpiry,shelfLifeDays,weightKg,lengthCm,widthCm,heightCm,uomCode,uomMultiplier,barcodeValue,barcodeType,isPrimaryBarcode
  ACME-IN,TEA-100,Green Tea 100g,unit,active,FEFO,true,true,365,0.125,10,8,5,unit,,8901111111111,EAN13,true
  ACME-IN,TEA-100,,,,,true,true,,,,,,,carton,24,18901111111118,GTIN14,true
  ```
- **Preview & Atomic Commit (`POST /api/v1/products/import/preview` & `POST /api/v1/products/import/commit`):**
  1. **Preview:** Parses CSV, validates headers, Zod/domain rules, precision (`unit` integer-only, `<= 4` decimals for weight/multiplier, `<= 2` decimals for cm), intra-file duplicates, DB conflicts, and client/warehouse scope without mutating DB. Emits `CROSS_CLIENT_BARCODE_MATCH` warnings when a barcode exists on another client. Returns `previewHash` (`SHA-256`) and `eligibleForCommit`.
  2. **Atomic Commit:** Verifies `previewHash`, re-runs full validation and DB conflict detection inside a single PostgreSQL transaction (`withTransaction`), commits all products/UOMs/barcodes all-or-nothing, prevents duplicate replay (`409 CONFLICT`), and writes an immutable `audit_logs` record (`action = 'bulk_import'`, `warehouse_id = NULL`, no raw CSV stored).

---

## 5. Lifecycle, Validation & Business Rules

```mermaid
stateDiagram-v2
    [*] --> draft: Create (incomplete or staged)
    [*] --> active: Create & Activate (passes activation rules)
    draft --> active: Activate (mandatory reason optional / audited)
    active --> discontinued: Discontinue (zero stock & open orders + mandatory reason)
    discontinued --> active: Reactivate (client not offboarded + mandatory reason)
```

### Business Rules (`BR-WH03`)
- **BR-WH03-01:** `(clientId, skuCode)` is unique across all statuses (`draft`, `active`, `discontinued`).
- **BR-WH03-02:** `(clientId, barcodeValue)` is unique per client (`OQ-WH03-01`).
- **BR-WH03-03:** `pickingRule = 'FEFO'` requires `trackExpiry = true` (`400 VALIDATION_ERROR`).
- **BR-WH03-04:** `minRemainingShelfLifeDays` and `shelfLifeDays` require `trackExpiry = true`, and `minRemainingShelfLifeDays <= shelfLifeDays`.
- **BR-WH03-05:** `trackSerial = true` is only permitted when `baseUom = 'unit'` (`400 VALIDATION_ERROR` for `kg`/`litre`).
- **BR-WH03-06:** Dimension triplet rule: if any of `lengthCm`, `widthCm`, `heightCm` is provided, all three must be `> 0`.
- **BR-WH03-07:** UoM `baseQuantityMultiplier` must be `> 0` (and `1` for `baseUom`).
- **BR-WH03-08:** `clientId`, `skuCode`, `baseUom`, `trackBatch`, `trackSerial`, `trackExpiry` are immutable once inventory/transactions exist (`409 CONFLICT`).
- **BR-WH03-09:** Products cannot be created or activated for an `offboarded` client (`409 CONFLICT`).

---

## 6. Proposed Phase 1 Scope vs. Deferred Scope

| In Phase 1 (Module 03) | Deferred (Future Phases) |
|---|---|
| Client-owned Product/SKU master (`draft`, `active`, `discontinued`) | Live inventory balances & ledger (`WH-12`) |
| Primary & alternate barcodes per `(productId, uomCode)` | Inbound ASN/PO & dock receiving (`WH-04`/`WH-06`) |
| Packaging/UoM hierarchy (`unit`, `inner_pack`, `carton`, `pallet`) | Directed put-away engine (`WH-08`) |
| Tracking rules (`trackBatch`, `trackSerial`, `trackExpiry`, shelf-life) | Client Portal self-service SKU submission |
| WH-01-aligned `environmentType`, `hazardClass`, dimensions, weight | India GST fields (`hsnCode`, `gstRate`, `mrp`), kitting/BOM, images, variants |
| Role- & warehouse-scope-enforced API + `/products` & `/products/:productId` UI | Automated ERP/marketplace catalog sync (Shopify/Unicommerce/SAP) |
| Preview-validated CSV bulk import (subject to `OQ-WH03-04`) | Numeric temperature min/max telemetry ranges |

---

## 7. Open Questions: Recommendations & Approval Status

> **Note:** All five `OQ-WH03` items below remain **Pending Product-Owner Approval**.

| ID | Recommendation | Operational Reasoning | Downstream Consequences | Alternative & Trade-Off | Status |
|---|---|---|---|---|---|
| **OQ-WH03-01** | **Barcode uniqueness scoped to `(clientId, barcodeValue)`** | Two 3PL clients commonly sell the same retail product with identical EAN-13/UPC. | Unambiguous scanning whenever `clientId` is known (ASN, pick task, client filter); blind dock scans without client context must disambiguate client. | **Global uniqueness:** Simpler blind scanning, but breaks multi-client 3PL onboarding whenever two clients carry the same FMCG/electronics brand. | **Pending Approval** |
| **OQ-WH03-02** | **Dimensions, weight & barcode optional in `draft`, recommended (not hard-blocked) for `active` except when strict-capacity put-away is used** | Allows operations to onboard urgent catalogs quickly without blocking on missing tape-measure/scale data, while still catching missing dims before `strict` bin put-away. | `WH-08` must treat missing product dims/weight as a put-away warning/exception for `strict` bins. | **Hard-require dims/weight/barcode for `active`:** Higher data completeness upfront, but stalls receiving when a client sends an incomplete catalog. | **Pending Approval** |
| **OQ-WH03-03** | **Support `baseUom` = `unit`, `kg`, `litre` in Phase 1** (with `trackSerial` restricted to `unit`) | Covers discrete fulfillment plus FMCG/food/chemical 3PL clients in India that stock by weight or volume. | `WH-12` ledger and `WH-06` receiving must support decimal quantities for `kg`/`litre` (or integer-only for `unit`). | **`unit` only:** Simpler integer-only ledger, but excludes bulk/weight-tracked 3PL clients. | **Pending Approval** |
| **OQ-WH03-04** | **Include preview-validated CSV bulk import in Module 03 Phase 1** (as a bounded step after core CRUD) | Real 3PL clients onboard 100–5,000+ SKUs at once; manual one-by-one Drawer entry is unusable for go-live. | Adds a dry-run preview + commit endpoint and CSV upload UI step to Module 03. | **Defer to Phase 2:** Faster initial Module 03 delivery, but blocks realistic client catalog onboarding. | **Pending Approval** |
| **OQ-WH03-05** | **Warehouse-scoped users see/mutate products only for clients allocated to their `warehouseIds`** (global users see all) | Aligns with `Module 00` `RequestPrincipal` and `WH-02` `client_warehouse_allocations` so warehouse-A staff cannot view/edit warehouse-B-only client catalogs. | Newly created clients must have a `client_warehouse_allocations` row before warehouse-scoped controllers can manage their SKUs. | **Global read/write for all authenticated users:** Simpler queries, but leaks confidential client catalogs across isolated warehouse teams. | **Pending Approval** |

---

## 8. Downstream Module Dependencies

- **Receiving (`WH-06`):** Uses `status = 'active'`, `barcodes[]`, `packagingHierarchy[]`, `trackBatch`, `trackSerial`, `trackExpiry`, and `minRemainingShelfLifeDays` to drive dock scan verification, carton-to-unit conversion, and mandatory capture prompts.
- **Putaway (`WH-08`):** Uses `environmentType`, `hazardClass`, `dimensions`, `weightKg`, and `packagingHierarchy[]` to match WH-01 Zones and validate Location capacity (`strict`/`advisory`).
- **Inventory (`WH-12`):** Uses `baseUom`, `trackBatch`, `trackSerial`, and `trackExpiry` to define immutable stock-ledger keys.
- **Fulfillment (`WH-14`):** Uses `pickingRule` (`FIFO`/`FEFO`/`LIFO`), `barcodes[]`, `packagingHierarchy[]`, `hazardClass`, `dimensions`, and `weightKg` for allocation order, scan verification, and packing/carrier weight.
- **Returns:** Uses `clientId`, `barcodes[]`, and tracking flags to identify returned goods and enforce serial/batch/expiry inspection before restock vs. quarantine.
- **Billing (`WH-20`):** Uses `clientId`, `baseUom`, `packagingHierarchy[]`, `dimensions`, and `weightKg` to convert ledger stock into `WH-02` `rate_card_rules` billing units (pallet/carton/cbm/kg).

---

## 9. Workflow Design Acceptance Criteria (`AC-WH03-WF`)

- **AC-WH03-WF-01:** `/products` provides client, status, environment, and tracking filters plus SKU/barcode search, with loading, empty, error, and permission-denied states.
- **AC-WH03-WF-02:** Product creation supports `draft` and `active` flows with inline validation for FEFO/expiry, shelf-life bounds, dimension triplets, and serial-vs-bulk UoM guards.
- **AC-WH03-WF-03:** Structural fields (`clientId`, `skuCode`, `baseUom`, `trackBatch`, `trackSerial`, `trackExpiry`) lock once inventory/transactions exist, while non-structural edits and `active` ↔ `discontinued` transitions require audit logging (and mandatory reason on status change).
- **AC-WH03-WF-04:** Barcode management enforces intra-client uniqueness (`409 CONFLICT`), supports primary/alternate UoM barcodes, and prevents silent reuse on discontinued SKUs.
- **AC-WH03-WF-05:** RBAC and warehouse-scope rules hide unauthorized actions on the frontend and enforce `401`/`403` authoritatively on the backend.
