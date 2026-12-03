# Development Setup Guide

## Prerequisites
- **Node.js:** `>= 22` (verified on `v24.22.1`)
- **npm:** `>= 10` (verified on `11.19.1`)

## Initial Setup
```bash
npm install
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
npm run build
```

## Running Locally
- **Run both servers:** `npm run dev`
  - Frontend: `http://localhost:5173` (proxies `/api` to `http://localhost:4000`)
  - Backend: `http://localhost:4000` (`GET /api/v1/health`)
- **Run individually:**
  - `npm run dev:backend`
  - `npm run dev:frontend`

## PostgreSQL 16+ & Migrations

1. Provision a PostgreSQL 16+ instance (local or Docker) and create a database (e.g. `warehouse_ops`).
2. Set `DATABASE_URL` in `backend/.env` (without committing credentials):
   ```bash
   DATABASE_URL=postgresql://<user>:<password>@<host>:5432/warehouse_ops
   ```
3. Run the explicit migration CLI (API instances do not auto-migrate on startup):
   ```bash
   npm run migrate --workspace=@ops/api
   ```
4. Re-running `npm run migrate --workspace=@ops/api` is idempotent (`schema_migrations` verifies SHA-256 checksums and skips already-applied files).
5. Seed local development users (never runs in `NODE_ENV=production`):
   ```bash
   npm run seed --workspace=@ops/api
   ```
   Default development accounts (`DEV_SEED_PASSWORD`, default `OpsDev@2026!`):
   - `admin@ops.local` (`warehouse_admin`, global)
   - `owner@ops.local` (`warehouse_owner`, global)
   - `finance@ops.local` (`finance_manager`, global)
   - `manager@ops.local` (`warehouse_manager`, scoped to `WH-BLR-01`)
   - `receiver@ops.local` (`receiving_operator`, scoped to `WH-BLR-01`)
   - `inventory@ops.local` (`inventory_controller`, scoped to `WH-BLR-01`)
   - `picker@ops.local` (`picking_operator`, scoped to `WH-BLR-01`)

## Quality Gates
```bash
npm run typecheck   # Strict TypeScript check across all workspaces
npm run lint        # ESLint 9 across all TypeScript/TSX files
npm run test        # Vitest suites in frontend, backend, contracts, ui
npm run build       # Production builds for all workspaces
```
