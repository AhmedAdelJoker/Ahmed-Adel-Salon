# Invoices Page — Accessibility Fixes (axe button-name / nested-interactive)

## Problem

A live axe run against `http://localhost:5173/invoices` reported:

```
/invoices: 2 violations
  - [critical] button-name x2: button[aria-controls="radix-:r2f:"] | button[aria-controls="radix-:r2h:"]
  - [serious] nested-interactive x3: rows .group/row[role="button"] contain interactive elements
```

1. **button-name** — the two Radix `SelectTrigger`s in the invoices toolbar
   (payment-method filter and status filter) rendered as `<button>`s with no
   accessible name. The same pattern existed on the two mobile filter
   triggers and on the payment-method `Select` inside the adjustment-request
   dialog.
2. **nested-interactive** — every ledger row was a
   `<tr role="button" tabIndex={0}>` with its own click/keydown handlers, while
   containing a `Checkbox` (a real `<button role="checkbox">`) and the
   row-actions dropdown trigger. A button role wrapping other buttons is
   exactly what axe flags.

## Evidence

- axe output above.
- `frontend/src/features/invoices/components/InvoicesToolbar.tsx` — four
  `SelectTrigger`s (desktop payment/status, mobile payment/status) with no
  `aria-label` / associated label.
- `frontend/src/features/invoices/components/InvoicesDialogs.tsx` — the
  adjustment payment-method `SelectTrigger` had only a visual placeholder.
- `frontend/src/features/invoices/components/InvoicesTable.tsx` (desktop
  ledger) — `TableRow` had `role="button"`, `tabIndex={0}`, `aria-label` and
  wrapped the checkbox cell and the actions menu.

## Fixes

### 1. Select triggers get a translated accessible name

- Toolbar (all four triggers): `aria-label={t("toolbar.paymentFilter")}` /
  `aria-label={t("toolbar.statusFilter")}`.
- Adjustment dialog: `aria-label={t("adjustment.paymentMethod")}` (reuses the
  existing key).
- New i18n keys (invoices namespace, `toolbar`):
  - `ar`: `paymentFilter` = "فلتر طريقة الدفع", `statusFilter` = "فلتر الحالة"
  - `en`: `paymentFilter` = "Filter by payment method", `statusFilter` = "Filter by status"

### 2. Ledger row is no longer a button

`InvoicesTable.tsx`:

- Removed `role="button"`, `tabIndex={0}` and the row `aria-label` from the
  desktop `TableRow`.
- The invoice number is now an explicit real `<button>` with
  `aria-label={t("actions.viewInvoiceDetails", { no })}` (e.g.
  "عرض تفاصيل INV-1"), so Enter/Space open the details natively.
- The row keeps its pointer click as a convenience, and `F2` while focus is
  inside the row opens the details (the row's key handler only reacts to
  `F2`; inner controls keep their own Enter/Space behaviour).
- The mobile list already used a real button for the summary block, with the
  action buttons outside it; unchanged.

## Files changed

| File | Change |
| --- | --- |
| `frontend/src/features/invoices/components/InvoicesToolbar.tsx` | `aria-label` on all four payment/status `SelectTrigger`s. |
| `frontend/src/features/invoices/components/InvoicesDialogs.tsx` | `aria-label` on the adjustment payment-method `SelectTrigger`. |
| `frontend/src/features/invoices/components/InvoicesTable.tsx` | Row lost `role="button"`/`tabIndex`/`aria-label`; invoice number is an explicit details button; `F2` shortcut kept; key handler narrowed to `F2`. |
| `frontend/src/i18n/locales/ar/invoices.json` | `toolbar.paymentFilter`, `toolbar.statusFilter`. |
| `frontend/src/i18n/locales/en/invoices.json` | `toolbar.paymentFilter`, `toolbar.statusFilter`. |
| `frontend/src/test/invoicesFeature.test.tsx` | Replaced the row Enter/Space test with row-semantics tests (no role/tabindex, details button, `F2`, actions trigger does not open details). |
| `frontend/src/test/invoicesA11y.test.tsx` | New axe regression tests for the toolbar selects, the ledger row and the adjustment-dialog select. |

## Tests

From `frontend/`:

```
npx vitest run src/test/invoicesFeature.test.tsx src/test/invoicesA11y.test.tsx src/test/invoiceArchiveMonthRow.test.tsx
```

Result: **3 files passed, 23 tests passed.**

The new `invoicesA11y.test.tsx` asserts, with axe-core:

1. toolbar: both visible `combobox`es resolve by name ("فلتر طريقة الدفع" /
   "فلتر الحالة") and the `button-name` rule reports no violations;
2. ledger: `tbody tr` has no `role="button"`, and the `button-name` and
   `nested-interactive` rules report no violations;
3. adjustment dialog: the payment-method `combobox` resolves by the name
   "طريقة الدفع".

Also verified:

```
npx tsc --noEmit        # exit 0
npx eslint <changed tsx files> --rule "jsx-a11y/click-events-have-key-events:error" ...  # exit 0
```

No Playwright run and no dev-server interaction were performed (final live
axe verification is left to the orchestrator).

## Rollback

Revert the seven files above:

- remove the `aria-label`s and the two new i18n keys;
- restore `role="button"`, `tabIndex={0}` and the row `aria-label` on
  `TableRow` and turn the invoice-number button back into a `<span>`;
- delete `frontend/src/test/invoicesA11y.test.tsx` and restore the original
  keyboard tests in `invoicesFeature.test.tsx`.

No API, data or business-logic changes.
