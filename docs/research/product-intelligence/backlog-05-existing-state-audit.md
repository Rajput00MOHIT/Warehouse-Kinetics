# Backlog 05 (`R01`, `DM-02`) — Product & Packaging Intelligence: Existing-State Audit

**Canonical Task Number:** Task #44 (next available after Task #43 Backlog 04)  
**Source References:** `R01`, `DM-02`  
**Audit Date:** 2026-12-01

---

## 1. Repository & Canonical Register Verification

- Verified `docs/roadmap/phase-status-and-roadmap.md`: Tasks #39 (`WMS-WORK01`), #40 (`DM10-01`/`DM10-02`), #41 (Backlog 02), #42 (`WMS-WORK01` Phase 2), and #43 (Backlog 04 · `DM04-02`) are complete. **Task #44** is the next available canonical task number.
- Verified `docs/research/wms-complete-functional-benchmark-and-gap-checklist.md` §3.2 (`DM-02`): confirms `WH-03` has base UOM + single multiplier, barcodes, and lot/serial/expiry flags, while multi-level packaging hierarchy (TI-HI, parent-child levels), handling/storage intelligence, and data quality validation are gaps.

---

## 2. Classification of Existing vs. Missing Capabilities

### A. Already Implemented (`WH-03` & Consumers)
1. **Product Master (`products` table, `wh03.*`, `product.contract.ts`):**
   - `id`, `client_id`, `sku_code`, `client_sku`, `name`, `description`, `category`, `base_uom` (`unit`, `kg`, `litre`), `status` (`draft`, `active`, `discontinued`), `environment_type`, `hazard_class`, `picking_rule` (`FIFO`, `FEFO`, `LIFO`), `track_batch`, `track_serial`, `track_expiry`, `shelf_life_days`, `min_remaining_shelf_life_days`, `weight_kg`, `length_cm`, `width_cm`, `height_cm`, `is_fragile`, `is_stackable`, `allow_rotation`, `discontinuation_reason`.
2. **Flat UOM Multipliers (`product_uoms`):**
   - Supports `unit`, `kg`, `litre`, `inner_pack`, `carton`, `pallet` with `base_quantity_multiplier`, `weight_kg`, `length_cm`, `width_cm`, `height_cm`, `is_base`.
3. **Multi-Barcode Resolution (`product_barcodes` & `/api/v1/products/lookup/barcode`):**
   - Supports `EAN13`, `UPC`, `GTIN14`, `CODE128`, `INTERNAL` per `(client_id, barcode_value)` with `uom_code` and `is_primary`, consumed by `@ops/web` and `@ops/scan-web`.
4. **CSV Import (`wh03.import.ts`, `ProductImportDrawer.tsx`):**
   - Preview and commit endpoints (`/api/v1/products/import/preview`, `/api/v1/products/import/commit`) with duplicate detection and row-level validation.
5. **Operational Consumers:**
   - `WH-05` putaway enforces `environment_type` and `hazard_class` against zone configuration.
   - `Task #40` 3D cartonization reads `length_cm`, `width_cm`, `height_cm`, `weight_kg`, `is_fragile`, `is_stackable`, `allow_rotation`.

### B. Partially Implemented (Extendable)
1. **Product Identity & Physical Attributes:** Missing `brand`, `product_type` (`standard`, `variant`, `kit`, `catch_weight`), `parent_product_id`, `variant_attributes`, `external_identifiers`, `net_weight_kg`, `gross_weight_kg`, `crush_resistance_kg`.
2. **Barcode Types:** Missing `ISBN` and `SSCC` in `BarcodeTypeSchema` and `product_barcodes` check constraint.
3. **Handling & Storage Attributes:** Only `is_fragile`, `is_stackable`, `allow_rotation`, `environment_type`, and `hazard_class` exist; missing structured handling flags (`is_heavy`, `is_oversized`, `keep_upright`, `do_not_stack`, `max_stack_layers`, `is_liquid`, `is_leak_sensitive`, `is_temperature_sensitive`, `is_moisture_sensitive`, `is_light_sensitive`, `is_high_value`, `is_restricted_handling`, `is_nestable`) and storage ranges (`storage_temp_min_c`, `storage_temp_max_c`, `humidity_min_pct`, `humidity_max_pct`, `is_food_grade`, `requires_secure_storage`, `segregation_group`).
4. **Web & Mobile UI:** `ProductsListPage.tsx` and `ProductDetailPage.tsx` exist and should be extended (not duplicated) with Packaging Hierarchy, Handling & Storage, Data Quality, and Change History tabs. `scan-web` should enrich barcode lookup with handling/storage/packaging intelligence without allowing mobile master-data mutation.

### C. Missing Capabilities (To Implement in Task #44)
1. **Multi-Level Packaging Hierarchy (`product_packaging_levels`):** Explicit parent-child packaging levels (`each`, `inner_pack`, `bundle`, `case`, `master_carton`, `pallet`, `container`) with `parent_packaging_id`, `child_qty`, computed `total_base_qty`, TI-HI (`ti_layers`, `hi_per_layer`), `packaging_material`, dimensions/weight, `barcode_value`, circular-hierarchy prevention, and non-destructive historical integrity.
2. **Product Data Quality & Validation Engine (`product_quality_issues` / on-demand evaluator):** Classifies `blocking`, `warning`, and `informational` issues across SKU, barcode, dimensions/weight, packaging hierarchy, handling/storage compatibility, and client mapping, with revalidation and explanation.

### D. Explicitly Outside Task #44
- Catch-weight dual-UOM inventory ledger tracking (requires `WH-06` ledger schema changes; deferred).
- BOM kitting assembly/disassembly work orders (requires production/kitting module; deferred).
- Replacement inventory ledger, replacement cartonization engine, replacement slotting/replenishment engines, or full HazMat regulatory compliance engine.

### E. Product Owner Decisions Confirmed / Locked
- `WH-03` remains the single authoritative owner of product master data; metadata updates never alter `WH-06` stock quantities.
- Missing optional dimensions/weights are flagged as `warning` in Data Quality and never silently treated as `0` in 3D cartonization (preserving Task #40 behavior).
- Existing active products are not retroactively blocked; Data Quality validation provides actionable severity levels (`blocking` for invalid/circular/duplicate/negative values, `warning` for missing recommended dimensions/barcodes).
