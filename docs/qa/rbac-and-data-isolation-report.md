# RBAC and Data Isolation Report (Phase 6)

**Date:** 2026-12-01  
**Database:** `warehouse_ops_qa`

---

## 1. Backend-Enforced Authorization Matrix Verified
- **Module 00 (`auth.test.ts`, `auth.postgres.test.ts`, `rbac.postgres.test.ts`):**
  - Unauthenticated requests rejected (`401`).
  - Spoofed `x-actor-id` headers ignored in production/non-test mode.
  - CSRF enforced on cookie-authenticated mutations.
  - Inactive users and expired sessions rejected (`401`).
- **`viewer` Read-Only Enforcement (`qa-e2e-integrity.postgres.test.ts`, `labour.postgres.test.ts`, `slotting.postgres.test.ts`, `product-intelligence.postgres.test.ts`):**
  - `POST /api/v1/products/:id/packaging` -> `403` for `viewer`.
  - `POST /api/v1/capacity/environmental-readings` -> `403` for `viewer`.
  - `POST /api/v1/slotting/analyze` -> `403` for `viewer`.
- **Warehouse & Client Isolation:**
  - `WH-01`–`WH-15`, `Cross-Dock`, `Capacity`, `Labour`, `Slotting`, `Work Orchestration` enforce `principal.hasGlobalWarehouseAccess || principal.warehouseIds.includes(warehouseId)` -> `403` on cross-warehouse access.
  - `WH-03` Product Intelligence enforces `client_warehouse_allocations` scope -> `403` on cross-client access.
