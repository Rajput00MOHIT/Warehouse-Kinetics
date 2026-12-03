# Backlog 06 (Task #45 · `R02`, `DM-01`, `DM-05`, `DM-17`) — Capacity & Environmental Architecture Proposal

## 1. Capacity Hierarchy & Usable Capacity Rules
- Uses existing `WH-01` hierarchy (`warehouses` -> `zones` -> `locations`).
- Extends `locations` with:
  - `usable_capacity_pct` (numeric 1..100, default `100.00`)
  - `max_pallets`, `max_cases`, `max_stack_height_cm`, `max_stack_layers`, `is_mixed_sku_allowed` (boolean, default `true`).
- **Usable Capacity Formula:**
  - `usableMaxVolume = maxVolume * (usableCapacityPct / 100)` (if `maxVolume` is null and `lengthVal`/`widthVal`/`heightVal` are present, derives physical volume from dimensions).
  - `usableMaxWeight = maxWeight` (structural weight limit is never inflated; clearance % applies to geometric volume).
- **Occupancy & Utilization (Never Combined Into One Misleading %):**
  - Computed live from `inventory_balances` (`SUM(on_hand_qty_base)` joined with `products.weight_kg` and `products.length_cm * width_cm * height_cm / 1_000_000` m³) plus pending inbound `movement_tasks` (`status IN ('pending', 'in_progress')`) into `destination_location_id` (avoiding double-counting).
  - Returns separate `volumeUtilizationPct`, `weightUtilizationPct`, and `unitUtilizationPct`, plus `hasIncompleteProductDimensions` flag when any stored SKU lacks dimensions/weight.

## 2. Environmental Profiles & Monitoring Foundation
- Extends `zones` and `locations` with optional explicit thresholds:
  - `env_temp_min_c`, `env_temp_max_c`, `env_target_temp_c`
  - `env_humidity_min_pct`, `env_humidity_max_pct`
  - `is_food_grade`, `is_secure_storage`, `allowed_segregation_groups` (`text[]` / `jsonb`).
  - Location overrides zone when specified; otherwise inherits zone profile.
- Adds `environmental_readings` (source, device_id, recorded_temp_c, recorded_humidity_pct, reading_at) and `environmental_violations` (`open`, `acknowledged`, `investigating`, `resolved`, `closed`, `measured_value`, `threshold_min`, `threshold_max`, `acknowledged_by`, `resolved_by`, `resolution_notes`).
- Violations **never** mutate `inventory_balances` automatically; they report affected inventory count via read-only lookup.

## 3. Product-to-Location Compatibility Engine
- Pure deterministic evaluator + DB-backed service (`evaluateCompatibility(warehouseId, locationId, productId, qtyBase)`):
  - Checks: `LOCATION_INACTIVE`, `TEMPERATURE_INCOMPATIBLE`, `HUMIDITY_INCOMPATIBLE`, `FOOD_GRADE_REQUIRED`, `SECURE_STORAGE_REQUIRED`, `SEGREGATION_CONFLICT`, `STACKING_RESTRICTION`, `MAX_WEIGHT_EXCEEDED`, `MAX_VOLUME_EXCEEDED`, `MAX_UNITS_EXCEEDED`, `MIXED_SKU_NOT_ALLOWED`, `PRODUCT_DIMENSIONS_MISSING`, `ENVIRONMENTAL_PROFILE_MISSING`.
  - Outcomes: `compatible`, `compatible_with_warning`, `incompatible`, `insufficient_data`, `requires_override`.
  - Missing environmental profile when a product requires temperature/humidity control returns `insufficient_data` / `ENVIRONMENTAL_PROFILE_MISSING` rather than silent pass.

## 4. Operational Integrations & Concurrency
- `WH-07` (`executeAdHocTransfer`) & `Task #43` cross-dock staging: validates destination location capacity & environmental compatibility when `capacity_enforcement === 'strict'` (or rejects unless authorized override / advisory).
- Concurrent movements protected by PostgreSQL row-level `FOR UPDATE` on destination `locations` during transfer/putaway validation.
- Existing `WH-01`, `WH-04`, `WH-05`, `WH-06`, `WH-07`, `WH-09`, `WH-11` APIs remain 100% backward compatible.

## 5. Web & Mobile Scope
- **Web (`@ops/web`):** Add `/capacity-environment` (`WH-CAPACITY`, `WH01_NAV_ROLES`) with **Capacity Overview**, **Location Utilization (Volume / Weight / Units)**, **Environmental Profiles**, **Readings & Violations**, and **Compatibility Checker**.
- **Mobile (`@ops/scan-web`):** Add read-only `/location-check` (`WH01_READ_ROLES` / `WH05_EXECUTE_ROLES`) to scan a location barcode and view available capacity, environmental profile, and product compatibility.

## 6. Explicit Exclusions
- No replacement `WH-01` / `WH-06` / `WH-05` / `WMS-SLOT01` / `WMS-REPLENISH01`, no IoT device management platform, no automatic inventory disposal/adjustment.
