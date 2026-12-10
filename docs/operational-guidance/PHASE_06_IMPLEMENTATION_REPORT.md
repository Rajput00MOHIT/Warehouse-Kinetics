# Phase 6 — Implementation Report

## Implemented Files
- **Contracts**: `packages/contracts/src/guidance/guidance.contract.ts`, exported in `packages/contracts/src/index.ts`.
- **Database Migration**: `backend/src/db/migrations/0064_operational_guidance_orientation.sql` (applied to PostgreSQL).
- **Backend**:
  - `backend/src/modules/guidance/guidance.evaluators.ts`
  - `backend/src/modules/guidance/guidance.service.ts`
  - `backend/src/modules/guidance/guidance.routes.ts`
  - Registered in `backend/src/app.ts`.
- **Frontend (`@ops/web`)**:
  - `frontend/src/app/ClientContext.tsx` (mounted in `frontend/src/app/App.tsx`)
  - `frontend/src/services/guidanceClient.ts`
  - `frontend/src/hooks/useOperationalGuidance.ts`
  - `frontend/src/components/guidance/OperationalGuidancePanel.tsx`
  - `frontend/src/components/guidance/OperationalGuidanceTrigger.tsx`
  - Mounted in `frontend/src/layouts/AppShell.tsx`.
- **Tests**: `backend/test/guidance.postgres.test.ts`.
