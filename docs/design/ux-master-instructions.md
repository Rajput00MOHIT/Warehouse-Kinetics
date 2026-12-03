# Product Design & UX Master Instructions
## Warehouse Management, Operations Intelligence & Supply Chain Platform

These instructions apply to every frontend feature, page, module, workflow, dashboard, form, table, and interaction developed in this project.

The product must feel like a professionally designed enterprise software platform—not a generic AI-generated dashboard, template-based admin panel, or visually overloaded ERP.

The primary objective is:

**Make complex warehouse operations simple, clear, fast, and reliable for everyday users.**

---

## 1. Design Philosophy

Follow these principles consistently:

- Clarity over decoration.
- Functionality over visual novelty.
- Simplicity without removing important operational information.
- Consistency across every module.
- High information density without visual clutter.
- Predictable interactions over clever interactions.
- Professional enterprise appearance without making the product feel outdated.
- User efficiency over unnecessary animations or visual effects.

Do not design screens merely to make them look impressive in screenshots.

Design them to help warehouse managers, supervisors, inventory controllers, operators, and administrators complete real tasks accurately.

---

## 2. Visual Direction

Use a clean, modern, professional enterprise SaaS visual language.

### Layout
- Use a consistent application shell and page structure.
- Maintain clear alignment and spacing.
- Use a predictable content hierarchy.
- Keep primary actions easy to locate.
- Avoid excessive card-based layouts.
- Use full-width tables and structured layouts when they communicate information better than cards.
- Avoid unnecessary nested containers.
- Keep pages visually calm and organized.

### Typography
- Use the existing design-system typography tokens.
- Establish clear hierarchy between page titles, section headings, labels, body text, metadata, and helper text.
- Prioritize readability at normal desktop working distances.
- Avoid excessively large headings inside operational screens.
- Do not use too many font weights or sizes.

### Colors
- Use semantic design tokens rather than hardcoded colors.
- Maintain consistent primary, secondary, neutral, success, warning, danger, and information colors.
- Use status colors only when they communicate meaningful operational states.
- Do not use multiple accent colors without a clear purpose.
- Maintain sufficient contrast and WCAG 2.2 AA accessibility.

### Surfaces and Components
- Use subtle borders and restrained shadows.
- Avoid unnecessary gradients, glassmorphism, glowing effects, excessive rounded corners, and decorative backgrounds.
- Do not turn every element into a separate card.
- Use the existing component library wherever possible.
- Extend existing components only when a genuine requirement exists.

---

## 3. Information Architecture & Page Structure

Every page must answer these questions clearly:

1. Where am I?
2. What information am I looking at?
3. What can I do here?
4. What is the most important next action?
5. What happens after I perform that action?

Use a consistent structure where appropriate:

- Breadcrumbs
- Page title
- Short contextual description, only when useful
- Primary action
- Secondary actions
- Search and filters
- Main content
- Pagination or supporting information

Do not force this structure onto every page when it is unnecessary.

Avoid redundant headings, repeated descriptions, and unnecessary introductory content.

---

## 4. Operational Tables & Data

Warehouse software is data-intensive. Tables must be designed for real operational work.

Every table should consider:

- Clear column labels
- Appropriate column widths
- Readable alignment
- Search and filtering
- Sorting where useful
- Pagination for large datasets
- Row selection when required
- Bulk actions when justified
- Loading, empty, error, and populated states
- Clear status indicators
- Row-level actions that do not clutter the interface

Use compact but readable table layouts.

Do not use decorative charts or metrics that have no operational purpose.

Never invent production metrics or business data to make a screen look populated.

Use clearly labelled development fixtures only when testing or demonstrating a feature.

---

## 5. Forms & Data Entry

Forms must minimize errors and unnecessary effort.

- Group related fields logically.
- Use clear labels.
- Provide useful helper text only where needed.
- Mark required fields correctly.
- Validate inputs at the appropriate time.
- Show errors beside the relevant field.
- Preserve user-entered data when validation fails.
- Use appropriate input types and units.
- Avoid unnecessarily long forms.
- Use progressive disclosure for advanced settings.
- Confirm destructive or irreversible actions.

Do not make users guess what a field means.

For warehouse-related data, use domain-appropriate terminology and measurement units.

---

## 6. Interaction & Feedback

Every interactive element must behave correctly.

Implement appropriate states:

- Default
- Hover
- Focus
- Active
- Disabled
- Loading
- Success
- Error
- Empty
- Unavailable

Provide clear feedback after user actions.

Use:
- Toasts for brief confirmations or non-blocking notifications.
- Inline messages for field-level validation.
- Dialogs for important confirmations.
- Drawers for contextual workflows when they preserve user context.
- Dedicated pages for complex workflows.

Avoid unnecessary modal dialogs.

Do not create buttons that do nothing or controls that only appear interactive.

---

## 7. Navigation & Workflow Design

The application must support users who perform repetitive tasks throughout the day.

- Keep navigation predictable.
- Use domain-based information architecture.
- Avoid excessive navigation levels.
- Preserve context when moving between related records.
- Make frequently used actions easy to access.
- Use consistent terminology across modules.
- Avoid creating multiple routes for the same purpose without a clear reason.

Design workflows around the user's actual task—not around the database structure.

---

## 8. Responsive Design

Although this is primarily an enterprise desktop application, it must remain usable on smaller screens.

- Support desktop, tablet, and mobile layouts.
- Avoid horizontal overflow wherever possible.
- Use responsive navigation.
- Adapt tables intelligently.
- Preserve critical actions on smaller screens.
- Do not simply shrink desktop layouts.

Prioritize practical usability over decorative responsive transformations.

---

## 9. Accessibility

Follow WCAG 2.2 AA principles.

- Semantic HTML
- Keyboard navigation
- Visible focus states
- Appropriate ARIA attributes
- Accessible labels
- Sufficient color contrast
- Screen-reader-friendly feedback
- Logical tab order
- Reduced-motion support

Accessibility must be implemented as part of the component and workflow—not added later.

---

## 10. Design System Rules

Before creating a new component:

1. Check whether an existing component already solves the requirement.
2. Reuse existing tokens and patterns.
3. Extend an existing component if appropriate.
4. Create a new reusable component only when justified.
5. Document important variants and interaction states.
6. Add tests for meaningful behaviour.

Do not create duplicate components with slightly different styling.

Avoid one-off CSS that creates inconsistency across modules.

---

## 11. Development Rules

For every new module:

1. Understand the business workflow first.
2. Identify the user and their primary task.
3. Define the page structure.
4. Identify required components and data states.
5. Implement the frontend using the existing design system.
6. Connect real APIs when available.
7. Implement validation and feedback.
8. Test responsive behaviour and accessibility.
9. Verify consistency with existing modules.

Do not build a static visual mockup and call it a completed feature.

Do not modify unrelated modules or redesign the application shell without an explicit requirement.

---

## 12. Design Quality Review

Before marking any screen complete, review it against these questions:

- Is the purpose of the page immediately clear?
- Is the primary action obvious?
- Is the layout clean and balanced?
- Is information easy to scan?
- Are unnecessary cards, borders, colors, and decorations removed?
- Are all controls functional?
- Are loading, empty, error, and success states handled?
- Is the screen consistent with the existing design system?
- Can the intended user complete the task efficiently?
- Does the screen look like a cohesive part of a real enterprise product?

If the screen looks generic, cluttered, inconsistent, or unnecessarily complicated, refine it before proceeding.

**Final rule:** Every module must feel like it belongs to one unified, carefully designed product. Do not sacrifice usability for visual effects, and do not sacrifice visual quality for raw functionality.
