# Phase 1 — Guidance Architecture

## 1. Shared Domain Contracts (`packages/contracts/src/guidance/guidance.contract.ts`)
- **`GuidanceCategorySchema`**: `SETUP_REQUIRED`, `ACTION_REQUIRED`, `APPROVAL_REQUIRED`, `WAITING_FOR_ANOTHER_ROLE`, `BLOCKED`, `OVERDUE`, `HANDOFF_REQUIRED`, `INFORMATIONAL`, `COMPLETED`.
- **`OperationalGuidanceItemSchema`**: Captures `id`, `sourceModule`, `sourceEntityType`, `sourceEntityId`, `category`, `priority`, `actionTitle`, `actionDescription`, `businessReason`, `currentWorkflowState`, `requiredNextAction`, `responsibleRole`, `responsibleEmployeeId`, `responsibleEmployeeName`, `initiatingRole`, `warehouseId`, `warehouseCode`, `clientId`, `clientName`, `requiredPermissions`, `isExecutableByCurrentUser`, `canExecuteReason`, `prerequisites`, `blockerReason`, `whatHappensNext`, `nextExpectedRole`, `dueAt`, `deepLink`, `createdAt`, `updatedAt`.
- **`OperationalGuidanceResponseSchema`**: Returns `context`, `primaryAction` (single top-ranked recommendation), `handoff` (`GuidanceHandoffSummary`), `setupItems`, `unresolvedCount`, `totalEvaluatedCount`, `emptyStateMessage`, and `generatedAt`.

## 2. Backend Engine (`backend/src/modules/guidance/`)
- **`guidance.evaluators.ts`**: Read-only domain evaluators querying authoritative PostgreSQL tables (`warehouses`, `zones`, `locations`, `clients`, `client_warehouse_allocations`, `client_contracts`, `rate_card_rules`, `products`, `billing_statements`, `billing_runs`, `billable_events`, `gate_passes`, `receipts`, `inbound_orders`, `putaway_tasks`, `damage_incidents`, `inventory_adjustments`, `cycle_count_sessions`, `outbound_orders`, `pick_tasks`, `pack_tasks`, `shipments`, `rma_requests`, `integration_outbound_outbox`).
- **`guidance.service.ts`**: Enforces RBAC, separation of duties (`createdBy !== principal.userId`), warehouse/client scopes, and ranks candidates by precedence:
  1. `BLOCKED`
  2. `OVERDUE`
  3. Assigned directly to current employee
  4. Executable by current user's roles
  5. `WAITING_FOR_ANOTHER_ROLE` / `HANDOFF_REQUIRED`
  6. `SETUP_REQUIRED`
  7. `INFORMATIONAL` / `COMPLETED`
- **`guidance.routes.ts`**:
  - `GET /api/v1/guidance/current` (`requireAuthentication`)
  - `POST /api/v1/guidance/orientation/acknowledge` (`requireAuthentication`)
