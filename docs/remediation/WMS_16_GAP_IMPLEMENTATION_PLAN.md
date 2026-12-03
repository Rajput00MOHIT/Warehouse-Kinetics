# WMS 16-Gap Remediation Implementation Plan

**Date:** 2026-12-02  
**Scope:** Complete verification, implementation, integration, testing, and documentation of `GAP-01` through `GAP-16` across `@ops/contracts`, `@ops/api`, `@ops/web`, `@ops/scan-web`, and PostgreSQL migrations (`0044+`).

---

## 1. Execution Order & Dependencies

| Order | Gap ID | Title | Priority | Target Migrations / Packages |
|---|---|---|---|---|
| 1 | `GAP-15` | QA Seed Fallback SQL Column & Async Hash Bug | Low | `backend/src/db/seed-qa.ts`, tests |
| 2 | `GAP-01` | Internal Employee Management (CRUD API + Admin UI) | High | `@ops/contracts` (`users`), `0044_employee_lifecycle_and_tokens.sql`, `@ops/api` (`/api/v1/users`), `@ops/web` (`/users`) |
| 3 | `GAP-02` | Password Reset, Temp Password & Invitation Flow | High | `0044_employee_lifecycle_and_tokens.sql`, `@ops/api` (`/api/v1/auth/*`), `@ops/web` (`/forgot-password`, `/reset-password`, `/accept-invite`, `/change-password`) |
| 4 | `GAP-05` | Persistent Binary File & Image Upload Storage | Medium | `0045_file_storage_and_notifications.sql`, `@ops/api` (`/api/v1/files`), `@ops/web` (`FileUploadField`), Product Media / Damage / RMA |
| 5 | `GAP-06` | External Notification Delivery (In-App + SMTP/Twilio/FCM Adapters) | Medium | `0045_file_storage_and_notifications.sql`, `@ops/api` (`/api/v1/notifications`), `@ops/web` |
| 6 | `GAP-09` | Cycle Count Role Gate Mismatch (`WH06_COUNT_ROLES`) | Low | `@ops/scan-web` (`App.tsx`, `ScanHubPage.tsx`), `@ops/api` (`wh06.routes.ts`) |
| 7 | `GAP-08` | Mobile Dispatch LPN Server-Side Verification + `showBack` | Low | `@ops/scan-web` (`ScanDispatchPage.tsx`, `ScanShell.tsx`) |
| 8 | `GAP-10` | Supplier Returns Create Form | Low | `@ops/web` (`SupplierReturnsPage.tsx`), `@ops/api` (`supplierReturns.routes.ts`) |
| 9 | `GAP-11` | Work Orchestration Block/Cancel UI Actions | Low | `@ops/web` (`WorkOrchestrationPage.tsx`) |
| 10 | `GAP-12` | Billing Manual Event Ingestion UI | Low | `@ops/web` (`BillingWorkspacePage.tsx`) |
| 11 | `GAP-13` | Cross-Browser Camera Barcode Scanning + Missing Pages | Low | `@ops/scan-web` (`CameraScanner.tsx`, `ScanInboundPalletizePage`, `ScanProductLookupPage`, `ScanLocationCheckPage`) |
| 12 | `GAP-07` | Offline Scan Queue & CSRF Repair | Medium | `@ops/scan-web` (`offlineQueue.ts`, `ScanShell.tsx`, `scanApi.ts`, scan pages) |
| 13 | `GAP-04` | Physical Thermal Printer Integration Abstraction | Medium | `0046_printers_and_print_jobs.sql`, `@ops/contracts`, `@ops/api` (`/api/v1/labels/printers*`, `/jobs*`), `@ops/web` (`LabelsWorkspacePage.tsx`) |
| 14 | `GAP-14` | Stale Phase 0 Content on Development Page (`/dev`) | Low | `@ops/web` (`OverviewPage.tsx`) |
| 15 | `GAP-03` | Enterprise SSO / OIDC Framework | Medium (External) | `@ops/api` (`auth.routes.ts`, `oidc.service.ts`) + test-key JWKS tests (live IdP externally blocked) |
| 16 | `GAP-16` | Live External Carrier Configuration & Validation | External | `@ops/api` (`shiprocket.adapter.ts`, `carrier.service.ts`), tests |

---

## 2. Architectural Guardrails
1. **No Duplicate Auth or RBAC:** Extend `packages/contracts/src/common/roles.ts` and `backend/src/modules/auth/` rather than creating parallel auth tables.
2. **Domain Ownership Preserved:** `WH-06` owns inventory ledger, `WH-13` owns billing, `WMS-WORK01` owns work items, `WH-15` owns external integration infra.
3. **Replay-Safe Migrations:** New migrations (`0044`, `0045`, `0046`) use `IF NOT EXISTS` / idempotent DDL and preserve `pg-mem` compatibility where applicable.
4. **Honest External Classification:** Physical printer hardware, live SMTP/Twilio/FCM, live OIDC IdP, and live Shiprocket API calls are tested with controlled adapters/local servers/test keys and explicitly documented where external hardware/credentials are absent.
