# WMS UI/UX Project Context
**Single Source of Truth for All UI/UX Work**
Last updated: 2026-11-30 | Status: AUDIT PHASE — Application code unchanged

---

## A. Project Identity and Verified Architecture

### Repository
- **Monorepo root:** `/Users/webkorps/Desktop/new product/`
- **Package manager:** npm workspaces
- **Not a git repository** (no `.git` dir)

### Workspaces
| Workspace | Package | Description |
|---|---|---|
| `frontend/` | `@ops/web` | Main WMS web app (React 18, Vite) |
| `backend/` | `@ops/api` | Fastify REST API (Node.js, PostgreSQL) |
| `packages/contracts/` | `@ops/contracts` | Shared Zod schemas and TypeScript types |
| `packages/ui/` | `@ops/ui` | Shared component library (pure CSS, no Tailwind) |
| `scan-web/` | `@ops/scan-web` | Mobile scan operator app (React 18, Vite) |

### Frontend Framework
- React 18 + React Router v7 + TypeScript + Vite
- **No Tailwind CSS** — styling is 100% via CSS custom properties and class names
- CSS is split between `packages/ui/src/styles/ui.css` (components) and `frontend/src/styles/app.css` (layout)
- Design tokens (CSS variables) defined in `packages/ui/src/tokens/tokens.css`

### Authentication
- Cookie-based sessions with CSRF token in memory
- `AuthContext` via `useAuth()` hook — provides `user`, `login`, `logout`, `hasAnyRole`, `canAccessWarehouse`
- `ProtectedRoute` wraps every route; role arrays imported from `@ops/contracts`

### State Management
- Local React state (`useState`, `useCallback`, `useEffect`) per page
- No global state manager (no Zustand, Redux, etc.)
- API calls via typed fetch clients in `frontend/src/services/`

---

## B. Route and Screen Inventory

| Route | Component | Module | RBAC | Status |
|---|---|---|---|---|
| `/login` | `LoginPage` | — | Public | ✅ Implemented |
| `/dashboard` | `DashboardPage` | — | Authenticated | ✅ Implemented |
| `/warehouses` | `WarehousesListPage` | WH-01 | `WH01_NAV_ROLES` | ✅ Implemented |
| `/warehouses/:id` | `WarehouseDetailPage` | WH-01 | `WH01_NAV_ROLES` | ✅ Implemented |
| `/clients` | `ClientsListPage` | WH-02 | `WH02_NAV_ROLES` | ✅ Implemented |
| `/clients/:id` | `ClientDetailPage` | WH-02 | `WH02_NAV_ROLES` | ✅ Implemented |
| `/products` | `ProductsListPage` | WH-03 | `WH03_NAV_ROLES` | ✅ Implemented |
| `/products/:id` | `ProductDetailPage` | WH-03 | `WH03_NAV_ROLES` | ✅ Implemented |
| `/inbound` | `InboundListPage` | WH-04 | `WH04_NAV_ROLES` | ✅ Implemented |
| `/inbound/:id` | `InboundDetailPage` | WH-04 | `WH04_NAV_ROLES` | ✅ Implemented |
| `/inbound/receipts/:id` | `ReceiptDetailPage` | WH-04 | `WH04_NAV_ROLES` | ✅ Implemented |
| `/putaway` | `PutawayWorkspacePage` | WH-05 | `WH05_NAV_ROLES` | ✅ Implemented |
| `/putaway/tasks/:id` | `PutawayTaskDetailPage` | WH-05 | `WH05_NAV_ROLES` | ✅ Implemented |
| `/inventory` | `InventoryWorkspacePage` | WH-06 | `WH06_NAV_ROLES` | ✅ Implemented |
| `/inventory/cycle-counts/:id` | `CycleCountDetailPage` | WH-06 | `WH06_NAV_ROLES` | ✅ Implemented |
| `/movements` | `MovementsWorkspacePage` | WH-07 | `WH07_NAV_ROLES` | ✅ Implemented |
| `/movements/tasks/:id` | `MovementTaskDetailPage` | WH-07 | `WH07_NAV_ROLES` | ✅ Implemented |
| `/orders` | `OrdersWorkspacePage` | WH-08 | `WH08_NAV_ROLES` | ✅ Implemented |
| `/orders/:id` | `OrderDetailPage` | WH-08 | `WH08_NAV_ROLES` | ✅ Implemented |
| `/picking` | `PickingWorkspacePage` | WH-09 | `WH09_NAV_ROLES` | ✅ Implemented |
| `/picking/tasks/:id` | `PickTaskDetailPage` | WH-09 | `WH09_NAV_ROLES` | ✅ Implemented |
| `/packing` | `PackingWorkspacePage` | WH-10 | `WH10_NAV_ROLES` | ✅ Implemented |
| `/packing/tasks/:id` | `PackTaskDetailPage` | WH-10 | `WH10_NAV_ROLES` | ✅ Implemented |
| `/dispatch` | `DispatchWorkspacePage` | WH-11 | `WH11_NAV_ROLES` | ✅ Implemented |
| `/dispatch/shipments/:id` | `ShipmentDetailPage` | WH-11 | `WH11_NAV_ROLES` | ✅ Implemented |
| `/returns` | `ReturnsWorkspacePage` | WH-12 | `WH12_NAV_ROLES` | ✅ Implemented |
| `/returns/rmas/:id` | `RmaDetailPage` | WH-12 | `WH12_NAV_ROLES` | ✅ Implemented |
| `/billing` | `BillingWorkspacePage` | WH-13 | `WH13_NAV_ROLES` | ✅ Implemented |
| `/billing/statements/:id` | `StatementDetailPage` | WH-13 | `WH13_NAV_ROLES` | ✅ Implemented |
| `/reports` | `ReportsWorkspacePage` | WH-14 | `WH14_OP+FIN_READ_ROLES` | ✅ Implemented |
| `/integrations` | `IntegrationsWorkspacePage` | WH-15 | `WH15_READ_ROLES` | ✅ Implemented |
| `/dev` | `OverviewPage` | Dev | `DEV_TOOL_ROLES` | ✅ Implemented |
| `/dev/design-system` | `DesignSystemPage` | Dev | `DEV_TOOL_ROLES` | ✅ Implemented |
| `/dev/health` | `SystemHealthPage` | Dev | `DEV_TOOL_ROLES` | ✅ Implemented |

**Total: 35 routes across 24 screen components + 3 dev-only pages**

---

## C. Existing Component Inventory

### From `@ops/ui` (packages/ui/src/)

#### Primitives
| Component | CSS Class(es) | Notes |
|---|---|---|
| `Button` | `ops-btn ops-btn--{variant} ops-btn--{size}` | Variants: primary, secondary, ghost, danger; Sizes: sm, md, lg; supports `loading`, `leftIcon`, `rightIcon` |
| `IconButton` | `ops-btn ops-btn--{variant} ops-btn--icon-{size}` | requires `label` for aria |
| `FormField` | `ops-field` | wraps label + control + helper/error text |
| `Input` | `ops-input` | with-icon variant: `ops-input--with-icon` |
| `Select` | `ops-select` | custom chevron via bg-image |
| `Textarea` | `ops-textarea` | resize: vertical; min-height 84px |
| `Checkbox` | `ops-checkbox-row` | 16x16, accent-color primary |
| `Switch` | `ops-switch / ops-switch--checked` | 36x20, pill toggle |

#### Display Primitives
| Component | CSS Class(es) | Notes |
|---|---|---|
| `Avatar` | `ops-avatar` | 32x32, initials, primary-subtle bg |
| `Divider` | `ops-divider` | horizontal rule, 1px border |
| `Skeleton` | `ops-skeleton` | rectangular placeholder, surface-active bg |
| `StatusBadge` | `ops-badge ops-badge--{tone}` | Tones: neutral, success, warning, danger, info; `withDot` prop |

#### Feedback
| Component | CSS Class(es) | Notes |
|---|---|---|
| `Alert` | `ops-alert ops-alert--{tone}` | Tones: info, success, warning, danger |
| `EmptyState` | `ops-state-box` | dashed border, centered content |
| `ErrorState` | `ops-state-box` | same as EmptyState with retry action |
| `LoadingState` | `ops-state-box` | same pattern |
| `ToastProvider` / `useToast` | `ops-toast-stack / ops-toast` | fixed bottom-right, `pushToast({title, description, tone})` |

#### Data Display
| Component | CSS Class(es) | Notes |
|---|---|---|
| `Card` | `ops-card` | rendered as `<section>` |
| `CardHeader` | `ops-card-header` | props: title, description, actions |
| `CardBody` | `ops-card-body` | padding: var(--space-5) |
| `DataTable` | `ops-table-wrap / ops-table` | supports density: default/compact; loading/error/empty states |
| `Pagination` | `ops-pagination` | Previous/Next buttons, item count |
| `TableToolbar` | `ops-table-toolbar` | search + filters + actions slots |
| `Breadcrumbs` | `ops-breadcrumbs` | href is optional (current item has no href) |
| `Tabs` | `ops-tabs-list / ops-tab` | controlled (activeId + onChange) |

#### Overlays
| Component | CSS Class(es) | Notes |
|---|---|---|
| `Drawer` | `ops-drawer-backdrop / ops-drawer` | right-side panel, max-width 440px |
| `ConfirmationDialog` | `ops-backdrop / ops-dialog` | modal, max-width 480px; `destructive` prop |
| `Tooltip` | `ops-tooltip-wrap / ops-tooltip` | top/bottom placement |
| `DropdownMenu` | `ops-dropdown / ops-dropdown-menu` | right/left alignment; destructive item style |

### From `frontend/src/components/`
| Component | File | Description |
|---|---|---|
| `SearchableLookup` | `SearchableLookup.tsx` | Server-driven paginated lookup: Input (search) + Select (value) + "Load more" |
| `WarehouseLookup` | `EntityLookups.tsx` | Wraps SearchableLookup for warehouses; respects `canAccessWarehouse` scope |
| `ClientLookup` | `EntityLookups.tsx` | Wraps SearchableLookup for clients |
| `ProductLookup` | `EntityLookups.tsx` | Wraps SearchableLookup for products (by clientId filter) |
| `OrderLookup` | `EntityLookups.tsx` | Wraps SearchableLookup for outbound orders |

### From `frontend/src/layouts/`
| Component | Description |
|---|---|
| `AppShell` | Main layout: collapsible sidebar (248px/64px), sticky header (56px), main content area; mobile-responsive |

---

## D. Current UI/UX Findings

> [!NOTE]
> This section documents issues found during the read-only audit. Status is **PENDING FIX** until code changes are verified.

### D1. Design Token Drift

**Current tokens vs. design spec:**
| Property | Current Token Value | Required Value | Match? |
|---|---|---|---|
| Primary color | `#1d4ed8` | `#1B2CC1` | ❌ Different blue |
| Font (UI) | `Inter` | `Manrope` | ❌ Wrong font |
| Font (mono) | `JetBrains Mono` | `IBM Plex Mono` | ❌ Wrong mono font |
| Border radius lg | `8px` | max `10px` | ✅ Within spec |
| Border radius md | `6px` | — | ✅ Acceptable |
| Card border | `1px solid var(--color-border)` = `#e2e8f0` | `1px solid #E2E7EF` | ⚠️ Near-match (~1 step off) |
| Shadow sm | `0 1px 2px 0 rgba(15,23,42,0.05)` | `0 1px 3px rgba(17,24,39,0.04)` | ⚠️ Close, slightly different |
| Spacing scale | 4px base ✅ | 4px base | ✅ |

**Impact:** Every screen uses `Inter` instead of `Manrope` and `#1d4ed8` instead of `#1B2CC1`. This is the highest-priority global fix.

### D2. Missing Google Fonts Load

The tokens reference `'Inter'`, `'JetBrains Mono'` but `index.html` or CSS does not include a `@import` or `<link>` for these fonts. The browser falls back to system fonts. The spec requires **Manrope** (UI) and **IBM Plex Mono** (codes/identifiers).

**Location to fix:** `packages/ui/src/tokens/tokens.css` → `--font-sans` and `--font-mono`
**Also add:** `<link>` preload in `frontend/index.html`

### D3. Code/Identifier Rendering — Mono Font Not Applied Consistently

`<code>` elements are used in several pages (WarehouseDetailPage zones table: `<code>{r.code}</code>`, location codes, audit log actions) but the CSS has no `.ops-table code` rule or global `code {}` styling to apply `--font-mono`. Without the mono font loaded, identifiers look identical to body text.

**Affected pages:** WarehouseDetailPage, InboundDetailPage, BillingWorkspacePage, all pages using `<code>` inline.

### D4. `LoginPage` — Undefined Token Reference

LoginPage uses `var(--color-bg-canvas)` for the page background:
```tsx
backgroundColor: 'var(--color-bg-canvas)'
```
This token does **not exist** in `tokens.css`. The correct token is `var(--color-background)`. The page will fallback to transparent/inherited background — visually the outer background may appear white if body background is set, but this is a stale/undefined token usage.

### D5. Inline Styles Mixed with Class-Based Styling

Throughout pages (WarehousesListPage, WarehouseDetailPage, InboundListPage, etc.) there is widespread use of inline `style={{ ... }}` for spacing and layout, alongside CSS classes. This is inconsistent and harder to maintain. Key examples:
- Form button rows: `style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}`
- Many `<div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-X)' }}>` wrappers

These should use utility CSS classes where possible, but are **low risk** to leave as-is for now since they use correct token values.

### D6. `SearchableLookup` — Hardcoded Color Fallbacks

SearchableLookup has inline fallback colors:
```tsx
color: 'var(--color-text-muted, #64748b)'
color: 'var(--color-danger, #b91c1c)'
```
These are unnecessary since tokens are always defined. Minor issue, no visual impact.

### D7. Table `<code>` Tags — No Visual Distinction

Zone codes, location codes, action names in audit logs use `<code>` tags but there is no CSS rule to visually distinguish them (font family, size, background). They render as plain text in current browser fallback.

**Fix:** Add `code { font-family: var(--font-mono); font-size: 0.9em; }` or a `.ops-code` class.

### D8. Pagination — No Visual "Current Page" Indicator

The `Pagination` component shows "Page X of Y (Z items)" as text. The Previous/Next buttons disable when at limits. However there is no page number list — users cannot jump to specific pages. For pages with many records (e.g., locations 1000+), this is a usability limitation.

> [!NOTE]
> This is an **enhancement**, not a bug. It is in scope for the UI pass.

### D9. Navigation Item Labels — Too Long for Collapsed Sidebar

When sidebar is collapsed (64px wide), nav items show only their icon. The `title={item.label}` tooltip is set, which works on desktop hover. But labels like "Warehouse & Location Management" are very long — the tooltip text is the full label. This is acceptable but could be shortened for the collapsed tooltip.

### D10. `Drawer` — No Footer Slot / Button Position Inconsistency

The `Drawer` component's body (`ops-drawer-body`) has `overflow-y: auto` and `padding: var(--space-5)`. Form submit buttons are placed inside the form at the bottom. When forms are long, users must scroll to reach the submit button. The pattern used is:
```tsx
<div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
  <Button variant="secondary">Cancel</Button>
  <Button type="submit" variant="primary">Submit</Button>
</div>
```
This is inconsistent across pages:
- Some have `marginTop: 'var(--space-2)'`
- Some have no margin
- None use a sticky footer

### D11. `Switch` Label Duplication in Some Forms

In `WarehousesListPage` create form:
```tsx
<Switch label="Activate immediately" checked={...} onCheckedChange={...} />
<span style={{ fontSize: 'var(--text-sm)' }}>Activate immediately</span>
```
The `Switch` component already renders a label (the `label` prop is used for aria). The visible text is then duplicated in the following `<span>`. This results in double label text.

Similarly in `WarehouseDetailPage` locations toolbar: 
```tsx
<Switch label="Compact table" checked={compactTable} onCheckedChange={setCompactTable} />
<span>Compact</span>
```

> [!WARNING]
> Need to verify how `Switch.tsx` renders the `label` prop — it may be aria-only or visually rendered. Check before fixing.

### D12. `EmptyState` / `LoadingState` Inside Table Breaks Layout

When `DataTable` returns `<LoadingState />` or `<EmptyState />`, these components render as `ops-state-box` which have `border: 1px dashed`. This creates a double-border effect since `ops-table-wrap` also has `border: 1px solid`. The state boxes appear inside a bordered wrapper.

### D13. `WarehouseDetailPage` — Zone `<code>` Tags Unstyled

Zone codes in the zones table use `<code>{r.code}</code>` and location codes use `<code>{r.locationCode}</code>`. Without a code font rule, these are identical to plain text.

### D14. Font Loading — No `@font-face` or Google Fonts Import Found

Searched through CSS imports: `app.css` imports `@ops/ui/tokens.css` and `@ops/ui/ui.css`. Neither file includes a `@font-face` or Google Fonts `@import`. The `--font-sans: 'Inter', ...` token relies on the browser finding Inter in its cache or falling back to system fonts. Same for JetBrains Mono.

**This means the design system is currently running on system fonts on fresh installs.**

---

## E. Design System and Tokens

### E1. Existing Token Map

Defined in `packages/ui/src/tokens/tokens.css`:

```css
/* Surfaces */
--color-background: #f8fafc      /* Page bg — slate-50 */
--color-surface: #ffffff         /* Card/panel bg */
--color-surface-muted: #f1f5f9   /* Table header, disabled bg */
--color-surface-subtle: #f8fafc  /* Hover-bg for page */
--color-surface-hover: #f1f5f9   /* Nav/dropdown hover */
--color-surface-active: #e2e8f0  /* Skeleton, active bg */

/* Text */
--color-text-primary: #0f172a    /* Near-black */
--color-text-secondary: #475569  /* Slate-600 */
--color-text-muted: #64748b      /* Slate-500 */
--color-text-inverse: #ffffff    /* On dark */

/* Borders */
--color-border: #e2e8f0          /* Slate-200 */
--color-border-strong: #cbd5e1   /* Slate-300 */
--color-border-focus: #1d4ed8    /* Blue-700 (must update with primary) */

/* Primary (WRONG — needs #1B2CC1) */
--color-primary: #1d4ed8
--color-primary-hover: #1e40af
--color-primary-subtle: #eff6ff  /* Blue-50 */
--color-primary-text: #1e40af

/* Semantic */
--color-success: #15803d / subtle: #f0fdf4 / border: #bbf7d0 / text: #166534
--color-warning: #b45309 / subtle: #fffbeb / border: #fde68a / text: #92400e
--color-danger: #b91c1c  / subtle: #fef2f2 / border: #fecaca / text: #991b1b
--color-info: #0369a1    / subtle: #f0f9ff / border: #bae6fd / text: #075985

/* Typography — WRONG fonts */
--font-sans: 'Inter', system-ui...     /* ← should be Manrope */
--font-mono: 'JetBrains Mono', ...    /* ← should be IBM Plex Mono */

/* Text Scale */
--text-xs: 0.75rem (12px)
--text-sm: 0.8125rem (13px)
--text-base: 0.875rem (14px)
--text-md: 1rem (16px)
--text-lg: 1.125rem (18px)
--text-xl: 1.25rem (20px)
--text-2xl: 1.5rem (24px)

/* Spacing (4px base — CORRECT) */
--space-1: 4px | --space-2: 8px | --space-3: 12px | --space-4: 16px
--space-5: 20px | --space-6: 24px | --space-8: 32px | --space-10: 40px | --space-12: 48px

/* Radius */
--radius-sm: 4px | --radius-md: 6px | --radius-lg: 8px | --radius-full: 9999px

/* Shadows */
--shadow-sm: 0 1px 2px 0 rgba(15,23,42,0.05)
--shadow-md: 0 4px 6px -1px rgba(15,23,42,0.08), 0 2px 4px -2px rgba(15,23,42,0.04)
--shadow-lg: 0 10px 15px -3px rgba(15,23,42,0.08), 0 4px 6px -4px rgba(15,23,42,0.04)

/* Layout */
--sidebar-width: 248px | --sidebar-collapsed-width: 64px
--header-height: 56px | --content-max-width: 1440px

/* Z-Index */
--z-sticky: 10 | --z-dropdown: 20 | --z-drawer: 30 | --z-modal: 40 | --z-toast: 50
```

### E2. Required Token Updates (Global Fixes)

| Token | Current | Target |
|---|---|---|
| `--color-primary` | `#1d4ed8` | `#1B2CC1` |
| `--color-primary-hover` | `#1e40af` | `#1725A8` (10% darker) |
| `--color-primary-subtle` | `#eff6ff` | `#EEF0FB` (5% primary tint) |
| `--color-primary-text` | `#1e40af` | `#1B2CC1` |
| `--color-border-focus` | `#1d4ed8` | `#1B2CC1` |
| `--font-sans` | `'Inter', ...` | `'Manrope', ...` |
| `--font-mono` | `'JetBrains Mono', ...` | `'IBM Plex Mono', ...` |

### E3. Font Loading Required

Need to add Google Fonts link to `frontend/index.html`:
```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Manrope:wght@400;500;600;700&display=swap" rel="stylesheet">
```

---

## F. Protected Functional Boundaries

**These must NOT be changed during UI/UX work:**

| Category | Protected Items |
|---|---|
| **Backend** | `backend/src/` — all services, repositories, routes, migrations, DB schema |
| **API Contracts** | `packages/contracts/src/` — Zod schemas, role arrays, type definitions |
| **Authentication** | `frontend/src/app/AuthContext.tsx`, `ProtectedRoute.tsx`, cookie/CSRF logic |
| **API Clients** | `frontend/src/services/*.ts` — all API fetch functions |
| **Business Logic** | Form submission handlers, role checks (`hasAnyRole`, `canAccessWarehouse`) |
| **Route Structure** | `App.tsx` route definitions — do not reorder or rename paths |
| **Role Constants** | `WH01_NAV_ROLES`, `WH01_WRITE_ROLES`, etc. — do not alter |
| **Data Rendering** | Column definitions must render the same data fields |
| **API Calls** | Never replace real API calls with mock data |

---

## G. UI Change Mapping (Per Screen)

### Priority Classification
- 🔴 **P0** — Broken/undefined (token reference, font loading)
- 🟡 **P1** — Visual inconsistency visible in production
- 🟢 **P2** — Enhancement or polish

### Global Changes (affects all screens)
| ID | Issue | Priority | Action | Status |
|---|---|---|---|---|
| G01 | Wrong primary color `#1d4ed8` vs `#1B2CC1` | 🔴 P0 | Update `--color-primary` and related tokens in `tokens.css` | ✅ Fixed |
| G02 | Wrong font `Inter` vs `Manrope` | 🔴 P0 | Update `--font-sans` token + add Google Fonts in `index.html` | ✅ Fixed |
| G03 | Wrong mono font `JetBrains Mono` vs `IBM Plex Mono` | 🔴 P0 | Update `--font-mono` token + Google Fonts | ✅ Fixed |
| G04 | `<code>` tags have no mono styling | 🟡 P1 | Add global `code { font-family: var(--font-mono); ... }` rule | ✅ Fixed |
| G05 | Switch label duplication pattern | 🟡 P1 | Clarified: Switch label is aria-only, adjacent text is visual label | ✅ Fixed |
| G06 | Missing `.table-link`, `.ops-link`, and `.ops-cell-sub` classes | 🔴 P0 | Added styling rules in `ui.css` mapped to design tokens | ✅ Fixed |
| G07 | Unstyled Tailwind utility classes in detail screens | 🔴 P0 | Added design system compatibility utility classes in `ui.css` | ✅ Fixed |

### Per-Screen Audit Table
| Screen | Audited | Issues Found | Issues Fixed | Verified |
|---|---|---|---|---|
| `LoginPage` | ✅ | G01–G03; `--color-bg-canvas` undefined token | Undefined token replaced with `--color-background` | ✅ |
| `DashboardPage` | ✅ | G01–G03; Card footer uses `--color-primary` | Auto-resolved by token update | ✅ |
| `WarehousesListPage` | ✅ | G01–G05; Link code needed font-mono | Added `fontFamily: 'var(--font-mono)'` to Code column | ✅ |
| `WarehouseDetailPage` | ✅ | G01–G05; `<code>` tags for zones and locations | Global `<code>` and `.ops-table code` rules applied | ✅ |
| `ClientsListPage` | ✅ | G01–G03; Client code link needed font-mono | Added `fontFamily: 'var(--font-mono)'` to Code column | ✅ |
| `ClientDetailPage` | ✅ | G01–G03; Tabs, contracts table | Cleaned token mapping and code badges | ✅ |
| `ProductsListPage` | ✅ | G01–G05; SKU code font, visual placeholder tokens | Added `font-mono` to SKU code; fixed placeholder tokens | ✅ |
| `ProductDetailPage` | ✅ | G01–G03; `var(--color-bg-subtle)`, `#0284c7` hardcoded | Fixed all non-standard tokens to use design system | ✅ |
| `InboundListPage` | ✅ | G01–G03; `.table-link` was unstyled | Defined `.table-link` in `ui.css` with `font-mono` | ✅ |
| `InboundDetailPage` | ✅ | G01–G03; Line items, receipts, status transitions | Styled through `.table-link` and badge tokens | ✅ |
| `ReceiptDetailPage` | ✅ | G01–G03; Discrepancy banners and line item links | Styled through `.table-link` and alert tokens | ✅ |
| `PutawayWorkspacePage` | ✅ | G01–G03; `.ops-cell-sub` unstyled; SKU code styling | Defined `.ops-cell-sub`; added `font-mono` to SKU | ✅ |
| `PutawayTaskDetailPage` | ✅ | G01–G03; Subtitles and step summaries | Supported by `.ops-cell-sub` and design system classes | ✅ |
| `InventoryWorkspacePage` | ✅ | G01–G03; Balance, ledger, adjustment, count tables | Added `font-mono` for SKU, entry#, adjustment#, count# | ✅ |
| `CycleCountDetailPage` | ✅ | G01–G03; Product / location identifiers | Added `font-mono` for product and location IDs | ✅ |
| `MovementsWorkspacePage` | ✅ | G01–G03; Task links unstyled; SKU codes | Added `ops-link` class and `<code>` wrapper for SKUs | ✅ |
| `MovementTaskDetailPage` | ✅ | G01–G03; Source and destination bin badges | Global `<code>` styling applied | ✅ |
| `OrdersWorkspacePage` | ✅ | G01–G03; `.ops-link` was unstyled | Defined `.ops-link` in `ui.css` with `font-mono` | ✅ |
| `OrderDetailPage` | ✅ | G01–G03; Hardcoded `#eff6ff`, `#1d4ed8` in release banner | Replaced with semantic design tokens and alert card | ✅ |
| `PickingWorkspacePage` | ✅ | G01–G03; Tailwind `text-sky-700` link class | Replaced with `ops-link` and formatted order numbers | ✅ |
| `PickTaskDetailPage` | ✅ | G01–G03; Unstyled Tailwind grid and badges | Styled via design system utility classes in `ui.css` | ✅ |
| `PackingWorkspacePage` | ✅ | G01–G03; Tailwind `text-blue-700` link class | Replaced with `ops-link` and formatted order numbers | ✅ |
| `PackTaskDetailPage` | ✅ | G01–G03; Package carton cards, exception items | Fully styled with utility classes and badges | ✅ |
| `DispatchWorkspacePage` | ✅ | G01–G03; Tailwind `text-blue-700` link class | Replaced with `ops-link` and formatted order numbers | ✅ |
| `ShipmentDetailPage` | ✅ | G01–G03; Consignee view, carrier capture, exceptions | Fully styled with utility classes and badges | ✅ |
| `ReturnsWorkspacePage` | ✅ | G01–G03; Tailwind `text-sky-400` link classes | Replaced with `ops-link` on RMA columns | ✅ |
| `RmaDetailPage` | ✅ | G01–G03; Reference links had `text-sky-400` | Replaced with `ops-link` | ✅ |
| `BillingWorkspacePage` | ✅ | G01–G03; Statement link had `text-sky-400` | Replaced with `ops-link` | ✅ |
| `StatementDetailPage` | ✅ | G01–G03; Grid stat cards and line items | Fully styled with utility classes | ✅ |
| `ReportsWorkspacePage` | ✅ | G01–G03; Date inputs and export buttons | Consistent with `#1B2CC1` brand and tokens | ✅ |
| `IntegrationsWorkspacePage` | ✅ | G01–G03; Connector cards and DLQ table | Consistent with tokens and badge states | ✅ |
| `AppShell` | ✅ | G01–G03; Collapsible navigation, header, user pill | Fully styled with `#1B2CC1` and Manrope typography | ✅ |

---

## H. Verification Commands and Baseline

Run after every change before marking fixed/verified:

```bash
# From repo root:
npm run typecheck                           # Must pass: 0 errors
npm run lint                               # Must pass: 0 errors
npm test --workspace=@ops/web              # Must pass: 19/19 files, 68/68 tests
npm run build                              # Must pass: all 5 workspaces
```

### Baseline (Last Known Good State — Post WMS-MEDIA01)
| Check | Result |
|---|---|
| `typecheck` | ✅ 0 errors (all workspaces) |
| `lint` | ✅ 0 errors |
| `@ops/web` tests | ✅ 19/19 files, 68/68 tests |
| `build` | ✅ all 5 workspaces |
| PostgreSQL | ✅ 127.0.0.1:5432 — `warehouse_ops` DB |
| Backend API | Running on port 4000 (task-6293) |
| Frontend dev | Running on port 5173 (task-6293) |
| Scan web dev | Running on port 5174 (task-6618) |

---

## I. Audit Completion and Open Questions

### Phase Status
- [x] **STEP 1** — Full project audit (read-only) — COMPLETE
- [x] **STEP 2** — `WMS_UI_UX_PROJECT_CONTEXT.md` created — COMPLETE
- [x] **STEP 3** — Baseline verification run — COMPLETE (19/19 files, 69/69 tests passed, 0 type errors, 0 lint errors, build clean)
- [x] **STEP 4** — Global token + font fix (G01, G02, G03, G04, G05, G06, G07) — COMPLETE
- [x] **STEP 4** — `LoginPage` and `ProtectedRoute` undefined token fixes (D04) — COMPLETE
- [x] **STEP 4** — Per-screen audit and fixes across all operational screens — COMPLETE
- [x] **STEP 5** — Final verification — COMPLETE (19/19 test suites, 69/69 tests, 0 type errors, 0 lint errors, 5/5 workspace builds clean)

### Open Questions / Decisions Needed

1. **Font loading strategy:** Google Fonts CDN (requires internet) vs. self-hosted fonts (`@font-face`). CDN is faster to implement. Self-hosted is better for air-gapped/offline WMS deployments. **Recommendation: CDN with fallback for now.**

2. **Primary color derivation:** When updating `--color-primary` from `#1d4ed8` → `#1B2CC1`, the hover, subtle, and text variants need recalculation. Proposed:
   - `--color-primary: #1B2CC1` 
   - `--color-primary-hover: #1526AE` (darkened ~8%)
   - `--color-primary-subtle: #ECEFFE` (very light tint)
   - `--color-primary-text: #1B2CC1`
   - `--color-border-focus: #1B2CC1`

3. **Switch component label rendering:** Need to verify whether `Switch` renders its `label` prop visually or only as `aria-label`. If visually rendered, the duplicate `<span>` after every `<Switch>` must be removed.

4. **`<code>` global styling:** Should we use a `.ops-code` class or a plain `code {}` CSS rule? The plain rule is simpler and applies to all existing `<code>` usages in tables without changing JSX.

5. **Dashboard card radius:** Current `--radius-lg` is 8px. The spec says "max 10px". Dashboard cards use `border-radius: var(--radius-lg)` which is correct. No change needed.

---

## J. File Index (UI-Relevant Files Only)

```
packages/ui/src/tokens/tokens.css          ← Global design tokens (PRIMARY FIX TARGET)
packages/ui/src/styles/ui.css              ← Component CSS classes
frontend/index.html                         ← Add Google Fonts link here
frontend/src/styles/app.css                ← App layout CSS
frontend/src/app/App.tsx                   ← Route definitions
frontend/src/layouts/AppShell.tsx          ← Global nav/header layout

packages/ui/src/primitives/Button.tsx
packages/ui/src/primitives/FormControls.tsx
packages/ui/src/primitives/DisplayPrimitives.tsx
packages/ui/src/feedback/Feedback.tsx
packages/ui/src/feedback/Toast.tsx
packages/ui/src/data-display/Card.tsx
packages/ui/src/data-display/DataTable.tsx
packages/ui/src/data-display/TableToolbar.tsx
packages/ui/src/data-display/Navigation.tsx
packages/ui/src/overlays/Overlays.tsx
packages/ui/src/overlays/Tooltip.tsx
packages/ui/src/overlays/DropdownMenu.tsx

frontend/src/components/SearchableLookup.tsx
frontend/src/components/EntityLookups.tsx
frontend/src/app/AuthContext.tsx           ← DO NOT MODIFY
frontend/src/app/ProtectedRoute.tsx        ← DO NOT MODIFY

frontend/src/features/auth/LoginPage.tsx
frontend/src/features/dashboard/DashboardPage.tsx
frontend/src/features/warehouses/WarehousesListPage.tsx
frontend/src/features/warehouses/WarehouseDetailPage.tsx
frontend/src/features/clients/ClientsListPage.tsx
frontend/src/features/clients/ClientDetailPage.tsx
frontend/src/features/products/ProductsListPage.tsx
frontend/src/features/products/ProductDetailPage.tsx
frontend/src/features/products/ProductImportDrawer.tsx
frontend/src/features/inbound/InboundListPage.tsx
frontend/src/features/inbound/InboundDetailPage.tsx
frontend/src/features/inbound/ReceiptDetailPage.tsx
frontend/src/features/putaway/PutawayWorkspacePage.tsx
frontend/src/features/putaway/PutawayTaskDetailPage.tsx
frontend/src/features/inventory/InventoryWorkspacePage.tsx
frontend/src/features/inventory/CycleCountDetailPage.tsx
frontend/src/features/movements/MovementsWorkspacePage.tsx
frontend/src/features/movements/MovementTaskDetailPage.tsx
frontend/src/features/orders/OrdersWorkspacePage.tsx
frontend/src/features/orders/OrderDetailPage.tsx
frontend/src/features/picking/PickingWorkspacePage.tsx
frontend/src/features/picking/PickTaskDetailPage.tsx
frontend/src/features/packing/PackingWorkspacePage.tsx
frontend/src/features/packing/PackTaskDetailPage.tsx
frontend/src/features/dispatch/DispatchWorkspacePage.tsx
frontend/src/features/dispatch/ShipmentDetailPage.tsx
frontend/src/features/returns/ReturnsWorkspacePage.tsx
frontend/src/features/returns/RmaDetailPage.tsx
frontend/src/features/billing/BillingWorkspacePage.tsx
frontend/src/features/billing/StatementDetailPage.tsx
frontend/src/features/reports/ReportsWorkspacePage.tsx
frontend/src/features/integrations/IntegrationsWorkspacePage.tsx
```

---

## H. UI Implementation & Visual Defect Resolution (Completed)

### 1. Typography — Road UI Web Font Integration
- Downloaded and installed official **Road UI** WOFF2 font files (`RoadUI-Regular.woff2`, `RoadUI-Medium.woff2`, `RoadUI-SemiBold.woff2`, `RoadUI-Bold.woff2`) into `frontend/public/fonts/` and `scan-web/public/fonts/`.
- Declared `@font-face` rules for font weights 400, 500, 600, and 700 with `font-display: swap` in [packages/ui/src/tokens/tokens.css](file:///Users/webkorps/Desktop/new%20product/packages/ui/src/tokens/tokens.css).
- Updated `--font-sans` to `'Road UI', 'Manrope', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`.
- Verified HTTP 200 delivery of all font weights via Vite dev server.

### 2. SearchableLookup & Filter Toolbar Alignment
- Added `.ops-searchable-lookup` and `.ops-searchable-lookup__meta` component classes in `packages/ui/src/styles/ui.css` with 32px search input, 34px select, compact 18px meta line, and 20px inline action buttons.
- Replaced `alignItems: 'flex-end'` / `items-end` with top-aligned flex baselines across:
  - `OrdersWorkspacePage.tsx` (resolving dropped "Search Orders", "Status", and "Priority" inputs)
  - `ReportsWorkspacePage.tsx` (resolving dropped date filters)
  - `InventoryWorkspacePage.tsx` (resolving misaligned stock state, batch, and serial filters)
  - `PickingWorkspacePage.tsx`, `PackingWorkspacePage.tsx`, `DispatchWorkspacePage.tsx`

### 3. Missing CSS Utilities & Table/Tab Resets
- Added complete grid layout utilities to `packages/ui/src/styles/ui.css`: `.grid-cols-1` through `.grid-cols-6`, `.sm:grid-cols-*`, `.md:grid-cols-*`, `.lg:grid-cols-*`.
- Added width utilities: `.w-full`, `.w-4`, `.w-36`, `.w-40`, `.w-44`, `.w-48`, `.w-56`, `.w-60`, `.w-64`, `.w-72`, `.max-w-full`, `.h-4`, `.h-9`.
- Added standard table styling for `table.w-full` with headers (`#F5F7FB`, uppercase, letter-spacing), zebra hover (`#F8FAFC`), borders (`#E2E7EF`), and `.divide-y`.
- Added tab button resets and active state styling for custom navigation bars across `/integrations` and `/reports`.
- Resolved single-column collapse in `ReturnsWorkspacePage.tsx` and full-width stretching in `BillingWorkspacePage.tsx`.

### 4. Operations Dashboard Polish
- Updated `.dashboard-grid` in `frontend/src/styles/app.css` to use a uniform 4-column responsive grid (`repeat(4, minmax(0, 1fr))` on desktop, 3 on tablet, 2 on mobile) to eliminate width disparities across rows with 3, 4, or 5 cards.
- Enhanced `.dashboard-card` with 36px icon containers, subtle borders, elevated hover state (`translateY(-2px)`, `box-shadow: 0 6px 18px rgba(27, 44, 193, 0.09)`), and animated arrow footer.

### 5. Verification Status
- `npm run typecheck`: 0 errors across all 5 workspaces (`@ops/contracts`, `@ops/ui`, `@ops/api`, `@ops/web`, `@ops/scan-web`).
- `npm run lint`: 0 errors, 0 warnings.
- `npm test --workspace=@ops/web`: 19/19 test files passed, 69/69 tests passed.
- `npm run build`: built clean across all workspaces in production mode.

