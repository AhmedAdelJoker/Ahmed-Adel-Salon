import type { Dispatch, SetStateAction } from "react";
import { Archive, CalendarDays, ChevronLeft, ChevronRight, Eye, EyeOff, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { CashboxJournal } from "@/features/cashbox/components/CashboxJournal";
import { FullWidthFilterBar } from "@/features/cashbox/components/FullWidthFilterBar";
import { MonthRail, MonthRailEmpty } from "@/features/cashbox/components/MonthRail";
import { VaultScopeSwitcher } from "@/features/cashbox/components/VaultScopeSwitcher";
import { LedgerLoading, TransactionError } from "@/features/cashbox/components/JournalStates";
import { TYPE_LABEL_KEYS, formatMonthLabel } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashDirectionTab } from "@/features/cashbox/hooks/useCashbox";
import type { CashboxMonthSummary, Transaction } from "@/types/cashbox";

/**
 * The Ledger tab: the month rail (current/archive scope), the filter bar, the
 * full transaction journal and its pagination. Presentational - every value,
 * setter and callback is passed in by the page, which owns the data hooks, the
 * unified month state, the rail memos and the view/void dialog state. The
 * rail's derived month list and the scope handlers stay in the page because
 * they are shared with the URL sync and the monthly report.
 */
export function CashboxLedgerTab({
  ledgerMonth,
  ledgerScope,
  ledgerMonthKey,
  initialMonth,
  archiveYears,
  visibleArchiveYear,
  visibleLedgerMonths,
  hasEmptyMonths,
  showEmptyMonths,
  setShowEmptyMonths,
  selectLedgerMonth,
  selectLedgerScope,
  selectArchiveYear,
  jumpToCurrentMonth,
  currentYear,
  firstDataDate,
  monthsError,
  onRetryMonths,
  searchTerm,
  setSearchTerm,
  direction,
  setDirection,
  paymentMethod,
  setPaymentMethod,
  typeFilter,
  setTypeFilter,
  totalCount,
  hasActiveFilters,
  clearFilters,
  transactions,
  transactionsError,
  transactionsLoading,
  refresh,
  onView,
  onPrint,
  onVoid,
  canViewSettlement,
  onPrintSelected,
  currentPage,
  setCurrentPage,
  totalPages,
  isRtl,
}: {
  ledgerMonth: { year: number; month: number };
  ledgerScope: "current" | "archive";
  ledgerMonthKey: string;
  initialMonth: { year: number; month: number };
  archiveYears: number[];
  visibleArchiveYear: number;
  visibleLedgerMonths: CashboxMonthSummary[];
  hasEmptyMonths: boolean;
  showEmptyMonths: boolean;
  setShowEmptyMonths: Dispatch<SetStateAction<boolean>>;
  selectLedgerMonth: (year: number, month: number) => void;
  selectLedgerScope: (scope: "current" | "archive") => void;
  selectArchiveYear: (year: number) => void;
  jumpToCurrentMonth: () => void;
  currentYear: number;
  firstDataDate: string | null;
  monthsError: string | null;
  onRetryMonths: () => void;
  searchTerm: string;
  setSearchTerm: (value: string) => void;
  direction: CashDirectionTab;
  setDirection: (value: CashDirectionTab) => void;
  paymentMethod: string;
  setPaymentMethod: (value: string) => void;
  typeFilter: string;
  setTypeFilter: (value: string) => void;
  totalCount: number;
  hasActiveFilters: boolean;
  clearFilters: () => void;
  transactions: Transaction[];
  transactionsError: string | null;
  transactionsLoading: boolean;
  refresh: () => Promise<void>;
  onView: (row: Transaction) => void;
  onPrint: (id: number) => void;
  onVoid: (row: Transaction) => void;
  canViewSettlement: boolean;
  onPrintSelected: (ids: number[]) => void;
  currentPage: number;
  setCurrentPage: Dispatch<SetStateAction<number>>;
  totalPages: number;
  isRtl: boolean;
}) {
  const { t, i18n } = useTranslation("owner");
  return (
    <section aria-label={t("cashbox.ledgerTitle")} className="space-y-3">
      <div className="min-w-0">
        <h2 className="text-lg font-black text-content">{t("cashbox.ledgerTitle")}</h2>
        <p className="mt-0.5 text-xs font-bold text-content-secondary">{t("cashbox.ledgerSubtitle")}</p>
      </div>

      <section aria-label={t("cashbox.ledgerMonthTitle")} className="rounded-2xl border border-line bg-raised p-3 shadow-soft sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-black text-content">{t("cashbox.ledgerMonthTitle")}</h3>
            <p className="mt-1 text-[11px] font-bold leading-relaxed text-content-secondary">
              {ledgerScope === "current" ? t("cashbox.ledgerCurrentYearHint", { year: currentYear }) : t("cashbox.ledgerArchiveHint")}
            </p>
          </div>
          <span className="rounded-lg bg-accent-subtle px-3 py-1.5 text-[11px] font-black text-content-accent">
            {formatMonthLabel(ledgerMonth.year, ledgerMonth.month, i18n.language)}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <VaultScopeSwitcher
            scope={ledgerScope}
            onScopeChange={selectLedgerScope}
            currentYear={currentYear}
            archiveYears={archiveYears}
            archiveYear={visibleArchiveYear}
            onArchiveYearChange={selectArchiveYear}
            labels={{
              group: t("cashbox.ledgerScopeLabel"),
              currentYear: t("cashbox.ledgerCurrentYear", { year: currentYear }),
              archive: t("cashbox.ledgerArchive"),
              archiveYear: t("cashbox.ledgerArchiveYear"),
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={jumpToCurrentMonth}
              className="h-10 gap-1.5 rounded-xl px-3 text-xs font-bold text-content-accent"
            >
              <CalendarDays size={13} aria-hidden /> {t("cashbox.ledgerCurrentMonth")}
            </Button>
            {hasEmptyMonths ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={!showEmptyMonths}
                onClick={() => setShowEmptyMonths((value) => !value)}
                className="h-10 gap-1.5 rounded-xl px-3 text-xs font-bold text-content-secondary"
              >
                {showEmptyMonths ? <EyeOff size={13} aria-hidden /> : <Eye size={13} aria-hidden />}
                {showEmptyMonths ? t("cashbox.ledgerEmptyMonthsHide") : t("cashbox.ledgerEmptyMonthsShow")}
              </Button>
            ) : null}
          </div>
        </div>

        {firstDataDate ? (
          <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-content-tertiary">
            <Archive size={12} aria-hidden /> {t("cashbox.ledgerArchiveSince", { date: firstDataDate })}
          </p>
        ) : null}

        <div className="mt-3">
          {monthsError ? (
            <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-line bg-warning-bg px-3 py-2 text-[11px] font-bold text-warning-content">
              <span className="min-w-0">{monthsError}</span>
              <Button type="button" variant="outline" size="sm" onClick={onRetryMonths} className="h-8 gap-1.5 rounded-lg">
                <RefreshCw size={12} aria-hidden /> {t("cashbox.retry")}
              </Button>
            </div>
          ) : null}
          {visibleLedgerMonths.length > 0 ? (
            <MonthRail
              months={visibleLedgerMonths}
              selectedKey={ledgerMonthKey}
              onSelect={selectLedgerMonth}
              language={i18n.language}
              approvedLabel={t("cashbox.ledgerApprovedMonth")}
              emptyLabel={t("cashbox.monthlyEmpty")}
              movementsLabel={(count) => t("cashbox.monthlyMovements", { count })}
              groupLabel={t("cashbox.ledgerMonthTitle")}
              currentMonth={initialMonth}
              currentLabel={t("cashbox.ledgerCurrentMonthMark")}
            />
          ) : (
            <MonthRailEmpty label={t("cashbox.ledgerNoMonths")} />
          )}
        </div>
      </section>

      <FullWidthFilterBar
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        direction={direction}
        setDirection={setDirection}
        paymentMethod={paymentMethod}
        setPaymentMethod={setPaymentMethod}
        typeFilter={typeFilter}
        setTypeFilter={setTypeFilter}
        totalCount={totalCount}
        hasActiveFilters={hasActiveFilters}
        onClear={clearFilters}
        TYPE_LABEL_KEYS={TYPE_LABEL_KEYS}
      />

      {transactionsError ? (
        <TransactionError message={transactionsError} onRetry={() => void refresh()} />
      ) : transactionsLoading && transactions.length === 0 ? (
        <LedgerLoading label={t("inventory.loading")} />
      ) : (
        <div id="cashbox-ledger" className="min-w-0 space-y-3 scroll-mt-6" aria-busy={transactionsLoading || undefined}>
          <CashboxJournal rows={transactions} onView={onView} onPrint={onPrint} onVoid={onVoid} showSettlementLink={canViewSettlement} onPrintSelected={onPrintSelected} />

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-raised px-4 py-3 shadow-soft">
            <span className="font-mono text-sm font-bold tabular-nums text-content-secondary">
              {t("cashbox.pageOf", { page: currentPage, total: totalPages, movements: totalCount })}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="icon"
                className="h-10 w-10 rounded-xl"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                aria-label={t("cashbox.prevPage")}
              >
                {isRtl ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="h-10 w-10 rounded-xl"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                aria-label={t("cashbox.nextPage")}
              >
                {isRtl ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default CashboxLedgerTab;