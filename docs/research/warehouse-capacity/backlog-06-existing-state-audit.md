# Backlog 06 (`R02`, `DM-01`, `DM-05`, `DM-17`) — Warehouse Capacity & Environmental Rules: Existing-State Audit

**Canonical Task Number:** Task #45 (next available after Task #44 Backlog 05)  
**Source References:** `R02`, `DM-01`, `DM-05`, `DM-17`  
**Audit Date:** 2026-12-01

---

## 1. Repository & Canonical Register Verification

- Verified `docs/roadmap/phase-status-and-roadmap.md`: Tasks #39–#44 are complete. **Task #45** is the next available canonical task number.
- `WH-01` (`warehouses`, `zones`, `locations`), `WH-05` (`wh05.service.ts`), `WH-06` (`inventory_balances`), `WH-07` (`wh07.service.ts`), `WMS-SLOT01`, `WMS-REPLENISH01`, `Task #43` (Cross-Docking), and `Task #44` (`products` intelligence) were inspected.

---

## 2. Classification of Existing vs. Missing Capabilities

### A. Already Implemented
1. **Location Physical Capacity Fields (`locations` in `WH-01`):**
   - `capacity_enforcement` (`none | advisory | strict`), `max_weight`, `weight_unit`, `max_volume`, `volume_unit`, `max_units`, `unit_of_measure`, `length_val`, `width_val`, `height_val`, `dimension_unit`.
2. **Zone Classification (`zones` in `WH-01`):**
   - `environment_type`, `hazard_class`, `client_allocation_mode`.
3. **Product Storage & Handling Attributes (`Task #44` in `products`):**
   - `storage_temp_min_c`, `storage_temp_max_c`, `humidity_min_pct`, `humidity_max_pct`, `is_food_grade`, `requires_secure_storage`, `segregation_group`, `do_not_stack`, `max_stack_layers`, `length_cm`, `width_cm`, `height_cm`, `weight_kg`.
4. **Basic Put-Away Check (`WH-05`):**
   - Enforces `zone.environment_type === product.environment_type`, `zone.hazard_class === product.hazard_class`, and basic `max_units` / `max_weight` checks.

### B. Partially Implemented / Missing (To Implement in Task #45)
1. **Usable Capacity & Additional Capacity Limits:** Missing `usable_capacity_pct`, `max_pallets`, `max_cases`, `max_stack_height_cm`, `max_stack_layers`, and `is_mixed_sku_allowed` on `locations`.
2. **Separate Measure Occupancy & Utilization Engine:** No service computing **volume utilization %**, **weight utilization %**, and **unit utilization %** separately (with usable-capacity adjustment) across location, zone, and warehouse, accounting for `inventory_balances` and pending inbound/movement capacity without maintaining a duplicate ledger.
3. **Zone & Location Environmental Profiles:** `zones` and `locations` lack explicit `temp_min_c`, `temp_max_c`, `target_temp_c`, `humidity_min_pct`, `humidity_max_pct`, `is_food_grade`, `is_secure_storage`, `allowed_segregation_groups`.
4. **Deterministic Product-to-Location Compatibility Engine:** Missing unified evaluator returning `compatible | compatible_with_warning | incompatible | insufficient_data | requires_override` with structured reason codes (`MAX_WEIGHT_EXCEEDED`, `MAX_VOLUME_EXCEEDED`, `TEMPERATURE_INCOMPATIBLE`, `HUMIDITY_INCOMPATIBLE`, `SEGREGATION_CONFLICT`, `STACKING_RESTRICTION`, `FOOD_GRADE_REQUIRED`, `SECURE_STORAGE_REQUIRED`, `LOCATION_INACTIVE`, `PRODUCT_DIMENSIONS_MISSING`, `ENVIRONMENTAL_PROFILE_MISSING`).
5. **Environmental Readings & Violations Foundation:** No physical sensor hardware exists; need `environmental_readings` + `environmental_violations` (`open | acknowledged | investigating | resolved | closed`) linked to `warehouse_id` / `zone_id` / `location_id`, identifying affected `inventory_balances` without mutating stock quantities.
6. **Operational Integration & UI:** Integrate compatibility check into `WH-05`, `WH-07` (`executeAdHocTransfer` / cross-dock staging), add `/capacity-environment` web workspace (`@ops/web`), and add read-only location capacity/environmental check in `@ops/scan-web`.

### C. Explicitly Outside Task #45
- Replacement warehouse/location master (`WH-01`), inventory ledger (`WH-06`), putaway engine (`WH-05`), slotting engine (`WMS-SLOT01`), replenishment engine (`WMS-REPLENISH01`), full IoT device platform, or automatic inventory disposal/adjustment on environmental alerts.
