# POS — design & architecture

The till is the reference ERP surface of **Royal OS** (see root `DESIGN.md`
and `PRODUCTION_DESIGN_SYSTEM.md`). It does not get its own visual identity;
it demonstrates the system at cashier density. Global POS patterns
(search-first catalogue, persistent cart rail, one dominant checkout action)
are expressed strictly through the project's semantic tokens.

## Design rules (enforced in this feature)

- **Tokens only.** Surfaces resolve through `canvas` / `sunken` / `raised`,
  text through `content` / `content-secondary`, structure through `line`.
  No raw palette utilities (`slate-900`, `indigo-600`, `red-600`…) and no hex
  outside print documents. Accent means *the* primary action/selection;
  status tokens (`success`, `warning`, `danger`, `info`) mean state only.
- **Money is typography.** Amounts use `tabular-nums` (mono on the success
  dialog), the final total is the largest type on the cart rail, and there
  is exactly one accent-filled action per screen: checkout.
- **RTL-native.** Logical properties everywhere (`ms/me/ps/pe/start/end`);
  the only physical centering left is the bottom-nav indicator.
- **Type scale.** Arbitrary `text-[9px]/[10px]` sizes were replaced with the
  scale tokens (`text-label-sm`, `text-body-xs`); 9px is below the readable
  floor for an 8-hour shift screen.
- **Touch & keyboard.** Catalogue tiles are single real buttons (whole tile
  activates), targets are ≥44px (`touch-target`), session cards are real
  `role="button"` rows, dialogs are Radix (focus trap, Escape, focus
  return). Feedback is a short sound + toast; confetti was removed as
  off-system for an ERP surface.
- **Layout.** xl: sessions | catalogue | cart. lg: catalogue | cart with
  sessions in a drawer. Mobile: one panel at a time behind the POS bottom
  nav, following the sale mode. Surfaces are flat (`bg-raised`, hairline
  borders, soft shadow) — no glass, gradients or decorative blur on
  persistent surfaces (compositor cost on weak iGPUs all day).

## Architecture

```
features/pos/
  api/posQueryKeys.ts        React Query keys ([pos] prefix = socket invalidation)
  hooks/
    usePOSCatalogQuery.ts    phase-1 catalogue (blocking) + phase-2 products/offers
    usePOSQueueQuery.ts      ready-for-payment sessions, error ≠ empty queue
    usePOSShiftQuery.ts      open shift; setCurrentShift writes through the cache
    useShiftStats.ts         live shift figures + auto-close/warning toasts
    useBarcodeScanner.ts     fast-burst Enter detection (hardware scanners)
    usePOSCustomerLookup.ts  phone lookup + session-customer hydration
    usePOSCatalogSearch.ts   server-side search (≥2 chars, debounced) over the loaded window
    usePOSLogic.ts           till state machine (cart/customer/payment/discount/held)
  domain/
    pricing.ts               pure preview pricing (loyalty, points, VAT, service charge)
    cart.ts                  pure cart mutations (dedup, shelf caps, expert assignment)
    barcode.ts               SKU/barcode lookup + scan-burst detection
    workingHours.ts          pure openNow check (overnight windows included)
  shiftReport.ts             thermal/browser shift-close report printing
  POSContext.tsx             3 memoized partitions: catalog / queue / sale
pages/cashier/POS/
  index.tsx                  layout + handoffs + offline banner
  components/                Header, ItemSelection, CheckoutBar, SessionsQueue,
                             ShiftSidebar (open/close/history), SuccessOverlay (Dialog),
                             HeldSalesDialog, RecentInvoicesDialog (reprint + void request),
                             OfflineQueueDialog (queued-sale review/discard)
lib/offline/invoiceQueue.ts  user-scoped offline invoice queue (idempotency-safe)
```

Money rules mirror the server (which is the source of truth): the preview
in `domain/pricing.ts` exists only so the cashier sees the charged amount;
manager approval is a short-lived purpose-bound token from
`POST /auth/manager-approval`, never a password in a payload.

Keyboard-first operation (also documented in the `?` shortcuts help):
Ctrl+Enter/F8 checkout, F2 catalogue search, F3 customer name, F4 phone,
F9 hold sale, F10 held sales. Barcode scanners (fast burst + Enter)
resolve SKU/barcode straight into the cart. Held sales persist per
signed-in user in `localStorage`; resuming while a sale is in progress
auto-holds the current one. Void requests from Today's invoices go
through the adjustment workflow, whose approval reverses cash, stock
and loyalty server-side in one transaction. Partial returns use the
same workflow (`partial_return`): returned quantities are validated
against what is left on each line, and approval restocks proportionally,
refunds proportionally (split-aware), scales the invoice money fields
proportionally, and reverses the matching loyalty slice. Checkout first calls
`POST /invoices/quote` (server-priced, side-effect free) and stops if
the total moved since the screen loaded.

## Gates

- `test/posPricing.test.ts`, `test/posCart.test.ts` — pure domain rules.
- `test/offlineInvoiceQueue.test.ts` — user scoping + storage failure.
- `test/a11y/pos.test.tsx` — axe over the rendered till.
- `npm run typecheck`, ESLint on touched files, `rtl-logical-spacing` and
  `i18n` parity suites.
