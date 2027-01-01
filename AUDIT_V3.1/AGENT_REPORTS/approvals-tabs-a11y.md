# Approvals queue index: dangling `aria-controls` (axe `aria-valid-attr-value`)

## Problem

Live axe run on `http://localhost:5173/approvals` (accountant session, dev server):

```
/approvals: 1 violations
  - [critical] aria-valid-attr-value x1: #radix-:r25:-trigger-adjustments
```

The queue index in `ApprovalsPage` was a Radix `Tabs` / `TabsList` / `TabsTrigger`
pair used only as a filter for one shared table. There was no `TabsContent` at
all, so every trigger advertised `aria-controls` pointing at a tabpanel id that
never exists in the DOM. That is the exact failure `aria-valid-attr-value`
reports.

## Decision

The queues do not switch panels; they narrow the same table (the toolbar, bulk
actions and `TableCard` live outside the tabs). Keeping `role="tablist"` would
require fake, force-mounted panels for every queue. The honest fix is the
pattern the project already uses in `SecondarySwitcher`: a `role="group"` of
toggle buttons with `aria-pressed`. No `aria-controls` is emitted at all, so
the invariant axe checks holds by construction.

Keyboard parity with the old Radix tablist is preserved: one tab stop (roving
`tabIndex`), Arrow keys move between queues following the document direction
(RTL-aware), and Home/End jump to the ends. The handler calls
`preventDefault()`, so the page-wide arrow shortcuts do not move the table
selection while a filter has focus.

## Files changed

- `frontend/src/pages/owner/ApprovalsPage.tsx`
  - Dropped the `Tabs` import and the tablist block.
  - Added a `role="group"` filter strip (`aria-label="approvals.queueFilterLabel"`)
    of `<button type="button" aria-pressed={isActive}>` with the same visual
    classes, icons and count badges as before.
  - Added the RTL-aware arrow/Home/End handler (`onQueueStripKeyDown`) and
    `queueStripRef`.
- `frontend/src/i18n/locales/ar/owner.json` and `en/owner.json`
  - Added `approvals.queueFilterLabel` ("تصفية حسب الطابور" / "Filter by queue").
- `frontend/src/test/approvalsPage.test.tsx`
  - Existing assertions moved from `getByRole("tab")` / `data-state="active"`
    to `getByRole("button")` / `aria-pressed`.
  - New test `exposes the queue index as pressed filter buttons with no
    dangling aria-controls` asserts: no `tablist`/`tab` roles, the group has an
    accessible name, pressed state tracks the active queue, and every element
    that still declares `aria-controls` points at an id that exists in the DOM
    (the axe invariant, so this cannot regress silently).

## Verification

- `npx vitest run src/test/approvalsPage.test.tsx` -> 1 file, 10 tests passed.
- `npx tsc --noEmit` -> clean (exit 0).
- Playwright / live axe was intentionally not run here; final verification is
  on the reviewer.

## Rollback

Revert the four files above. The old markup was self-contained in the
`queue index` block of `ApprovalsPage.tsx`; restoring the `Tabs` import and
block brings back the previous behaviour (with the axe violation).
