# Warehouse Kinetics (WMS) — Agent Engineering Harness (ECC-Style)

This repository uses an Everything Claude Code (ECC)-inspired engineering harness to keep every AI session fast, safe, consistent, and verification-driven.

## Core Workspaces
- `packages/contracts` (`@ops/contracts`): Zod schemas, RBAC role constants, shared API types. Always build first when changed (`npm run build -w @ops/contracts`).
- `packages/ui` (`@ops/ui`): Ant Design-aligned design tokens (`#1677FF`, `#FFFFFF`, `#F0F3FA`, `#E8F4FD`, `#1F1F1F`, `#595959`, `#F0F0F0`, `#D9D9D9`) and primitive components. Build with `npm run build -w @ops/ui` when modified.
- `backend` (`@ops/api`): Fastify + PostgreSQL (`0001`–`0064+` migrations).
- `frontend` (`@ops/web`): Main Operations & Admin Web App (`http://localhost:5173`).
- `scan-web` (`@ops/scan-web`): Handheld Barcode/QR Floor Scanner App (`http://localhost:5174`).

## Non-Negotiable Engineering Instincts
1. **Research Before Editing:** Inspect actual contracts, migrations, and service code before modifying any route or UI component. Never guess column names or enum values.
2. **Zero Manual UUIDs:** Never ask users to type raw IDs (`Warehouse ID`, `Client ID`, `Product ID`, `Location ID`, `Order ID`, `User ID`). Always use `EntityLookups` (`frontend/src/components/EntityLookups.tsx`) and auto-fill from `useWarehouse()`, `useClientContext()`, or live inventory balances.
3. **Automation-First Workflows:** Prefer auto-bootstrapping, auto-suggesting bins/owners, one-click readiness fixes, and preset templates over multi-step manual data entry.
4. **Ant Design System & Pure CSS:** Style using `@ops/ui` tokens and classes in `frontend/src/styles/polished-ui.css` or `scan-web/src/styles/scan.css`. Avoid raw inline `style={{...}}` blocks and never rely on unconfigured Tailwind utility classes.
5. **Strict RBAC & Scope Isolation:** Every backend query and endpoint must enforce `assertWarehouseScope`, `clientIds` isolation, and separation of duties (creator cannot self-approve).
6. **Mandatory Verification Gate:** Before finishing any code change, run `typecheck`, `build` for affected workspaces, and relevant `vitest` tests. Never claim a check passed without running it after the final edit.
