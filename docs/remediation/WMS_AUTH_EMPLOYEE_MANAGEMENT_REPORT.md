# WMS Auth & Employee Management Report (`GAP-01`)

- **Root Cause:** Internal employee CRUD (`/api/v1/users`) and admin UI did not exist; only `seed.ts` and `/api/v1/portal/memberships` (`client_user`) existed.
- **Migration:** `backend/src/db/migrations/0044_employee_lifecycle_and_tokens.sql` (`department`, `must_change_password`, `temp_password_expires_at`, `password_changed_at`, `last_login_at`, `invited_at`, `invited_by`).
- **Contracts:** `packages/contracts/src/users/users.contract.ts`, `USER_READ_ROLES` / `USER_MANAGE_ROLES` / `USER_NAV_ROLES` in `roles.ts`.
- **Backend:** `backend/src/modules/users/` (`users.repository.ts`, `users.service.ts`, `users.routes.ts`) registered in `app.ts`. Enforces privilege-escalation prevention (`warehouse_manager` cannot assign `warehouse_admin`/`warehouse_owner`/`finance_manager` or global access), warehouse scope, self-deactivation guard, and immutable `audit_logs`.
- **Frontend:** `frontend/src/services/usersClient.ts`, `frontend/src/features/users/EmployeesPage.tsx`, `/users` route in `App.tsx` and `AppShell.tsx`.
- **Verification:** `backend/test/gap-remediation.postgres.test.ts` (`GAP-01 & GAP-02` passed).
