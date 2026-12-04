# WMS Clean QA Reset & P1 Remediation Report

> **QA Scope & Disclaimer:** This environment (`warehouse_ops_qa`) is an isolated QA/demonstration dataset. The client record **Amazon** (`AMAZON-QA`) is a test/QA fixture only and does not represent an official connection to or endorsement by Amazon. No street address, PIN code (`000000` QA placeholder used where schema requires a non-empty value), GPS coordinates, tax registration, or GSTIN was invented.

## A. Environment & Database Safety Evidence

- **Repository Root:** `/Users/webkorps/Desktop/new product` (base commit `d2c8669`, preserving 19 pre-existing uncommitted frontend `WarehouseContext` sync edits)
- **Active Dev Database (Untouched):** `warehouse_ops` on `127.0.0.1:5432`
- **Isolated QA Database (Target):** `warehouse_ops_qa` on `127.0.0.1:5432`
- **Verified Pre-Reset Backup:** `warehouse_ops_qa_backup` on `127.0.0.1:5432`
  - Source counts before reset: `users: 131`, `warehouses: 94`, `clients: 52`, `audit_logs: 709`
  - Backup counts verified: `users: 131`, `warehouses: 94`, `clients: 52`, `audit_logs: 709`
- **Reset & Migrations:** Truncated 144 business tables in `warehouse_ops_qa` (`RESTART IDENTITY CASCADE`) while preserving schema and `schema_migrations`, then applied migrations `0044`–`0048` (`48/48` total migrations applied).

## B. Clean QA Master Dataset (`warehouse_ops_qa`)

### Warehouse (`WH-HARDA-01`)
- **ID:** `9c85adc4-01aa-4321-8a88-52164e9bd0dd`
- **Code / Name:** `WH-HARDA-01` / `Harda Warehouse`
- **Location:** Harda, Madhya Pradesh, `IN` (`postalCode: "000000"` QA placeholder)
- **Zone:** `HARDA-AMBIENT` (`ae73e781-653a-4fed-a401-0dfdd1162217`)
- **Locations:**
  - Receiving: `HARDA-RCV-01` (`61ac28b3-2fde-484d-8dc1-b3d15474c415`)
  - Quarantine: `HARDA-QRN-01` (`1aa6f544-f59a-4624-831f-880d3587d117`)
  - Staging: `HARDA-STG-01` (`69e14392-cfb5-4da0-ae14-5c3f4111ffcc`)
  - Storage Bin: `HARDA-A01-R01-B01` (`83c94dc0-a14b-443a-9b5a-e05c23102ba2`)
  - Picking: `HARDA-PICK-01` (`40c99e97-e7c5-4b88-8be8-fa4f1765f037`)
  - Packing: `HARDA-PACK-01` (`3e83abc1-9716-40ab-8f2f-da9ea51e1e1d`)
  - Dispatch: `HARDA-DISP-01` (`ec9ca6e6-3386-4f94-8ed9-00bf8f791ef4`)
  - Returns: `HARDA-RET-01` (`4771d93d-4c7a-4acb-86fb-9c95126740d0`)

### Client, Allocation, Contract & Products
- **Client:** `Amazon` (`AMAZON-QA`), ID `6a4e4a22-b759-4b2c-aa89-a6f509afabc1` (`active`)
- **Warehouse Allocation:** `8ddea2cc-1bd1-44d0-bf76-6044817c0a1c` (`isActive: true`, `shared_allowed`)
- **Contract:** `CTR-AMZ-HARDA-QA-01`, ID `f970449a-05f5-4e27-96f7-3a1dfa49e807` (`active`, non-self approved by `finance@harda-qa.local`)
- **QA Products (3 distinct SKUs & barcodes):**
  - `QA-AMZ-STD-001` (`8900000000011`, ID `0025012d-697e-4104-9897-bf235f8162e7`) — standard tracking
  - `QA-AMZ-BAT-002` (`8900000000028`, ID `a9f0b173-c5c0-455f-a3cb-695022a73b09`) — batch + expiry tracking
  - `QA-AMZ-SER-003` (`8900000000035`, ID `59deb00f-9f98-43cb-b656-2f9ff00f1093`) — serial tracking

## C. Employee Accounts & Role-Based Segregation (`@harda-qa.local`)

All 9 accounts are `is_active: true`, have `mustChangePassword=false` after completing forced first-login password change, and are scoped to `WH-HARDA-01` (except global `warehouse_admin` and `finance_manager`). No plaintext passwords or secrets are recorded here.

| Email | User ID | Canonical Role | Scope |
| :--- | :--- | :--- | :--- |
| `admin@harda-qa.local` | `d1fd3e07-43e7-40a8-8551-17d713e0e948` | `warehouse_admin` | Global |
| `finance@harda-qa.local` | `e5639727-0f0c-47bc-83b3-089e32a46961` | `finance_manager` | Global |
| `owner@harda-qa.local` | `50974c3d-1f58-472f-bd8f-80654bf873dd` | `warehouse_owner` | `WH-HARDA-01` |
| `manager@harda-qa.local` | `9c6ca415-d3ee-473c-8dec-fc12e155f834` | `warehouse_manager` | `WH-HARDA-01` |
| `supervisor@harda-qa.local` | `bf48efe9-423a-4013-a025-9953c9bec235` | `operations_supervisor` | `WH-HARDA-01` |
| `inventory@harda-qa.local` | `9af86915-c428-4c8d-96d1-e132ebf54be3` | `inventory_controller` | `WH-HARDA-01` |
| `receiving@harda-qa.local` | `0b977a30-28d7-454b-966a-b4f4928dc47a` | `receiving_operator` | `WH-HARDA-01` |
| `picking@harda-qa.local` | `dbbff7aa-c769-4e1f-ba96-077328bf1c4d` | `picking_operator` | `WH-HARDA-01` |
| `viewer@harda-qa.local` | `67152700-a220-42f2-b70c-989fe76c9ff1` | `viewer` | `WH-HARDA-01` |

**Verified Negative RBAC Checks:**
- `viewer` write blocked (`403`)
- `warehouse_manager` issuing temp password to `warehouse_admin` blocked (`403`)
- `warehouse_manager` deactivating `warehouse_admin` blocked (`403`)
- `finance_manager` accessing WH-01 config blocked (`403`)
- `receiving_operator` creating users blocked (`403`)

## D. End-to-End Operational Workflow Verification (`WH-01` – `WH-14`)

1. **WH-04 Inbound & Receiving (`152d6a05-2ee6-4ae3-9bfa-cf065af2d4fa` / GRN `0d450604-89dc-41e5-9a02-8393750cb1d5`):** Received 10 units of `QA-AMZ-STD-001`.
2. **WH-05 Putaway (`409cf616-e160-4fee-9c71-f1d5661362f5`):** Placed 10 units into `HARDA-A01-R01-B01`.
3. **WH-07 Internal Movement (`560cdf4b-2832-473a-a04b-15ba553cf231`):** Moved 5 units from `HARDA-A01-R01-B01` to `HARDA-PICK-01`.
4. **WH-08 Order Allocation (`07591903-b2e6-48a3-9507-1a7024bf1395`):** Created, confirmed, allocated 3 units, and released to picking.
5. **WH-09 Picking (`df279e9c-b04d-4d8f-93b7-acb44fdb30e2`):** Picked 3 units.
6. **WH-10 Packing (`ed049532-d797-43e3-8340-9c9223d234ca`):** Packed, sealed, and completed pack for 3 units.
7. **WH-13 Billing Storage Snapshot:** Captured storage snapshot (`201`).
8. **WH-14 Inventory Health Report & Scheduler:** `GET /api/v1/reports/inventory/health` (`200`) and `GET /api/v1/scheduler/jobs` (`200`).
9. **Inventory Reconciliation:** Final on-hand balances = `2.0000` (`HARDA-A01-R01-B01`) + `5.0000` (`HARDA-PICK-01`) = `7.0000` on-hand (+ `3.0000` picked/packed = `10.0000` received).

## E. P1 Traceability Matrix (`P1-01` – `P1-14`)

| Finding ID | Type | Severity | Existing Repro Test | Current Repro Result | Root Cause | Fix Status | Regression Test Result |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `P1-01` | Confirmed | Critical | `P1__manager_takeover_admin.test.ts` | Passed (`403` blocked) | `issueTemporaryPassword`/`resendInvite`/`setEmployeeStatus` lacked target role check vs `MANAGER_ASSIGNABLE_ROLES` | Fixed prior to QA reset (verified) | `P1__manager_takeover_admin.test.ts` 3/3 passed; `step3` RBAC checks `403` |
| `P1-02` | Confirmed | High | `P1__login_no_rate_limit.test.ts` | Passed (`429` returned) | Login lacked IP rate limit & per-account failure lockout | Fixed prior to QA reset (verified) | `P1__login_no_rate_limit.test.ts` 1/1 passed |
| `P1-03` | Confirmed | High | `P1__invite_reactivates_deactivated.test.ts` | Passed (`400` rejected) | `acceptInvite` reactivated deactivated users; deactivation didn't revoke invite tokens | Fixed prior to QA reset (verified) | `P1__invite_reactivates_deactivated.test.ts` 1/1 passed |
| `P1-04` | Confirmed | Medium | `P1__files_scope.test.ts` | Open in code (`listFiles` lacked non-global warehouse filter; test masked by `P1-09`) | `FilesService.listFiles` only filtered `client_user`, not non-global internal `warehouseIds` | **Fixed in this session** (`backend/src/modules/files/files.service.ts`) | `backend/test/p1-remediation.postgres.test.ts` (`P1-04`) passed |
| `P1-05` | Confirmed | Medium | `P1__files_scope.test.ts` | Open in code (`DELETE /files/:fileId` used `requireAuthentication`; test masked by `P1-09`) | `DELETE /api/v1/files/:fileId` lacked role restriction excluding `viewer` and `client_user` | **Fixed in this session** (`backend/src/modules/files/files.routes.ts`) | `backend/test/p1-remediation.postgres.test.ts` (`P1-05`) passed (`403`) |
| `P1-06` | Confirmed | Medium | `P1__error_handler.test.ts`, `P1__files_scope.test.ts` | Passed (`400`/`406`/`413`) | Fastify `statusCode` errors fell through to `500` | Fixed prior to QA reset (verified) | `P1__error_handler.test.ts` & `P1__files_scope.test.ts` passed |
| `P1-07` | Confirmed | Low | `P1__files_scope.test.ts` | Passed (`201`) | `resolveSafePath` rejected `..` inside valid filenames | Fixed prior to QA reset (verified) | `P1__files_scope.test.ts` (`Q1..Q2.txt`) passed |
| `P1-08` | Confirmed | Medium | `P1__login_timing_enum.test.ts` | Passed (ratio < 2x) | Early return before `verifyPassword` leaked user existence | Fixed prior to QA reset (verified) | `P1__login_timing_enum.test.ts` 1/1 passed |
| `P1-09` | Confirmed | Medium | `P1__must_change_password.test.ts` | Passed (`403`) | `principal.mustChangePassword` not enforced on non-auth routes | Fixed prior to QA reset (verified) | `P1__must_change_password.test.ts` 1/1 passed |
| `P1-10` | Confirmed | Medium | `P1__oidc_claims.test.ts` | Failed (2/2 failed) | `verifyIdToken` did not check `email_verified=false`, `nbf`, or `iat` | **Fixed in this session** (`backend/src/modules/auth/oidc.service.ts`) | `P1__oidc_claims.test.ts` 2/2 passed; `p1-remediation.postgres.test.ts` (`P1-10`) passed |
| `P1-11` | Confirmed | Low | `P1__error_handler.test.ts` | Failed (`500` instead of `401`) | Uncaught `JSON.parse` `SyntaxError` on malformed JWT header/payload | **Fixed in this session** (`backend/src/modules/auth/oidc.service.ts`) | `P1__error_handler.test.ts` 2/2 passed; `p1-remediation.postgres.test.ts` (`P1-11`) passed (`401`) |
| `P1-12` | Suspected | Medium | None | Verified in code (`nonce` optional/client-supplied; no frontend OIDC flow) | No `/sso/authorize` server-side nonce/state store; requires live IdP & SSO flow design | Documented without speculative contract change | N/A (external IdP & SSO flow not present) |
| `P1-13` | Suspected | Low | None | Verified in code (`new OidcVerificationService()` per request) | Per-request instantiation bypassed the 5-minute `jwksCache` | **Fixed in this session** (`backend/src/modules/auth/auth.routes.ts` hoisted `oidcService`) | Typecheck, build, and `sso/exchange` tests pass |
| `P1-14` | Suspected | Low | None | Topology-dependent (`trustProxy` not set; process-local `Map`) | Setting `trustProxy: true` blindly risks `X-Forwarded-For` spoofing | Documented without speculative change | N/A (deployment proxy topology external) |

## F. Final Verification Results

- `npx eslint backend/src/modules/files/files.service.ts backend/src/modules/files/files.routes.ts backend/src/modules/auth/oidc.service.ts backend/src/modules/auth/auth.routes.ts backend/test/p1-remediation.postgres.test.ts` -> **0 errors, 0 warnings**
- `npm run typecheck -w @ops/api` -> **Passed (0 errors)**
- `npm run build -w @ops/api` -> **Passed (0 errors)**
- `DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/warehouse_ops_qa" npx vitest run --no-file-parallelism backend/test/p1-remediation.postgres.test.ts` -> **4/4 passed**
- `warehouse_ops_qa` final state check: **1 warehouse (`WH-HARDA-01`), 1 client (`AMAZON-QA`), 9 active `@harda-qa.local` employees, reconciled inventory (`2.0000` + `5.0000` = `7.0000` on-hand)**.

## G. Verdict

Clean QA reset (`WH-HARDA-01` + `AMAZON-QA` + 9 role-segregated employees) and all reproducible/confirmed `P1` findings (`P1-01`–`P1-11`, plus `P1-13`) are verified and closed. `P1-12` and `P1-14` are documented as Suspected/external-topology-dependent without speculative changes. Scope stopped cleanly at `P1` (`P2`–`P11` untouched).
