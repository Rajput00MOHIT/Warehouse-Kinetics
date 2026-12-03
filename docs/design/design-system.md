# Design System Specification (Phase 0)

## 1. Design Principles

1. **Clarity over decoration:** No glassmorphism, decorative gradients, glowing effects, or empty marketing hero sections.
2. **Information hierarchy over visual density:** Use typography, alignment, and subtle borders (`--color-border`) instead of wrapping every metric in heavy cards.
3. **Operational speed:** Scanner-ready, keyboard-accessible controls with clear focus rings (`:focus-visible`).
4. **Consistency over novelty:** Semantic tokens govern every surface, text level, and status state.
5. **Explicit feedback & recovery:** Every async or destructive workflow accounts for loading, empty, error, and confirmation states.

## 2. Semantic Design Tokens

Defined in `packages/ui/src/tokens/tokens.css` and mirrored in `packages/ui/src/tokens/tokens.ts`:

- **Surfaces:** `--color-background` (`#f8fafc`), `--color-surface` (`#ffffff`), `--color-surface-muted` (`#f1f5f9`)
- **Text:** `--color-text-primary` (`#0f172a`), `--color-text-secondary` (`#475569`), `--color-text-muted` (`#64748b`)
- **Borders:** `--color-border` (`#e2e8f0`), `--color-border-strong` (`#cbd5e1`), `--color-border-focus` (`#1d4ed8`)
- **Semantic Intents:** `--color-primary` (`#1d4ed8`), `--color-success` (`#15803d`), `--color-warning` (`#b45309`), `--color-danger` (`#b91c1c`), `--color-info` (`#0369a1`)
- **Typography:** `--font-sans` (Inter / system sans), `--font-mono` (JetBrains Mono / tabular-nums for numeric columns)
- **Spacing:** 4px base scale (`--space-1` through `--space-12`)
- **Elevation:** Restrained `--shadow-sm`, `--shadow-md`, `--shadow-lg` for overlays only

## 3. Component Inventory

### Implemented in Phase 0 (`packages/ui`)
- **Primitives:** `Button`, `IconButton`, `FormField`, `Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, `StatusBadge`, `Divider`, `Skeleton`, `Avatar`
- **Feedback:** `Alert`, `EmptyState`, `LoadingState`, `ErrorState`
- **Data Display:** `Card`, `CardHeader`, `CardBody`, `DataTable` (sticky header, compact density, numeric alignment), `Pagination`, `Tabs`, `Breadcrumbs`
- **Overlays:** `ConfirmationDialog`, `Drawer`

### Planned for Future Phases (Not Yet Implemented)
- `DatePicker`, `Combobox` / searchable select, `Tooltip`, `Popover`, `DropdownMenu`, `Toast` notification stack, `TableToolbar`, `FilterBar`, `DetailPanel`, `ActivityTimeline`
