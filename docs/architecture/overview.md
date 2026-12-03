# Architecture Overview & Conventions

## 1. Repository Structure

This workspace uses **npm workspaces** to separate deployable applications from shared libraries:

```text
frontend/             # React + Vite frontend (shell, layouts, feature modules, services, .env.example)
backend/              # Fastify modular monolith backend (config, middleware, modules, db, .env.example)
packages/
  contracts/          # Shared Zod validation schemas, API envelopes, pagination & ID types
  ui/                 # Semantic design tokens, CSS primitives, and reusable React components
docs/
  architecture/       # System overview and engineering conventions
  adr/                # Architecture Decision Records
  design/             # Design system specification and Mobbin research log
  roadmap/            # Phase status, known limitations, and next-phase plan
```

## 2. Frontend / Backend Separation

- **Frontend (`frontend/`, `@ops/web`)** is completely separate from the backend and never imports backend code or database models. All API calls go through `frontend/src/services/apiClient.ts` and validate responses against `@ops/contracts`.
- **Backend (`backend/`, `@ops/api`)** keeps route handlers thin, delegates logic to service modules, validates environment variables with Zod (`backend/src/config/env.ts`), and returns standardized envelopes (`ApiErrorEnvelope` / `createApiSuccessSchema`).
- **Shared Contracts (`@ops/contracts`)** is the single source of truth for request/response types, error codes, and pagination schemas.

## 3. API Conventions

- **Versioning:** All endpoints are prefixed with `/api/v1/`.
- **Success Envelope:** `{ success: true, data: T, meta?: { requestId, timestamp } }`
- **Error Envelope:** `{ success: false, error: { code, message, details?, requestId, timestamp } }`
- **Standard Error Codes:** `VALIDATION_ERROR`, `AUTHENTICATION_REQUIRED`, `PERMISSION_DENIED`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE`.

## 4. Development & Environment Setup

- Node.js `>= 22` (verified on `v24.22.1`) and npm `>= 10` (verified on `11.19.1`).
- Copy `.env.example` to `.env` before running locally. Never commit `.env` or secrets.
- Database connection (`DATABASE_URL`) is optional in Phase 0; `/api/v1/health` reports `dependencies.database: "not_configured"` until Phase 1 schema approval.
