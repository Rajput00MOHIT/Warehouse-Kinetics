# Warehouse Kinetics Documentation

**Last updated:** 2026-12-04  
**Codebase baseline:** 5 npm workspaces, 41 backend modules, 48 SQL migrations (`0001`–`0048`), 37 `@ops/web` feature areas, 13 `@ops/scan-web` feature areas.

## Guides

1. [ARCHITECTURE.md](./ARCHITECTURE.md) — Monorepo layout, backend modules, PostgreSQL schema/migrations, error handling, idempotency, background job scheduler, and state-change task automation.
2. [SECURITY_AND_RBAC.md](./SECURITY_AND_RBAC.md) — Authentication, password lifecycle, OIDC, RBAC role matrix, warehouse/client scoping, webhook HMAC verification, SSRF allowlist, and XSS protections.
3. [OPERATIONS_WORKFLOW.md](./OPERATIONS_WORKFLOW.md) — End-to-end warehouse lifecycle (`WH-01`–`WH-15` + supporting modules) and handheld `@ops/scan-web` workflows.
4. [REMEDIATION_AND_VERIFICATION.md](./REMEDIATION_AND_VERIFICATION.md) — Summary of all 19 completed steps from the Technical Audit Prioritised Fix Plan and verification status.
