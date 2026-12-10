# Phase 5 — UX Specification

- **Header Trigger (`frontend/src/components/guidance/OperationalGuidanceTrigger.tsx`)**:
  - `Lightbulb` icon inside `AppShell` `.app-header-actions` with an understated count badge (`unresolvedCount`).
  - Preserves existing global search, bell work-queue button, user pill, and sign-out button.
- **Contextual Panel (`frontend/src/components/guidance/OperationalGuidancePanel.tsx`)**:
  - **A. Panel Header**: Title, unresolved count badge, active Warehouse badge, active Client badge (with inline Client Context selector), Refresh button, and Close button (`Escape` and outside-click supported).
  - **New Employee Orientation Banner**: Shown when `users.orientation_acknowledged_at IS NULL`; dismissed via `POST /api/v1/guidance/orientation/acknowledge` without altering any operational record.
  - **B. Primary Next Action**: Single top-ranked action with category badge, source module/state, business reason, Responsible Role vs. Assigned Employee, due date, blocker/prerequisites, read-only/unavailable explanation when `!isExecutableByCurrentUser`, and deep link (`Open Workflow` or `View Record`).
  - **C. Responsibility Handoff**: Initiated by → Current responsibility → Status → Next expected responsibility.
  - **D. What Happens Next?**: Explains the next valid workflow transition.
  - **E. Initial Setup Guidance**: Lists incomplete setup items with deep links.
