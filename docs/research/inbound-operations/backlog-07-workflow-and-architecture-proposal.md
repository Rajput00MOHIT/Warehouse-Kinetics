# Backlog 07 (Task #46 · `R03`, `DM-04`) — Workflow & Architecture Proposal

## 1. Container Lifecycle & M:N Order Relationship
- Table `inbound_containers`:
  - `id`, `warehouse_id`, `container_number`, `container_type` (configurable string, e.g. `20ft`, `40ft`, `40ft_hc`, `reefer`, `van`), `carrier_ref`, `seal_number`, `seal_verified`, `seal_discrepancy_notes`, `gate_pass_id` (nullable FK to `gate_passes`), `dock_location_id` (nullable FK to `locations`), `unloading_priority` (`normal | high | urgent`), `container_condition`, `status` (`expected | arrived | gate_verified | dock_assigned | ready_for_unloading | unloading_in_progress | partially_unloaded | unloaded | inspection_pending | reconciled | closed | cancelled | exception`), `expected_arrival_at`, `arrived_at`, `unloading_started_at`, `unloaded_at`, `version`.
  - Unique `(warehouse_id, container_number)` for non-cancelled/closed containers or unique `(warehouse_id, container_number, created_at)` — use `UNIQUE (warehouse_id, container_number)` on active containers (`WHERE status NOT IN ('closed', 'cancelled')`).
- Table `inbound_container_orders` (M:N): `container_id` <-> `inbound_order_id`, allowing multiple inbound orders in one container and one inbound order across multiple containers.

## 2. Inbound Palletization (`inbound_pallets` & `inbound_pallet_items`)
- Table `inbound_pallets`:
  - `id`, `warehouse_id`, `container_id` (nullable FK), `receipt_id` (nullable FK to `receipts`), `pallet_number`, `sscc_code` (nullable), `is_mixed_sku_allowed` (boolean, default `true`), `pallet_condition` (`good | damaged | wet | repack_required`), `gross_weight_kg`, `tare_weight_kg`, `length_cm`, `width_cm`, `height_cm`, `staging_location_id` (nullable FK to `locations`), `status` (`open | closed | staged | putaway_handed_off | cancelled`), `version`, `closed_by`, `closed_at`, `reopen_reason`.
  - Unique `(warehouse_id, pallet_number)` and partial unique `(warehouse_id, sscc_code) WHERE sscc_code IS NOT NULL`.
- Table `inbound_pallet_items`:
  - `id`, `pallet_id`, `receipt_line_id` (nullable FK to `receipt_lines`), `product_id`, `packaging_level`, `qty_base` (`> 0`), `batch_number`, `expiry_date`, `serial_number`.
  - Service enforces: cannot assign to `closed` pallet; `qty_base` cannot exceed `receipt_lines.accepted_base_qty` (when linked to `receipt_line_id`); duplicate item/lot/serial assignment prevented or merged cleanly; reopen requires `WH04_APPROVE_ROLES` + reason.

## 3. Inbound Quality Inspection (`inbound_qc_inspections`)
- Table `inbound_qc_inspections`:
  - `id`, `warehouse_id`, `container_id` (nullable), `receipt_id` (nullable), `receipt_line_id` (nullable), `pallet_id` (nullable), `product_id`, `inspection_type` (`visual | packaging | quantity | barcode_identity | physical_condition | lot_batch | expiry | temperature | product_spec | documentation`), `expected_value`, `observed_value`, `inspected_qty_base`, `accepted_qty_base`, `rejected_qty_base`, `quarantined_qty_base`, `outcome` (`accepted | accepted_with_warning | rejected | partially_accepted | quarantined | awaiting_further_inspection`), `reason_code`, `notes`, `evidence_urls` (`jsonb`), `inspector_id`, `approved_by`, `approved_at`, `status` (`pending | completed | approved | rejected`), `version`.
- **Ownership Boundary:** QC inspections **never** directly mutate `inventory_balances` or `inventory_ledger_entries`. Accepted/quarantined quantities reconcile against `WH-04` receipts and `WH-05` put-away.

## 4. Work Orchestration & Operational Integration
- Reuses `WMS-WORK01` existing `receiving` and `damage_inspection` categories without creating a second orchestration engine.
- `WH-04` owns receipts; `WH-05` owns put-away handoff; `WH-06` owns ledger.

## 5. Web & Mobile Scope
- **Web (`@ops/web`):** Add `/inbound-operations` (`WH-INBOUND-OPS`, `WH04_NAV_ROLES`) with tabs for **Containers & Unloading**, **Palletization (LPN/SSCC)**, **Quality Inspections**, and **Reconciliation Summary**.
- **Mobile (`@ops/scan-web`):** Add `/inbound-palletize` (`WH04_RECEIVE_ROLES`) to scan/select receipt or container, create/select pallet (`pallet_number`/`sscc_code`), scan SKU/barcode, assign quantity, and close pallet.

## 6. RBAC Matrix
- Read (`GET`): `WH04_READ_ROLES`
- Unload / Palletize / Inspect (`POST`/`PATCH`): `WH04_RECEIVE_ROLES`
- Reopen Closed Pallet / Approve Failed QC (`POST`): `WH04_APPROVE_ROLES`
