# Warehouse Kinetics

Multi-tenant 3PL Warehouse Management System (WMS) built as a TypeScript monorepo with a Fastify + PostgreSQL API, a React operations/client-portal web app, and a handheld barcode-scanning web app.

## Workspaces

| Workspace | Package | Purpose |
|---|---|---|
| `packages/contracts` | `@ops/contracts` | Shared Zod schemas, TypeScript types, RBAC role lists, label SVG/ZPL/HTML helpers |
| `packages/ui` | `@ops/ui` | Shared React UI primitives, layout tokens, tables, drawers, and toasts |
| `backend` | `@ops/api` | Fastify 5 REST API (`/api/v1`), PostgreSQL repositories, migrations (`0001`–`0048`), job scheduler |
| `frontend` | `@ops/web` | Main operations web application & Client Portal (`/portal`) |
| `scan-web` | `@ops/scan-web` | Handheld operator scan web app with camera barcode scanning & offline queue |

## Quick Start

1. **Install dependencies:**
   ```bash
   npm ci
   ```
2. **Configure environment (`backend/.env`):**
   Set `DATABASE_URL` (PostgreSQL 16+), `SESSION_SECRET`, `INTEGRATION_SECRET_KEY`, and optionally `DEV_SEED_PASSWORD`.
3. **Run database migrations & seed (non-production only):**
   ```bash
   npm run migrate -w @ops/api
   npm run seed -w @ops/api        # or: npm run seed:qa -w @ops/api
   ```
   Both seed scripts refuse `NODE_ENV=production` and use `process.env.DEV_SEED_PASSWORD ?? 'OpsDev@2026!'` for `admin@ops.local`.
4. **Start dev servers:**
   ```bash
   npm run dev        # @ops/api + @ops/web
   npm run dev:scan   # @ops/scan-web
   ```

## Build, Lint, Typecheck & Test

```bash
npm run build        # Builds @ops/contracts, @ops/ui, @ops/api, @ops/web, @ops/scan-web
npm run typecheck    # Builds @ops/contracts & @ops/ui first, then typechecks all workspaces
npx eslint .         # Lint entire monorepo (0 errors)

npm test -w @ops/contracts
npm test -w @ops/ui
npm test -w @ops/scan-web
npm test -w @ops/web
REQUIRE_DB_TESTS=true npm test -w @ops/api   # Fails if DATABASE_URL is missing
```

## Documentation

See [docs/README.md](./docs/README.md) for architecture, security/RBAC, end-to-end operations workflows, and the 19-step audit remediation summary.
