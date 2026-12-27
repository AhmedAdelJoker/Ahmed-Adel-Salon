# Customers Page — Accessibility Fixes (axe color-contrast / nested-interactive)

## Problem

Live axe run against `http://localhost:5173/customers` (cards view) reported:

```
/customers: 2 violations
  - [serious] color-contrast x3: .text-success.font-black inside customer cards (spend line)
  - [serious] nested-interactive x4: customer card div[role="button"]
    (aria-label="customer name — phone") contains interactive buttons
```

1. **color-contrast** — the spend figure in each card used
   `text-success` (= `--status-success` = emerald-600 `#059669`).
   On the white card surface (`--surface-raised: #ffffff`) that is **3.77:1**,
   below WCAG AA 4.5:1 for small text.
2. **nested-interactive** — the card container was a
   `motion.div role="button" tabIndex={0}` with its own `onClick`/`onKeyDown`
   while containing a checkbox and two `<button>`s (record / archive).
   The `role="button"` wrapper is what axe flags.

## Evidence

- axe output above (targets are inside `CustomerCards`).
- `frontend/src/styles/tokens.css`:
  - light: `--status-success: var(--emerald-600)`,
    `--status-success-content: var(--emerald-700)`,
    `--surface-raised: #ffffff`.
  - Measured contrast on white: emerald-600 `#059669` = 3.77:1 (fail),
    emerald-700 `#047857` = 5.49:1 (pass). Dark theme keeps
    `--status-success-content: var(--emerald-300)` on the dark raised
    surface (high contrast).
- `frontend/src/features/customers/components/CustomerCards.tsx` was the
  only source of both violations (`CustomerCards` is rendered by
  `frontend/src/pages/cashier/Customers.tsx`).

## Fixes

### 1. Contrast

`CustomerCards.tsx`: the spend value changed from `text-success` to
`text-success-content`. The global token was **not** changed (other screens
still use `text-success` where their background makes it valid).

### 2. Nested interactive

`CustomerCards.tsx`: the card container is now a plain non-interactive
`motion.div` (no `role`, `tabIndex`, `aria-label`, `onClick`, `onKeyDown`).
The open action is a real `<button>` on the customer name using the
**stretched-link** pattern (`after:absolute after:inset-0`), so the whole card
is still clickable, while:

- the checkbox and the footer buttons carry `relative z-10` and stay above
  the stretched hit area and independently clickable;
- the card no longer wraps any interactive control inside another
  interactive element;
- keyboard users get a normal button tab stop instead of a faux-button card.

## Files changed

| File | Change |
| --- | --- |
| `frontend/src/features/customers/components/CustomerCards.tsx` | Spend value uses `text-success-content`; card container no longer `role="button"`; name is a stretched `<button>`; checkbox/footer raised above the stretched hit area. |
| `frontend/src/features/customers/__tests__/CustomerCards.a11y.test.tsx` | New regression test (axe + DOM + interaction + token contract). |

No i18n changes were needed (the button keeps the previous composed
accessible name: `name — phone`).

## Tests

From `frontend/`:

```
npx vitest run src/features/customers/__tests__/CustomerCards.a11y.test.tsx
```

Result: **1 file passed, 5 tests passed**:

1. no axe violations on the cards (with `nested-interactive`,
   `button-name`, `aria-allowed-attr` explicitly enabled);
2. no interactive element is nested inside another interactive element
   (and no `[role="button"]` container exists);
3. the primary card action opens the customer record;
4. the archive action deletes without opening details;
5. the spend figure carries `text-success-content` and not `text-success`
   (axe cannot measure contrast under jsdom, so this is guarded as a token
   contract).

Plus the existing customer test:

```
npx vitest run src/test/mergeCustomersDialog.test.tsx src/features/customers/__tests__/CustomerCards.a11y.test.tsx
```

Result: **2 files passed, 6 tests passed.**

```
npx tsc --noEmit
```

Result: **exit 0** (no type errors).

Playwright and dev servers were intentionally not run (final axe
verification is done by the orchestrator).

## Rollback

Revert the two files:

- `CustomerCards.tsx`: restore the card container `role="button"` /
  `tabIndex` / `aria-label` / `onClick` / `onKeyDown`, the plain `<h3>` name,
  and `text-success` on the spend value.
- Delete `frontend/src/features/customers/__tests__/CustomerCards.a11y.test.tsx`.

No data, API, or behavior changes beyond the interaction surface described
above.
