import { lazy } from "react";

/**
 * Lazy tab-panel boundaries (CBX-007).
 *
 * The page's data hooks stay eager at page level (the ledger rail reads the
 * months list on every tab), but each tab panel's code loads on first
 * activation instead of shipping in the initial cashbox chunk. Kept inside
 * the feature so the dynamic imports stay feature-internal; the page imports
 * only these wrappers through the barrel.
 */
export const LazyCashboxOverviewTab = lazy(() =>
  import("@/features/cashbox/components/CashboxOverviewTab").then((m) => ({ default: m.CashboxOverviewTab })),
);

export const LazyCashboxLedgerTab = lazy(() =>
  import("@/features/cashbox/components/CashboxLedgerTab").then((m) => ({ default: m.CashboxLedgerTab })),
);

export const LazyCashboxMonthlyReport = lazy(() =>
  import("@/features/cashbox/components/CashboxMonthlyReport").then((m) => ({ default: m.CashboxMonthlyReport })),
);