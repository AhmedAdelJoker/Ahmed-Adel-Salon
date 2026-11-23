import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getPaymentLabel } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashDirectionTab } from "@/features/cashbox/hooks/useCashbox";
import type { VaultPeriod } from "@/features/cashbox/utils/cashboxHelpers";

interface FullWidthFilterBarProps {
  searchTerm: string;
  setSearchTerm: (value: string) => void;
  debouncedSearch?: string;
  direction: CashDirectionTab;
  setDirection: (value: CashDirectionTab) => void;
  period: VaultPeriod;
  setPeriod: (value: VaultPeriod) => void;
  startDate: string;
  endDate: string;
  setStartDate: (value: string) => void;
  setEndDate: (value: string) => void;
  paymentMethod: string;
  setPaymentMethod: (value: string) => void;
  typeFilter: string;
  setTypeFilter: (value: string) => void;
  totalCount: number;
  transactionsCount: number;
  hasActiveFilters: boolean;
  onClear: () => void;
  TYPE_LABEL_KEYS: Record<string, string>;
}

/**
 * Ledger search bar — mockup version.
 *
 * Search, type and payment method on one baseline, with the matching count at
 * the far end. The period / direction pills live in the page-level filter bar
 * above, so they are intentionally not repeated here.
 */
export function FullWidthFilterBar({
  searchTerm,
  setSearchTerm,
  startDate,
  endDate,
  setStartDate,
  setEndDate,
  paymentMethod,
  setPaymentMethod,
  typeFilter,
  setTypeFilter,
  totalCount,
  hasActiveFilters,
  onClear,
  TYPE_LABEL_KEYS,
}: FullWidthFilterBarProps) {
  const { t } = useTranslation("owner");

  return (
    <div className="cb-anim cb-delay-5 cb-glass flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--line-subtle)] p-3">
      <div className="relative min-w-[200px] flex-1">
        <Search size={15} aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--content-tertiary)]" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder={t("cashbox.mockLedgerSearch")}
          aria-label={t("cashbox.mockLedgerSearch")}
          className="cb-input h-10 w-full rounded-xl pr-10 pl-4 text-sm"
        />
      </div>

      <select
        value={typeFilter}
        onChange={(e) => setTypeFilter(e.target.value)}
        aria-label={t("cashbox.typeAll")}
        className="cb-select h-10 rounded-xl px-3 text-sm font-semibold outline-none"
      >
        <option value="all">{t("cashbox.typeAll")}</option>
        {Object.entries(TYPE_LABEL_KEYS).map(([value, labelKey]) => (
          <option key={value} value={value}>{t(`cashbox.${labelKey}`)}</option>
        ))}
      </select>

      <select
        value={paymentMethod}
        onChange={(e) => setPaymentMethod(e.target.value)}
        aria-label={t("cashbox.methodAll")}
        className="cb-select h-10 rounded-xl px-3 text-sm font-semibold outline-none"
      >
        <option value="all">{t("cashbox.methodAll")}</option>
        <option value="cash">{getPaymentLabel("cash", t)}</option>
        <option value="non_cash">{getPaymentLabel("non_cash", t)}</option>
        <option value="card">{getPaymentLabel("card", t)}</option>
        <option value="bank_transfer">{getPaymentLabel("bank_transfer", t)}</option>
        <option value="wallet">{getPaymentLabel("wallet", t)}</option>
      </select>

      {startDate || endDate ? (
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label={t("inventoryArchive.fromDate")}
            className="cb-input h-10 rounded-xl px-2 text-xs"
          />
          <span aria-hidden className="text-xs text-[var(--content-tertiary)]">—</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label={t("inventoryArchive.toDate")}
            className="cb-input h-10 rounded-xl px-2 text-xs"
          />
        </div>
      ) : null}

      <span className="rounded-full border border-[var(--line-subtle)] bg-[var(--surface-inset)] px-2.5 py-1 text-[12px] font-bold text-[var(--content-tertiary)]">
        {t("cashbox.mockMovements", { total: totalCount })}
      </span>

      {hasActiveFilters ? (
        <button
          type="button"
          onClick={onClear}
          aria-label={t("cashbox.clearFilters")}
          className="rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-raised)] px-2.5 py-1 text-[12px] font-bold text-[var(--rose-400)] transition-colors hover:bg-[var(--surface-hover)]"
        >
          {t("cashbox.clearFilters")}
        </button>
      ) : null}
    </div>
  );
}

export default FullWidthFilterBar;
