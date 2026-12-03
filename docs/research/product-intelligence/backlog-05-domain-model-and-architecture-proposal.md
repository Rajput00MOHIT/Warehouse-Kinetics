# Backlog 05 (Task #44 · `R01`, `DM-02`) — Domain Model & Architecture Proposal

## 1. Existing-State Audit Findings
`WH-03` already owns `products`, `product_uoms`, `product_barcodes`, `product_media`, CSV import/preview, barcode lookup, and `WH-05` / `Task #40` consumers. Task #44 extends `WH-03` additively without duplicating product master or cartonization.

## 2. Proposed Product Master Extensions (`0037_product_packaging_intelligence.sql`)
- Extend `products` with additive columns:
  - Identity: `brand`, `product_type` (`standard | variant | kit | catch_weight`, default `standard`), `parent_product_id` (self-FK), `variant_attributes` (`jsonb`), `external_identifiers` (`jsonb`).
  - Physical: `net_weight_kg`, `gross_weight_kg`, `crush_resistance_kg`, `is_nestable`.
  - Handling flags: `is_heavy`, `is_oversized`, `keep_upright`, `do_not_stack`, `max_stack_layers`, `is_liquid`, `is_leak_sensitive`, `is_temperature_sensitive`, `is_moisture_sensitive`, `is_light_sensitive`, `is_high_value`, `is_restricted_handling`.
  - Storage profile: `storage_temp_min_c`, `storage_temp_max_c`, `humidity_min_pct`, `humidity_max_pct`, `is_food_grade`, `requires_secure_storage`, `segregation_group`.
- Extend `product_barcodes`: allow `ISBN` and `SSCC` in `chk_product_barcodes_type`.

## 3. Barcode & Identifier Model
- Preserves `(client_id, barcode_value)` uniqueness and deterministic resolution via `/api/v1/products/lookup/barcode`.
- Enriches `BarcodeLookupResult` with `packagingLevel`, `handlingFlags`, and `storageProfile` (backward compatible with existing `scan-web` callers).

## 4. Packaging Hierarchy & UOM Conversion Rules (`product_packaging_levels`)
- New table `product_packaging_levels`:
  - `id`, `product_id`, `client_id`, `packaging_level` (`each | inner_pack | bundle | case | master_carton | pallet | container`), `parent_packaging_id` (self-FK), `child_qty` (`> 0`), `total_base_qty` (`> 0`), `ti_per_layer`, `hi_layers`, `length_cm`, `width_cm`, `height_cm`, `weight_kg`, `packaging_material`, `barcode_value`, `is_stackable`, `keep_upright`, `status` (`active | inactive`), `version`.
- **Cycle & Ambiguity Prevention:** Service walks `parent_packaging_id` ancestors before insert/update to reject self-parenting or cycles (`400`/`422`), and computes `total_base_qty` deterministically from parent chain.
- **Historical Integrity:** Packaging updates never mutate `inventory_balances` or historical `receipt_lines`/`outbound_order_lines`.

## 5. Handling & Storage Attributes
- Enforced on product save (e.g., `storage_temp_min_c <= storage_temp_max_c`, `humidity_min_pct <= humidity_max_pct`, `do_not_stack` incompatible with `max_stack_layers > 1`).
- Exposed to `WH-05` putaway, `WH-09` picking instructions, `WH-10` / Task #40 cartonization, and `scan-web`.

## 6. Product Data Quality Rules
- New service method & endpoint (`GET /api/v1/products/:productId/quality`, `GET /api/v1/products/quality/summary`) computing deterministic issues with severity (`blocking | warning | informational`), `field`, `code`, `message`, and `expectedCorrection`:
  - `blocking`: missing/invalid SKU, negative/zero dimensions or weights when partially supplied, circular packaging hierarchy, `minTemp > maxTemp`, `do_not_stack` conflict.
  - `warning`: missing dimensions (`lengthCm`/`widthCm`/`heightCm`), missing `weightKg`, missing primary barcode, missing handling instructions for fragile/liquid/temp-sensitive items.
  - `informational`: missing brand/category or packaging hierarchy beyond base UOM.

## 7. Import/Export Approach
- Reuses existing `wh03.import.ts` preview/commit pipeline; adds CSV export endpoint (`GET /api/v1/products/export`) for authorized `WH03_READ_ROLES`.

## 8. Operational Integration Contracts
- `Wh03Service.getProductIntelligence(productId, principal)` provides read-only intelligence (identity, packaging hierarchy, handling/storage profile, quality status) to `WH-04`, `WH-05`, `WH-09`, `WH-10`, `WMS-SLOT01`, and `WMS-REPLENISH01`.
- Preserves Task #40 `compute3DCartonizationPlan` inputs without creating a duplicate cartonization engine.

## 9. Frontend & Mobile Scope
- **Web (`@ops/web`):** Extend [ProductDetailPage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/products/ProductDetailPage.tsx) with tabs for **Packaging Hierarchy**, **Handling & Storage**, **Data Quality**, and **Change History**, and add Data Quality summary & CSV export on [ProductsListPage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/products/ProductsListPage.tsx).
- **Mobile (`@ops/scan-web`):** Enrich barcode lookup in `scanApi.ts` and add a read-only **Product Intelligence** lookup panel/route (`/product-lookup`) showing SKU, packaging conversion, handling instructions, storage restrictions, and data quality alerts.

## 10. RBAC Matrix & Backward Compatibility
- Read endpoints (`GET`): `WH03_READ_ROLES`.
- Mutating endpoints (`POST`/`PATCH`/`DELETE`): `WH03_WRITE_ROLES` / `WH03_STATUS_ROLES`.
- All new `products` columns have safe defaults (`NULL` or `false` or `'standard'`), keeping all existing APIs and `WH-03` tests 100% backward compatible.

## 11. Explicit Exclusions
- No replacement inventory ledger, no replacement cartonization engine, no catch-weight dual-UOM ledger, no BOM kitting execution, no HazMat regulatory compliance engine.
