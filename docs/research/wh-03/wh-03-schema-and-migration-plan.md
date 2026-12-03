# Module 03 · Product & Master Data (WH-03) — Schema & Migration Plan

**Module / Process ID:** Module 03 / WH-03  
**Phase / Step:** Phase C · Step 01 — Product Master Schema & Migration Plan  
**Status:** Schema Plan Ready for Review (Do Not Implement Until Approved)  
**Linked Documents:**
- [wh-03-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-03/wh-03-domain-research.md)
- [0001_wh01_warehouse_location_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0001_wh01_warehouse_location_setup.sql)
- [0003_wh02_client_contract_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0003_wh02_client_contract_setup.sql)
- [0004_wh02_wh01_client_fk_conversion.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0004_wh02_wh01_client_fk_conversion.sql)
- [0005_auth_users_sessions.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0005_auth_users_sessions.sql)
- [migrator.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrator.ts)
- [audit.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh01/audit.contract.ts)

---

## 1. Approved Product-Owner Decisions & Schema Clarifications

### 1.1 Product-Owner Decisions (`OQ-WH03`)
- **`OQ-WH03-01` (Approved):** Barcode uniqueness is scoped to `(client_id, barcode_value)`. Cross-client duplicate barcodes are permitted; context-free barcode lookup must explicitly surface cross-client ambiguity and never pick an arbitrary product.
- **`OQ-WH03-02` (Approved):** `draft` products may have incomplete dimensions, weight, and barcode data. `active` products have recommended completeness validation, while `strict` put-away rules may enforce required operational attributes.
- **`OQ-WH03-03` (Approved):** Phase 1 supports `base_uom` values `'unit'`, `'kg'`, and `'litre'`, with explicit quantity precision and conversion rules. Serialized (`track_serial = true`) products are restricted to `'unit'`.
- **`OQ-WH03-04` (Approved):** CSV bulk product import is included in Phase 1, implemented as a bounded step after core product workflows.
- **`OQ-WH03-05` (Approved):** Warehouse-scoped users (`hasGlobalWarehouseAccess = false`) may access products belonging to clients actively allocated to their assigned `warehouseIds`. Global access requires explicit `hasGlobalWarehouseAccess = true`; unassigned scope defaults to deny.

### 1.2 Approved Schema Clarifications
1. **Client Integrity:** `products` defines `CONSTRAINT uq_products_id_client UNIQUE (id, client_id)` and `product_barcodes` enforces `CONSTRAINT fk_product_barcodes_product FOREIGN KEY (product_id, client_id) REFERENCES products(id, client_id) ON DELETE CASCADE`, guaranteeing at the database level that a barcode's `client_id` always matches its owning product's `client_id`.
2. **UOM & Conversion Semantics:** `base_quantity_multiplier` (`NUMERIC(14, 4)`) represents the exact quantity of `base_uom` contained in `1` unit of that packaging UoM. Measurable quantities (`kg`, `litre`) support up to 4 decimal places with half-up rounding; `unit` quantities prohibit fractional values (`scale = 0`), and `track_serial = true` products prohibit both non-`unit` base UoMs and fractional packaging multipliers.
3. **Tracking Combinations & Lifecycle Protection:** `track_batch`, `track_serial`, and `track_expiry` may be combined freely for `base_uom = 'unit'` (while `track_serial = true` is prohibited for `kg`/`litre`, `picking_rule = 'FEFO'` requires `track_expiry = true`, and shelf-life bounds require `track_expiry = true`). Once future inventory/operational modules (`WH-06`/`WH-12`) exist, structural fields (`client_id`, `sku_code`, `base_uom`, `track_batch`, `track_serial`, `track_expiry`) and `active → discontinued` transitions will be protected via a service-layer inventory/order usage check (`409 CONFLICT`) without creating premature inventory tables in `0006`.

---

## 2. Normalization Rationale & Entity Relationship Diagram

### 2.1 Why These 3 Tables (and Not More)
- **`products` (Core Entity):** Holds client ownership, SKU identity, lifecycle status, base UoM, tracking flags (`track_batch`, `track_serial`, `track_expiry`), shelf-life rules, picking rule, WH-01-aligned `environment_type` and `hazard_class`, and base-unit dimensions/weight. Dimensions, weight, tracking, and handling attributes are **embedded** in `products` because they are strictly 1:1 with the product record and queried together on every receiving, put-away, and pick check.
- **`product_uoms` (Normalized 1:N):** Holds packaging/UoM conversion levels (`unit`/`kg`/`litre` base plus `inner_pack`, `carton`, `pallet`) with `base_quantity_multiplier` and optional package-level dimensions/weight.
- **`product_barcodes` (Normalized 1:N):** Holds primary and alternate barcodes per `(product_id, uom_code)` with denormalized `client_id` (enforced via composite FK `(product_id, client_id) → products(id, client_id)`) so PostgreSQL natively enforces `UNIQUE (client_id, barcode_value)` without triggers.
- **Deferred (Not Created in Phase 1):** `inventory_balances`, `inventory_ledger`, `product_variants`, `product_bom_components`, `product_images`.

### 2.2 Entity Relationship Diagram

```mermaid
erDiagram
    CLIENTS ||--o{ CLIENT_WAREHOUSE_ALLOCATIONS : "allocated via"
    WAREHOUSES ||--o{ CLIENT_WAREHOUSE_ALLOCATIONS : "hosts"
    CLIENTS ||--o{ PRODUCTS : "owns"
    PRODUCTS ||--o{ PRODUCT_UOMS : "packaged as"
    PRODUCTS ||--o{ PRODUCT_BARCODES : "identified by"
    PRODUCT_UOMS ||--o{ PRODUCT_BARCODES : "scanned for UoM"

    PRODUCTS {
        uuid id PK
        uuid client_id FK
        varchar sku_code
        varchar client_sku
        varchar name
        text description
        varchar category
        varchar base_uom
        varchar status
        varchar environment_type
        varchar hazard_class
        varchar picking_rule
        boolean track_batch
        boolean track_serial
        boolean track_expiry
        integer shelf_life_days
        integer min_remaining_shelf_life_days
        numeric weight_kg
        numeric length_cm
        numeric width_cm
        numeric height_cm
        text discontinuation_reason
        timestamptz created_at
        timestamptz updated_at
    }

    PRODUCT_UOMS {
        uuid id PK
        uuid product_id FK
        varchar uom_code
        numeric base_quantity_multiplier
        numeric weight_kg
        numeric length_cm
        numeric width_cm
        numeric height_cm
        boolean is_base
        timestamptz created_at
        timestamptz updated_at
    }

    PRODUCT_BARCODES {
        uuid id PK
        uuid product_id FK
        uuid client_id FK
        varchar uom_code
        varchar barcode_value
        varchar barcode_type
        boolean is_primary
        timestamptz created_at
    }
```

---

## 3. Proposed Table Definitions (PostgreSQL 16+)

### 3.1 `products`
- **Purpose:** Authoritative client-owned SKU master record.
- **Lifecycle / Soft-Delete:** Physical rows are never hard-deleted once referenced; lifecycle uses `status IN ('draft', 'active', 'discontinued')`.

| Column | Type | Nullability / Default | Constraints & Notes |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `client_id` | `UUID` | `NOT NULL` | `REFERENCES clients(id) ON DELETE RESTRICT` |
| `sku_code` | `VARCHAR(64)` | `NOT NULL` | Normalized trimmed uppercase; `UNIQUE (client_id, sku_code)` |
| `client_sku` | `VARCHAR(64)` | `NULL` | Optional external ERP/marketplace SKU |
| `name` | `VARCHAR(200)` | `NOT NULL` | Human-readable product title |
| `description` | `TEXT` | `NULL` | Optional operational description |
| `category` | `VARCHAR(80)` | `NULL` | Optional catalog/slotting category |
| `base_uom` | `VARCHAR(16)` | `NOT NULL DEFAULT 'unit'` | `CHECK (base_uom IN ('unit', 'kg', 'litre'))` |
| `status` | `VARCHAR(24)` | `NOT NULL DEFAULT 'draft'` | `CHECK (status IN ('draft', 'active', 'discontinued'))` |
| `environment_type` | `VARCHAR(32)` | `NOT NULL DEFAULT 'ambient'` | `CHECK (environment_type IN ('ambient', 'chilled', 'frozen', 'climate_controlled'))` (WH-01 aligned) |
| `hazard_class` | `VARCHAR(32)` | `NOT NULL DEFAULT 'non_hazardous'` | `CHECK (hazard_class IN ('non_hazardous', 'flammable', 'corrosive', 'fragile', 'high_value'))` (WH-01 aligned) |
| `picking_rule` | `VARCHAR(16)` | `NOT NULL DEFAULT 'FIFO'` | `CHECK (picking_rule IN ('FIFO', 'FEFO', 'LIFO'))` |
| `track_batch` | `BOOLEAN` | `NOT NULL DEFAULT false` | Ledger batch key flag |
| `track_serial` | `BOOLEAN` | `NOT NULL DEFAULT false` | `CHECK (NOT track_serial OR base_uom = 'unit')` |
| `track_expiry` | `BOOLEAN` | `NOT NULL DEFAULT false` | `CHECK (picking_rule <> 'FEFO' OR track_expiry = true)` |
| `shelf_life_days` | `INTEGER` | `NULL` | `CHECK (shelf_life_days IS NULL OR (shelf_life_days > 0 AND track_expiry = true))` |
| `min_remaining_shelf_life_days` | `INTEGER` | `NULL` | `CHECK (min_remaining_shelf_life_days IS NULL OR (min_remaining_shelf_life_days >= 0 AND track_expiry = true))` |
| `weight_kg` | `NUMERIC(12, 4)` | `NULL` | `CHECK (weight_kg IS NULL OR weight_kg > 0)` |
| `length_cm` | `NUMERIC(10, 2)` | `NULL` | `CHECK (length_cm IS NULL OR length_cm > 0)` |
| `width_cm` | `NUMERIC(10, 2)` | `NULL` | `CHECK (width_cm IS NULL OR width_cm > 0)` |
| `height_cm` | `NUMERIC(10, 2)` | `NULL` | `CHECK (height_cm IS NULL OR height_cm > 0)` |
| `discontinuation_reason` | `TEXT` | `NULL` | Populated on `discontinued` transition |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

- **Additional Table-Level `CHECK` Constraints on `products`:**
  - `uq_products_id_client UNIQUE (id, client_id)` — supports composite FK from `product_barcodes`.
  - `chk_products_shelf_life_bounds CHECK (min_remaining_shelf_life_days IS NULL OR shelf_life_days IS NULL OR min_remaining_shelf_life_days <= shelf_life_days)`.
  - `chk_products_dims_complete CHECK ((length_cm IS NULL AND width_cm IS NULL AND height_cm IS NULL) OR (length_cm IS NOT NULL AND width_cm IS NOT NULL AND height_cm IS NOT NULL))`.

### 3.2 `product_uoms`
- **Purpose:** Packaging hierarchy and conversion factors relative to `products.base_uom`. Every product has a base UoM row (`is_base = true`, `base_quantity_multiplier = 1`) created automatically on product creation, plus optional higher-level packaging (`inner_pack`, `carton`, `pallet`).

| Column | Type | Nullability / Default | Constraints & Notes |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `product_id` | `UUID` | `NOT NULL` | `REFERENCES products(id) ON DELETE CASCADE` |
| `uom_code` | `VARCHAR(24)` | `NOT NULL` | `CHECK (uom_code IN ('unit', 'kg', 'litre', 'inner_pack', 'carton', 'pallet'))` |
| `base_quantity_multiplier` | `NUMERIC(14, 4)` | `NOT NULL` | `CHECK (base_quantity_multiplier > 0 AND base_quantity_multiplier <= 1000000)` |
| `weight_kg` | `NUMERIC(12, 4)` | `NULL` | `CHECK (weight_kg IS NULL OR weight_kg > 0)` |
| `length_cm` | `NUMERIC(10, 2)` | `NULL` | `CHECK (length_cm IS NULL OR length_cm > 0)` |
| `width_cm` | `NUMERIC(10, 2)` | `NULL` | `CHECK (width_cm IS NULL OR width_cm > 0)` |
| `height_cm` | `NUMERIC(10, 2)` | `NULL` | `CHECK (height_cm IS NULL OR height_cm > 0)` |
| `is_base` | `BOOLEAN` | `NOT NULL DEFAULT false` | `CHECK (NOT is_base OR base_quantity_multiplier = 1)` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

- **Additional Constraints on `product_uoms`:**
  - `uq_product_uoms_product_code UNIQUE (product_id, uom_code)`
  - `chk_product_uoms_dims_complete CHECK ((length_cm IS NULL AND width_cm IS NULL AND height_cm IS NULL) OR (length_cm IS NOT NULL AND width_cm IS NOT NULL AND height_cm IS NOT NULL))`

### 3.3 `product_barcodes`
- **Purpose:** Primary and alternate optical identifiers mapped to a specific `(product_id, uom_code)` within `client_id`.

| Column | Type | Nullability / Default | Constraints & Notes |
|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` |
| `product_id` | `UUID` | `NOT NULL` | |
| `client_id` | `UUID` | `NOT NULL` | Denormalized for DB-level intra-client uniqueness |
| `uom_code` | `VARCHAR(24)` | `NOT NULL` | |
| `barcode_value` | `VARCHAR(128)` | `NOT NULL` | Normalized trimmed string |
| `barcode_type` | `VARCHAR(24)` | `NOT NULL` | `CHECK (barcode_type IN ('EAN13', 'UPC', 'GTIN14', 'CODE128', 'INTERNAL'))` |
| `is_primary` | `BOOLEAN` | `NOT NULL DEFAULT false` | |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

- **Foreign Keys & Unique Constraints on `product_barcodes`:**
  - `fk_product_barcodes_product FOREIGN KEY (product_id, client_id) REFERENCES products(id, client_id) ON DELETE CASCADE`
  - `fk_product_barcodes_uom FOREIGN KEY (product_id, uom_code) REFERENCES product_uoms(product_id, uom_code) ON DELETE RESTRICT`
  - `uq_product_barcodes_client_value UNIQUE (client_id, barcode_value)`

---

## 4. Indexes

- `idx_products_client_status`: `ON products(client_id, status)` — fast client catalog filtering.
- `idx_products_client_sku`: `ON products(client_id, sku_code)` (covered by `UNIQUE (client_id, sku_code)`).
- `idx_products_env_hazard`: `ON products(environment_type, hazard_class)` — put-away/catalog filtering.
- `idx_product_uoms_product`: `ON product_uoms(product_id)` — packaging lookup.
- `idx_product_barcodes_value`: `ON product_barcodes(barcode_value)` — fast context-free barcode scan lookup across clients (to detect matches & cross-client ambiguity).
- `idx_product_barcodes_product`: `ON product_barcodes(product_id)` — detail view loading.
- `uq_product_barcodes_one_primary`: `CREATE UNIQUE INDEX uq_product_barcodes_one_primary ON product_barcodes(product_id, uom_code) WHERE is_primary = true;` — ensures at most one primary barcode per `(product_id, uom_code)`.

---

## 5. UOM, Quantity Precision & Barcode Rules (Proposed)

### 5.1 SKU & Barcode Normalization
- **SKU Normalization:** Trim whitespace and convert to uppercase (`^[A-Z0-9][A-Z0-9_-]{1,63}$` or aligned with `CodePattern` extended to 64 chars). Case-insensitive collision is prevented because all writes normalize to uppercase before storage.
- **Barcode Normalization:** Trim leading/trailing whitespace; uppercase alphanumeric barcodes (`CODE128`, `INTERNAL`); reject empty strings or control characters.

### 5.2 Barcode Lookup & Ambiguity Resolution (`OQ-WH03-01`)
- **Context-Aware Lookup (`clientId` provided, e.g. ASN/receiving/pick):** Query `WHERE client_id = $1 AND barcode_value = $2`. Returns `0` or `1` deterministic `(product, uomCode)` match.
- **Context-Free Lookup (no `clientId`, e.g. blind dock scan):** Query `WHERE barcode_value = $1` scoped to the user's authorized clients (`hasGlobalWarehouseAccess` or active `client_warehouse_allocations` in `principal.warehouseIds`):
  - `0` matches → `NOT_FOUND` (404).
  - `1` match → `{ resolution: 'exact', match }`.
  - `> 1` matches → `{ resolution: 'ambiguous', matches: [...] }` (HTTP 200 or 409 conflict-disambiguation payload). **Never select an arbitrary first row.**

### 5.3 UOM Precision & Conversions (`OQ-WH03-03`)
- **Base UoMs:** `'unit'`, `'kg'`, `'litre'`.
- **Quantity Precision:**
  - `unit`: Whole integers only in downstream inventory/receiving (`scale = 0`; fractional `unit` quantities rejected).
  - `kg` / `litre`: Up to 4 decimal places (`NUMERIC(14, 4)`), half-up rounding when converting.
- **Packaging Multipliers:** `base_quantity_multiplier > 0` and `<= 1,000,000`. Zero, negative, or non-numeric values are rejected by both Zod (`400 VALIDATION_ERROR`) and DB `CHECK` constraints.
- **Serialized Product Restriction:** When `track_serial = true`, `base_uom` must be `'unit'` (enforced by DB `CHECK`), and any packaging `base_quantity_multiplier` must be an exact whole integer (enforced by Zod/service validation so cartons/pallets convert cleanly to discrete serial numbers).

---

## 6. Client Isolation & Warehouse-Scoped Access (`OQ-WH03-05`)

- Every `products` row has `client_id NOT NULL REFERENCES clients(id) ON DELETE RESTRICT`.
- **Backend Scope Predicate:**
  - If `principal.hasGlobalWarehouseAccess === true`: no warehouse restriction.
  - If `principal.hasGlobalWarehouseAccess === false`:
    - If `principal.warehouseIds.length === 0`: immediate `403 PERMISSION_DENIED` on direct access; empty list (`0` items) on catalog list.
    - Otherwise, SQL queries filter by:
      ```sql
      EXISTS (
        SELECT 1
        FROM client_warehouse_allocations cwa
        WHERE cwa.client_id = p.client_id
          AND cwa.is_active = true
          AND cwa.warehouse_id = ANY($warehouseIds::uuid[])
      )
      ```
  - On `POST /products`, `PATCH /products/:id`, barcode/UoM mutations, and bulk import: service verifies client access against `principal` before mutating (`403 PERMISSION_DENIED` if unauthorized).

---

## 7. Audit Integration

- Update `AuditEntityTypeSchema` in [audit.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh01/audit.contract.ts) to include `'product'`.
- Every product create, update, barcode add/remove, UoM add/update, bulk import, and status transition (`draft` → `active` ↔ `discontinued`) inserts into `audit_logs` via `Wh01Repository.insertAuditLog` inside the same DB transaction:
  - `entity_type = 'product'`
  - `entity_id = product.id`
  - `warehouse_id = NULL` (supported since `0003_wh02_client_contract_setup.sql`)
  - `actor_id = principal.userId`, `actor_role`, `request_id`, `previous_value`, `new_value`, `reason`.
- Existing `audit_logs` rows and immutability triggers (`0002_wh01_audit_immutability_trigger.sql`) remain untouched.

---

## 8. Migration Sequence & Safety Plan

- **Verified Existing Sequence:** `0001` (WH-01) → `0002` (Audit Trigger) → `0003` (WH-02) → `0004` (WH-01 Client FK) → `0005` (Auth Users & Sessions).
- **Proposed Next Migration:** `0006_wh03_product_master.sql`.
- **Dependencies:** Requires `clients` (`0003`), `client_warehouse_allocations` (`0003`), and `audit_logs` (`0001`/`0003`).
- **Execution Safety:** Executed by [migrator.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrator.ts) inside a single transaction with SHA-256 checksum recorded in `schema_migrations`. Historical migrations `0001`–`0005` are **not** modified.
- **Rollback Consideration:** Transactional DDL prevents partial migration failure. Once production `products` rows exist, dropping tables would cause data loss; post-deployment fixes must use forward-recovery migrations (`0007_*`) after taking a verified database snapshot.

---

## 9. Lifecycle & Downstream Integration Points

- **Future Inventory/Order Lock Hook:** When `WH-06` (Receiving), `WH-12` (Inventory), and `WH-14` (Fulfillment) are added, `Wh03Service` will query an `inventoryUsageChecker` / `openOrderChecker` before:
  1. Allowing updates to `base_uom`, `track_batch`, `track_serial`, or `track_expiry` (`409 CONFLICT` once stock/transactions exist).
  2. Allowing `active` → `discontinued` (`409 CONFLICT` when on-hand stock or open tasks exist).
  *(No fake inventory tables or triggers are created in `0006`.)*
- **Downstream Compatibility:**
  - `WH-06` Receiving / `WH-12` Inventory Ledger: `products.id` FK (`ON DELETE RESTRICT`), `base_uom` precision, `track_batch`/`track_serial`/`track_expiry`.
  - `WH-08` Putaway: `products.environment_type` & `hazard_class` match WH-01 `zones` enums directly; `weight_kg` & `length_cm`/`width_cm`/`height_cm` feed WH-01 `locations` capacity checks.
  - `WH-14` Picking / Shipping / Returns / `WH-20` Billing: `picking_rule`, `product_uoms` multipliers, and `product_barcodes` lookup.

---

## 10. Remaining Schema Questions (For Review)

1. **`SQ-WH03-01` (Primary Barcode Scope):** Is `is_primary = true` unique **per `(product_id, uom_code)`** (one primary barcode for unit, one for carton) or **per `product_id`** overall? *(Proposed above: one primary per `(product_id, uom_code)` so both unit and carton can have a primary scan label.)*
2. **`SQ-WH03-02` (UoM Deletion Guard):** Should deleting a non-base `product_uoms` row be blocked if a `product_barcodes` row references it? *(Proposed above: `ON DELETE RESTRICT` on `fk_product_barcodes_uom` so operators must unlink the barcode first.)*

---

## 11. Acceptance Criteria for Schema Review (`AC-WH03-SCHEMA`)

- **AC-WH03-SCHEMA-01:** `products`, `product_uoms`, and `product_barcodes` enforce client isolation (`client_id` FK), `(client_id, sku_code)` uniqueness, and `(client_id, barcode_value)` uniqueness.
- **AC-WH03-SCHEMA-02:** `base_uom` supports `unit | kg | litre`, `track_serial` is DB-restricted to `unit`, `FEFO` is DB-restricted to `track_expiry = true`, and dimension triplets are validated atomically.
- **AC-WH03-SCHEMA-03:** `environment_type` and `hazard_class` match `WH-01` enums without translation.
- **AC-WH03-SCHEMA-04:** `0006_wh03_product_master.sql` preserves all `0001`–`0005` migrations and integrates cleanly with nullable `audit_logs.warehouse_id` and `migrator.ts` checksums.
