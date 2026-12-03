# Module 00 — Platform Identity & Access: Schema & Migration Plan

**Position:** Module 00 · Phase D — Backend Implementation · Step 02  
**Status:** Implemented & Verified on Live Embedded PostgreSQL (`0005_auth_users_sessions.sql`)  
**Target Database:** PostgreSQL 16+  
**Implemented Migration:** [0005_auth_users_sessions.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0005_auth_users_sessions.sql) (executed via `npm run migrate --workspace=@ops/api`)

---

## 1. Repository Inspection Findings

- **Existing Migrations (`0001`–`0004`):** Executed cleanly via `migrator.ts` (`schema_migrations` with SHA-256 checksums, transactional per file).
- **Canonical Roles (`packages/contracts/src/common/roles.ts`):** Currently defines 7 roles (`warehouse_admin`, `warehouse_manager`, `finance_manager`, `warehouse_owner`, `operations_supervisor`, `inventory_controller`, `viewer`) and `WH01_*` / `WH02_*` permission groups.
- **Auth Middleware (`backend/src/middleware/auth.ts`):** `RequestPrincipal` already models `roles: Role[]` and `warehouseIds: string[]`, but `createPrincipalResolver` currently uses dev-only header/default fallback and `warehouseIds` is always `[]`.

---

## 2. Schema Design (`0005_auth_users_sessions.sql` Draft)

### 2.1 Why `user_roles` Instead of a Single `users.role` Column
- `RequestPrincipal` already expects `roles: Role[]`.
- Real warehouse staff frequently hold multiple operational hats (e.g., `receiving_operator` + `picking_operator`, or `warehouse_manager` + `inventory_controller`). A normalized `user_roles` table supports multi-role assignment cleanly without duplicating user accounts, while keeping separation-of-duties (`approved_by <> created_by`) tied to `users.id`.

### 2.2 Proposed SQL Draft (Not Yet Created in `migrations/`)
```sql
-- 0005_auth_users_sessions.sql (DRAFT — REVIEW BEFORE EXECUTION)

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  password_hash TEXT NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  has_global_warehouse_access BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(48) NOT NULL,
  assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, role),
  CONSTRAINT chk_user_roles_valid CHECK (
    role IN (
      'warehouse_admin',
      'warehouse_owner',
      'warehouse_manager',
      'finance_manager',
      'operations_supervisor',
      'inventory_controller',
      'receiving_operator',
      'picking_operator',
      'viewer'
    )
  )
);

CREATE TABLE IF NOT EXISTS user_warehouse_scopes (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, warehouse_id)
);

CREATE INDEX IF NOT EXISTS idx_user_wh_scopes_wh ON user_warehouse_scopes(warehouse_id);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_active ON sessions(user_id, expires_at);
```

### 2.3 Behavior for Users With No Assigned Warehouse
- **Explicit Global Flag:** `users.has_global_warehouse_access` (default `false`) separates global roles (`warehouse_admin`, `warehouse_owner`, `finance_manager`) from warehouse-scoped operators.
- **Default-Deny:** Any user with `has_global_warehouse_access = false` and `0` rows in `user_warehouse_scopes` receives `warehouseIds: []` and is denied (`403 PERMISSION_DENIED`) on warehouse-scoped endpoints.

---

## 3. Role & Permission Compatibility Matrix

All 7 existing roles are preserved (zero breaking removals). Two floor-execution roles (`receiving_operator`, `picking_operator`) are added:

| Role | Status | WH-01 (Warehouses/Locations) | WH-02 (Clients/Contracts) | Future Floor Modules |
|---|---|---|---|---|
| `warehouse_admin` | Preserved | Read / Write / Status | Read / Write | User & System Admin |
| `warehouse_owner` | Preserved | Read | Read / Approve Contracts | Executive Overview |
| `warehouse_manager` | Preserved | Read / Write / Status | Read / Write | Operations Oversight |
| `finance_manager` | Preserved | — | Read / Write / Approve | Billing (`WH-20`) |
| `operations_supervisor` | Preserved | Read / Status (Block/Unblock) | Read | Shift & Task Escalations |
| `inventory_controller` | Preserved | Read | — | SKU Master (`WH-03`), Ledger (`WH-12`) |
| `receiving_operator` | **New** | Read (assigned WH) | — | Receiving (`WH-06`), Put-away (`WH-08`) |
| `picking_operator` | **New** | Read (assigned WH) | — | Picking (`WH-14`), Packing (`WH-16`) |
| `viewer` | Preserved | Read | Read | Read-only audit/reporting |

---

## 4. Session, Security & Seed Strategy

- **Password Hashing:** Node built-in `crypto.scrypt` with 16-byte random salt (`scrypt$N$r$p$saltHex$keyHex`) and `crypto.timingSafeEqual` verification.
- **Session Tokens & Cookies:** 32-byte `crypto.randomBytes(32).toString('base64url')` opaque token; only its SHA-256 hex digest (`token_hash`) is stored in `sessions`. Delivered via `HttpOnly; SameSite=Lax; Path=/` cookie (`Secure` in `NODE_ENV=production`).
- **Expiration & Revocation:** 12-hour default TTL; `logout` sets `revoked_at = CURRENT_TIMESTAMP`. Queries require `revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP AND u.is_active = true`.
- **Seed Safety:** Dev seed script (`backend/src/db/seed.ts`) refuses to run when `NODE_ENV === 'production'`.
- **Production Behavior:** Header-based `x-actor-id` / `x-actor-role` is **never** registered in `app.ts` runtime; isolated strictly to a test-only helper if needed.

---

## 5. Migration Dependency & Safety Report

- **Dependencies:** Requires `0001` (`warehouses.id`) to exist before `user_warehouse_scopes`. No conflicts with `0001`–`0004` (`audit_logs.actor_id` is `VARCHAR(64)` and can store `users.id::text` without altering `0001`).
- **Rollback & Forward-Recovery:** `0005` executes in a single transaction via `migrator.ts`. Once user/session/audit rows reference `users.id`, rollback requires a pre-migration database backup; post-deployment schema fixes must use forward migrations (`0006+`).
- **PostgreSQL Verification Status:** `0005` is a **draft** and has **not** been executed against live PostgreSQL.

---

## 6. Open Decisions Requiring Approval (`OQ-M00`)

| ID | Decision | Proposed Default | Needs Approval |
|---|---|---|---|
| **OQ-M00-01** | Should `sessions` use `HttpOnly` cookie (`ops_session`) as primary transport, with optional `Authorization: Bearer` for API clients? | `HttpOnly` cookie for browser + `Bearer` header support | Confirm |
| **OQ-M00-02** | Should `WH-01` & `WH-02` `audit_logs.actor_id` store `users.id` (UUID string) going forward? | Yes (`users.id` string fits existing `VARCHAR(64)` column) | Confirm |
| **OQ-M00-03** | Should `GET /api/v1/warehouses` filter results to `principal.warehouseIds` when `has_global_warehouse_access = false`? | Yes (scoped users only see assigned warehouses) | Confirm |
