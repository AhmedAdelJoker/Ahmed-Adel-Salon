# Reception Board — Accessibility Fixes (axe button-name)

## Problem

Live axe run against `http://localhost:5173/reception-board` reported:

```
/reception-board: 1 violations
  - [critical] button-name x1: .select
```

The `.select` class is applied by the shared `SelectTrigger` component
(`frontend/src/components/ui/select.tsx`, line 25: `"select premium-control-surface ..."`).
The Radix trigger renders a `<button>` with no accessible name when the
consumer provides neither `aria-label` nor `aria-labelledby`. On the board
page the offending trigger was the barber filter in `ReceptionToolbar`
(`<SelectTrigger className="...">` with only a `SelectValue` placeholder,
which is not an accessible name).

A second unlabeled `SelectTrigger` (the barber picker in
`FastClientDialog`) had the same defect: it sits under a visual `<label>`
that is not associated with the trigger.

## Evidence

- axe: `button-name` (critical), target `.select`, page `/reception-board`.
- `frontend/src/components/ui/select.tsx` puts `select` on every `SelectTrigger` button.
- `grep SelectTrigger frontend/src/features/reception` → only
  `ReceptionToolbar.tsx` and `FastClientDialog.tsx`.

## Files changed

| File | Change |
| --- | --- |
| `frontend/src/features/reception/components/ReceptionToolbar.tsx` | Added `aria-label={t("board.toolbar_barber_filter")}` to the barber-filter `SelectTrigger`. |
| `frontend/src/features/reception/components/FastClientDialog.tsx` | Added `aria-label={t("fast_client.barber_label")}` to the barber `SelectTrigger` (reuses the existing key). |
| `frontend/src/i18n/locales/ar/reception.json` | Added `board.toolbar_barber_filter`: `"تصفية حسب الخبير"`. |
| `frontend/src/i18n/locales/en/reception.json` | Added `board.toolbar_barber_filter`: `"Filter by barber"`. |

Notes:
- `ReceptionBoard.tsx` itself contains no `Select`; the violation came from
  the toolbar it renders.
- The native `<select>` elements in `WalkInTicketDialog` already have
  associated `<label htmlFor>` elements, so they are not affected.

## Tests run

From `frontend/`:

```
npx vitest run src/test/receptionBoard.test.ts src/test/receptionBoardRealtime.test.tsx \
  src/test/receptionBoardColumn.test.tsx src/test/receptionActionGuard.test.ts \
  src/test/walkInQueuePanel.test.tsx src/test/walkInTicketDialog.test.tsx
```

Result: **6 test files passed, 27 tests passed.**

```
npx tsc --noEmit
```

Result: **exit 0** (no type errors).

Playwright and dev servers were intentionally not run (final axe verification
is done by the orchestrator).

## Rollback

Revert the four files above (single-line/hunk changes):

- Remove the `aria-label` prop from both `SelectTrigger` usages.
- Remove the `toolbar_barber_filter` key from both `reception.json` files.

No behavior, layout, or data changes are involved; rollback is purely cosmetic
for assistive technology.
