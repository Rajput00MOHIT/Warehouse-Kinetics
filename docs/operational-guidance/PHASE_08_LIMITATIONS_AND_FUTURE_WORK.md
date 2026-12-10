# Phase 8 — Limitations and Future Work

## Current Status Summary
- **Implemented & Tested**: Shared guidance contracts, backend evaluators across Setup/WH-01..WH-15/Gate/Damage (including draft inbound/outbound orders and pending billing adjustments), strict warehouse/client scope & RBAC enforcement, first-login orientation persistence (`0064`), `ClientContext`, `@ops/web` header trigger + contextual panel (with refresh-on-open), and `@ops/scan-web` `ScanGuidanceTrigger` in `ScanShell`.
- **Not Implemented / Future Work**:
  1. **Granular SLA Deadlines**: Guidance uses `due_date_utc` (WH-13 statements), `cutoff_at` (WH-08 orders), `expected_arrival_at` (WH-04 inbound), and 4h dwell (Gate), because other task tables (Putaway, Cycle Count, Damage) do not currently persist explicit SLA due timestamps.
  2. **Client-Side React Component Unit Tests**: UI behavior was verified via TypeScript compilation and Vite production builds across `@ops/web` and `@ops/scan-web`; dedicated Vitest/RTL tests for `OperationalGuidancePanel` can be added in a follow-up.
