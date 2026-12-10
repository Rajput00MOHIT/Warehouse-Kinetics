# Phase 7 — Test and Verification Report

## Automated Checks Executed
1. **Guidance PostgreSQL Integration Suite (`backend/test/guidance.postgres.test.ts`)**:
   - Command: `NODE_ENV=test npx -w @ops/api vitest run test/guidance.postgres.test.ts`
   - Result: **4 passed / 0 failed**:
     - Unassigned warehouse scope returns `SETUP_REQUIRED` with `hasWarehouseScope: false`.
     - Unauthorized warehouse scope returns `403 PERMISSION_DENIED`.
     - Switching Warehouse A (`draft`) → Warehouse B + Client B (`pending_approval` contract) recalculates guidance and enforces RBAC (`finance_manager` executable vs `warehouse_admin` non-approver vs `viewer` read-only).
     - First-login orientation acknowledgement persists via `POST /api/v1/guidance/orientation/acknowledge`.
2. **Typechecks & Builds**:
   - `npm run build -w @ops/contracts` → exit code `0`.
   - `npm run typecheck -w @ops/api` → exit code `0`.
   - `npm run typecheck -w @ops/web && npm run build -w @ops/web` → exit code `0`.
