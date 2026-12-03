# WMS Password Recovery, Invitations & OIDC Report (`GAP-02` & `GAP-03`)

## GAP-02: Password Reset, Temp Password & Invitations
- **Migration:** `0044_employee_lifecycle_and_tokens.sql` (`auth_tokens` with SHA-256 `token_hash`, `password_history`).
- **Backend:** `auth.service.ts`, `auth.repository.ts`, `auth.routes.ts` (`/api/v1/auth/forgot-password`, `/reset-password`, `/change-password`, `/accept-invite`), sliding-window rate limiting, anti-enumeration on `/forgot-password`, temp-password expiry enforcement on login, password reuse prevention, and session revocation on password change/reset.
- **Frontend:** `frontend/src/features/auth/PasswordRecoveryPages.tsx` (`/forgot-password`, `/reset-password`, `/accept-invite`, `/change-password`), `LoginPage.tsx` links, `ProtectedRoute.tsx` forced redirect when `mustChangePassword` is true.

## GAP-03: Enterprise SSO / OIDC
- **Backend:** `backend/src/modules/auth/oidc.service.ts` (`OidcVerificationService` with OIDC discovery, JWKS caching + key-rotation refresh, RS256 signature verification via `node:crypto`, `iss`/`aud`/`exp`/`nonce` validation, PKCE `verifyPkceS256`).
- **External Limitation:** Real external IdP login remains **BLOCKED BY EXTERNAL CONFIGURATION** until `OIDC_ISSUER` and `OIDC_CLIENT_ID` are provided; unit/integration verification passed using controlled RS256 test keys.
