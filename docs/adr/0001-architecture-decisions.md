# Architecture Decision Records (Phase 0)

## ADR-0001: Separate Top-Level Frontend & Backend with npm Workspaces
- **Status:** Accepted
- **Context:** Frontend (`frontend/`) and backend (`backend/`) need clear top-level separation for independent organization and deployment, while sharing strict TypeScript API contracts (`@ops/contracts`) and UI primitives (`@ops/ui`) without duplicating types.
- **Decision:** Organize `frontend/` and `backend/` as separate top-level directories linked via native `npm` workspaces (`["frontend", "backend", "packages/*"]`).
- **Rationale:** Zero external package manager installation required (`npm 11.19.1` is built-in), clean workspace resolution, and independent build/test scripts per package.

## ADR-0002: Modular Monolith Backend (Fastify)
- **Status:** Accepted
- **Context:** The warehouse domain is still in R&D discovery. Premature microservices would introduce distributed-transaction complexity and operational overhead.
- **Decision:** Build `apps/api` as a modular monolith on Fastify 5 with domain-scoped `modules/<domain>/` folders, keeping controllers thin and business logic in services.
- **Rationale:** Preserves clean module boundaries so domains (inventory ledger, task engine, billing) can be extracted later only if scale or isolation evidence demands it.

## ADR-0003: Shared Zod Contracts (`@ops/contracts`)
- **Status:** Accepted
- **Context:** Duplicated TypeScript interfaces between frontend and backend drift over time, and raw database models must not leak as public API contracts.
- **Decision:** Define all API request/response schemas, error envelopes, and pagination contracts in `packages/contracts` using Zod.
- **Rationale:** Single source of truth providing both compile-time TypeScript types (`z.infer`) and runtime boundary validation on both client and server.

## ADR-0004: Semantic Design Tokens (`@ops/ui`)
- **Status:** Accepted
- **Context:** Enterprise operational software requires calm, consistent, high-readability interfaces without AI-generated visual clutter.
- **Decision:** Centralize all colors, typography, spacing, radii, shadows, z-index, and motion values as semantic CSS custom properties in `packages/ui/src/tokens/tokens.css`.
- **Rationale:** Prevents hardcoded colors across pages, enforces consistent contrast and density, and supports future theme or density modes cleanly.
