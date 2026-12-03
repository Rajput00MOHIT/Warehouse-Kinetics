# Warehouse Management, Operations Intelligence & Supply Chain Platform

**Current Phase:** Phase 0 — Product Workspace, Architecture Foundation & Design System Research  
**Status:** Foundation Complete (No operational warehouse modules implemented yet)

## Workspace Structure

- `frontend/` — React + Vite + TypeScript frontend (Application Shell & Design System Showcase)
- `backend/` — Fastify + TypeScript modular backend foundation (`/api/v1/health`)
- `packages/contracts/` — Shared Zod schemas, error envelopes, pagination contracts, and identifiers
- `packages/ui/` — Semantic design tokens (`tokens.css`) and reusable enterprise UI components
- `docs/` — Architecture overview, ADRs, design system docs, Mobbin research log, and roadmap

## Quick Start

```bash
npm install
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
npm run build
npm run dev
```

Or run them separately:

```bash
npm run dev:backend
npm run dev:frontend
```

- Frontend: `http://localhost:5173`
- Backend Health Check: `http://localhost:4000/api/v1/health`

## Verification Commands

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```
