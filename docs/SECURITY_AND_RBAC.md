# Security & RBAC

## 1. Authentication & Session Controls

- **Transports:** Cookie + `x-csrf-token` for browser sessions, or Bearer token (`Authorization: Bearer ...`).
- **Login Hardening:** Rate-limited login endpoint (`auth.routes.ts`), failed-attempt lockout, and constant-time dummy password verification for unknown emails to prevent user enumeration.
- **Password & Invite Lifecycle:**
  - `mustChangePassword` is enforced server-side in auth middleware (blocking normal API calls until password change) and in `@ops/web` / `@ops/scan-web` route guards.
  - Deactivated users cannot accept pending invites or reactivate accounts.
- **OIDC SSO (`oidc.service.ts`):** Validates RS256 JWKS signatures, rejects unverified emails and future-dated `iat`/`nbf` tokens, and matches users by `(issuer, subject)` (with verified email linking only when configured).

## 2. Role-Based Access Control & Scoping

- **Privilege-Escalation Guard (`users.service.ts`):** `warehouse_manager` cannot reset passwords, resend invites, or deactivate `warehouse_admin` accounts (nor grant higher roles).
- **Warehouse Scoping:** All operational modules verify `principal.hasGlobalWarehouseAccess` or `principal.warehouseIds.includes(warehouseId)` on both reads and writes (including `countGovernance`, `files`, `notifications`, and `portal`).
- **Client Portal Isolation (`portal.service.ts`):** Queries filter strictly by authorized `clientId` memberships; `viewer` portal users are blocked from creating outbound orders or mutating resources.
- **Dual-Blind Cycle Counts (`countGovernance.service.ts`):** First counter's quantity is hidden from read roles until the second blind count is submitted.

## 3. External & Input Security

- **Carrier & Reverse Webhooks (`carrier.service.ts`, `reverse.service.ts`):** Require a configured webhook secret, verify HMAC signatures over the raw request body, and match AWB/tracking numbers to the authenticated account/warehouse.
- **Outbox & SSRF Protection (`wh15.crypto.ts`, `wh15.service.ts`):** Outbound webhook URLs undergo DNS resolution + IP-range allowlist validation at send time (blocking loopback, link-local, metadata `169.254.169.254`, and RFC1918 private ranges in production).
- **Label XSS Prevention (`packages/contracts`, `CarrierBookingPanel.tsx`, `ReverseShipmentPanel.tsx`):** All dynamic values in SVG/HTML labels are XML/HTML-escaped, and labels render via `<img src="data:image/svg+xml;...">` rather than `dangerouslySetInnerHTML`.
- **Handheld Offline Queue (`scan-web`):** Logout clears bearer token and offline queue in `finally`; queued items are tagged with `userId` and flushed under a single-flight lock with merge-after-flush semantics.
