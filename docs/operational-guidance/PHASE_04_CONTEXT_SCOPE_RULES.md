# Phase 4 — Context & Scope Rules

- **Warehouse Scope**:
  - Backend calls `assertWarehouseScope(principal, query.warehouseId)` whenever `warehouseId` is supplied, returning `403 PERMISSION_DENIED` on unauthorized warehouses.
  - When `warehouseId` is omitted, results are filtered to `principal.warehouseIds` (unless `principal.hasGlobalWarehouseAccess === true`).
  - Employees with `hasGlobalWarehouseAccess === false` and `warehouseIds.length === 0` receive `hasWarehouseScope: false` and an explicit `SETUP_REQUIRED` guidance item pointing to `/users`.
- **Client Scope**:
  - `ClientProvider` (`frontend/src/app/ClientContext.tsx`) manages optional `selectedClientId` in `localStorage` (`wk_selected_client_id`).
  - Backend filters client-scoped tables by `query.clientId` when selected, and strictly enforces `principal.clientIds` for `client_user` (rejecting unauthorized `clientId` with `403`).
- **Combined Context**:
  - Workflows binding both warehouse and client (`WH-02` contracts, `WH-04`–`WH-13`, `DAMAGE`) preserve both `warehouseId`/`warehouseCode` and `clientId`/`clientName` on every guidance item.
