# Component Inventory (`@ops/ui`)

## Implemented in Phase 0

| Component | Category | Variants / Props | States Covered | Source |
|---|---|---|---|---|
| `Button` | Primitive | `primary`, `secondary`, `ghost`, `danger`; `sm`, `md`, `lg` | Default, Hover, Focus, Disabled, Loading | `packages/ui/src/primitives/Button.tsx` |
| `IconButton` | Primitive | `primary`, `secondary`, `ghost`, `danger`; `sm`, `md` | Default, Hover, Focus, Disabled | `packages/ui/src/primitives/Button.tsx` |
| `FormField` | Primitive | `label`, `required`, `helperText`, `error` | Default, Required, Error | `packages/ui/src/primitives/FormControls.tsx` |
| `Input` | Primitive | `leftIcon`, `hasError` | Default, Hover, Focus, Disabled, Error | `packages/ui/src/primitives/FormControls.tsx` |
| `Textarea` | Primitive | `hasError` | Default, Hover, Focus, Disabled, Error | `packages/ui/src/primitives/FormControls.tsx` |
| `Select` | Primitive | `options`, `hasError` | Default, Hover, Focus, Disabled, Error | `packages/ui/src/primitives/FormControls.tsx` |
| `Checkbox` | Primitive | `label`, `checked` | Unchecked, Checked, Focus, Disabled | `packages/ui/src/primitives/FormControls.tsx` |
| `Switch` | Primitive | `checked`, `onCheckedChange` | Off, On, Focus, Disabled | `packages/ui/src/primitives/FormControls.tsx` |
| `StatusBadge` | Primitive | `neutral`, `success`, `warning`, `danger`, `info` | Static semantic display | `packages/ui/src/primitives/DisplayPrimitives.tsx` |
| `Divider` / `Skeleton` / `Avatar` | Primitive | Size / initials | Static / Loading placeholder | `packages/ui/src/primitives/DisplayPrimitives.tsx` |
| `Alert` | Feedback | `info`, `success`, `warning`, `danger` | Static semantic feedback | `packages/ui/src/feedback/Feedback.tsx` |
| `EmptyState` / `LoadingState` / `ErrorState` | Feedback | `title`, `description`, `onAction` | Empty, Loading, Error recovery | `packages/ui/src/feedback/Feedback.tsx` |
| `ToastProvider` / `useToast` | Feedback | `info`, `success`, `warning`, `danger`, `durationMs` | Live-region stack, Auto-dismiss, Manual close | `packages/ui/src/feedback/Toast.tsx` |
| `Card` / `CardHeader` / `CardBody` | Data Display | `title`, `description`, `actions` | Container surface | `packages/ui/src/data-display/Card.tsx` |
| `DataTable` / `Pagination` | Data Display | `default`, `compact` density; `numeric` columns | Data, Loading, Error, Empty, Hover | `packages/ui/src/data-display/DataTable.tsx` |
| `TableToolbar` | Data Display | `searchValue`, `filters`, `actions` | Search input + filter/action slots | `packages/ui/src/data-display/TableToolbar.tsx` |
| `Tabs` / `Breadcrumbs` | Navigation | `activeId`, `items` | Default, Hover, Active, Focus | `packages/ui/src/data-display/Navigation.tsx` |
| `ConfirmationDialog` | Overlay | `destructive`, `confirmLabel`, `cancelLabel` | Closed, Open, Focus, Confirm/Cancel | `packages/ui/src/overlays/Overlays.tsx` |
| `Drawer` | Overlay | `open`, `title`, `onClose` | Closed, Open | `packages/ui/src/overlays/Overlays.tsx` |
| `Tooltip` | Overlay | `content`, `placement` (`top`, `bottom`) | Hover, Focus, Escape dismiss | `packages/ui/src/overlays/Tooltip.tsx` |
| `DropdownMenu` | Overlay | `items`, `align` (`left`, `right`) | Closed, Open, Escape/Outside dismiss, Disabled item | `packages/ui/src/overlays/DropdownMenu.tsx` |

## Deferred to Phase 1+
- `DatePicker`, `Combobox` (searchable select), `Popover`, `DetailPanel`, `ActivityTimeline`
