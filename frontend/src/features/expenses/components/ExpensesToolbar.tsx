import { useState } from "react";
import {
  ArrowDownWideNarrow,
  CalendarRange,
  ChevronDown,
  CreditCard,
  ScrollText,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Tags,
  User,
  Wallet,
  X,
} from "lucide-react";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "react-i18next";
import { formatCurrency, cn } from "@/lib/core/utils";
import type { ExpenseCreatorOption, ExpenseSavedViewPayload } from "@/types/expenses";
import { ExpenseSavedViewsMenu } from "./ExpenseSavedViewsMenu";
import {
  CATEGORIES,
  PAYMENT_METHODS,
  categoryLabel,
  expenseStatusLabel,
  paymentMethodLabel,
  type ExpenseQuickRange,
  type ExpenseSort,
} from "@/features/expenses";

interface ExpensesToolbarProps {
  searchTerm: string;
  setSearchTerm: (v: string) => void;
  categoryFilter: string;
  setCategoryFilter: (v: string) => void;
  paymentFilter: string;
  setPaymentFilter: (v: string) => void;
  statusFilter: string;
  setStatusFilter: (v: string) => void;
  createdByFilter: string;
  setCreatedByFilter: (v: string) => void;
  creators: ExpenseCreatorOption[];
  clearAllFilters: () => void;
  dateRangeInvalid: boolean;
  dateFrom: string;
  setDateFrom: (v: string) => void;
  dateTo: string;
  setDateTo: (v: string) => void;
  sort: ExpenseSort;
  setSort: (v: ExpenseSort) => void;
  setCurrentPage: React.Dispatch<React.SetStateAction<number>>;
  hasActiveFilters: boolean;
  quickRange: ExpenseQuickRange;
  onQuickRange: (range: ExpenseQuickRange) => void;
  totalCount: number;
  /** Total of the whole filtered set (from /expenses/summary). */
  filteredTotal: number;
  /** Sum of the rows on the current page only. */
  pageTotal: number;
  expenseRowsCount: number;
  dataAvailable: boolean;
  /** The categories the database holds (raw value + canonical label). */
  categoryOptions: Array<{ value: string; labelAr?: string }>;
  savedViewPayload: ExpenseSavedViewPayload;
  onApplySavedView: (payload: ExpenseSavedViewPayload) => void;
}

/**
 * Ledger filter surface, two layers deep.
 *
 * The top row is what people touch every time: search, sort, and the range
 * chips. Everything that narrows the ledger lives behind one "filters"
 * button that carries a live count, so the default screen stays quiet while
 * the full set is one tap away. Active filters remain visible as removable
 * chips even when the panel is closed.
 */
export function ExpensesToolbar({
  searchTerm,
  setSearchTerm,
  categoryFilter,
  setCategoryFilter,
  paymentFilter,
  setPaymentFilter,
  statusFilter,
  setStatusFilter,
  createdByFilter,
  setCreatedByFilter,
  creators,
  clearAllFilters,
  dateRangeInvalid,
  dateFrom,
  setDateFrom,
  dateTo,
  setDateTo,
  sort,
  setSort,
  setCurrentPage,
  hasActiveFilters,
  quickRange,
  onQuickRange,
  totalCount,
  filteredTotal,
  pageTotal,
  expenseRowsCount,
  dataAvailable,
  categoryOptions,
  savedViewPayload,
  onApplySavedView,
}: ExpensesToolbarProps) {
  const { t } = useTranslation("owner");
  const [filtersOpen, setFiltersOpen] = useState(false);

  // The filter offers what the database actually holds; the built-in list is
  // only the fallback for a salon that has not recorded an expense yet.
  const categoryChoices = categoryOptions.length
    ? categoryOptions.map((c) => ({ value: c.value, label: categoryLabel(t, c.value, c.labelAr) }))
    : CATEGORIES.map((c) => ({ value: c, label: categoryLabel(t, c) }));

  const quickRanges: Array<{ id: ExpenseQuickRange; label: string }> = [
    { id: "all", label: t("expenses.chipAllTime") },
    { id: "thisMonth", label: t("expenses.chipThisMonth") },
    { id: "lastMonth", label: t("expenses.chipLastMonth") },
    { id: "thisYear", label: t("expenses.chipThisYear") },
  ];
  const selectedCreator = creators.find((creator) => String(creator.id) === createdByFilter);
  const activeFilters = [
    searchTerm ? { id: "search", label: searchTerm, clear: () => { setSearchTerm(""); setCurrentPage(1); } } : null,
    categoryFilter !== "all" ? { id: "category", label: categoryChoices.find((choice) => choice.value === categoryFilter)?.label || categoryFilter, clear: () => { setCategoryFilter("all"); setCurrentPage(1); } } : null,
    paymentFilter !== "all" ? { id: "payment", label: paymentMethodLabel(t, paymentFilter), clear: () => { setPaymentFilter("all"); setCurrentPage(1); } } : null,
    statusFilter !== "all" ? { id: "status", label: expenseStatusLabel(t, statusFilter), clear: () => { setStatusFilter("all"); setCurrentPage(1); } } : null,
    selectedCreator ? { id: "creator", label: selectedCreator.name, clear: () => { setCreatedByFilter("all"); setCurrentPage(1); } } : null,
    quickRange === "custom" && (dateFrom || dateTo) ? { id: "dates", label: `${dateFrom || t("expenses.from")} — ${dateTo || t("expenses.to")}`, clear: () => { setDateFrom(""); setDateTo(""); onQuickRange("all"); } } : null,
  ].filter((filter): filter is NonNullable<typeof filter> => filter !== null);

  const reset = (setter: (value: string) => void, value = "all") => {
    setter(value);
    setCurrentPage(1);
  };

  return (
    <PremiumCard noPadding className="overflow-hidden rounded-2xl border-line">
      {/* Header band — identity, live counters and the range chips */}
      <div className="flex flex-col gap-4 border-b border-line bg-sunken/50 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-content-accent">
            <ScrollText size={17} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[13px] font-black tracking-tight text-content">{t("expenses.ledgerTitle")}</h2>
            <p className="mt-0.5 text-[11px] font-bold text-content-secondary">
              <span className="font-black tabular-nums text-content">{dataAvailable ? t("expenses.showingOf", { count: expenseRowsCount, total: totalCount }) : "…"}</span>
              <span aria-hidden="true"> · </span>
              {t("expenses.filteredTotalLabel")}{" "}
              <span dir={dataAvailable ? "ltr" : undefined} className="font-black tabular-nums text-danger">{dataAvailable ? formatCurrency(filteredTotal) : "—"}</span>
              <span aria-hidden="true"> · </span>
              {t("expenses.thisPageLabel")}{" "}
              <span dir={dataAvailable ? "ltr" : undefined} className="tabular-nums text-content">{dataAvailable ? formatCurrency(pageTotal) : "—"}</span>
            </p>
          </div>
        </div>
        <div
          className="grid w-full grid-cols-4 gap-1 rounded-xl border border-line bg-raised p-1 sm:w-fit sm:flex"
          role="group"
          aria-label={t("expenses.quickRangeLabel")}
        >
          {quickRanges.map((range) => {
            const active = quickRange === range.id;
            return (
              <button
                key={range.id}
                type="button"
                onClick={() => onQuickRange(range.id)}
                aria-pressed={active}
                className={cn(
                  "min-h-11 rounded-lg px-2 text-[10.5px] font-black transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 sm:px-3",
                  active
                    ? "bg-primary text-primary-foreground shadow-soft"
                    : "text-content-secondary hover:bg-sunken hover:text-content",
                )}
              >
                {range.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Search row */}
      <div className="space-y-3 px-4 pt-4 sm:px-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-content-tertiary" />
            <Input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t("expenses.searchPlaceholder")}
              aria-label={t("expenses.searchPlaceholder")}
              className="h-11 w-full rounded-xl border-line bg-sunken ps-10 pe-10 text-sm font-bold text-content placeholder:text-content-tertiary focus-visible:border-accent/40 focus-visible:ring-2 focus-visible:ring-accent/15"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => { setSearchTerm(""); setCurrentPage(1); }}
                aria-label={t("expenses.clearSearch")}
                title={t("expenses.clearSearch")}
                className="absolute end-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-content-secondary transition-colors hover:bg-sunken hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <X size={12} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select value={sort} onValueChange={(v) => { setSort(v as ExpenseSort); setCurrentPage(1); }}>
              <SelectTrigger className="h-11 min-w-0 flex-1 rounded-xl border-line bg-sunken font-bold text-content sm:w-[170px] sm:flex-none" aria-label={t("expenses.sortLabel")}>
                <ArrowDownWideNarrow size={13} className="me-1 shrink-0 text-content-tertiary" aria-hidden="true" />
                <SelectValue placeholder={t("expenses.sortLabel")} />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="-expense_date">{t("expenses.sortDateNewest")}</SelectItem>
                <SelectItem value="-amount">{t("expenses.sortAmountDesc")}</SelectItem>
                <SelectItem value="title">{t("expenses.sortTitleAz")}</SelectItem>
              </SelectContent>
            </Select>

            <ExpenseSavedViewsMenu current={savedViewPayload} onApply={onApplySavedView} />

            <Button
              type="button"
              variant="outline"
              onClick={() => setFiltersOpen((open) => !open)}
              aria-expanded={filtersOpen}
              aria-controls="expense-filter-panel"
              className={cn(
                "h-11 shrink-0 rounded-xl px-3 text-[11px] font-black",
                activeFilters.length > 0
                  ? "border-accent/40 bg-accent-soft text-content-accent hover:bg-accent/15"
                  : "border-line bg-sunken text-content-secondary hover:bg-raised hover:text-content",
              )}
            >
              <SlidersHorizontal size={14} className="me-1.5" aria-hidden="true" />
              {t("expenses.moreFilters")}
              {activeFilters.length > 0 && (
                <span className="ms-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-black text-white tabular-nums">
                  {activeFilters.length}
                </span>
              )}
              <ChevronDown size={13} aria-hidden="true" className={cn("ms-1 transition-transform duration-200", filtersOpen && "rotate-180")} />
            </Button>

            {hasActiveFilters && (
              <Button
                variant="outline"
                onClick={clearAllFilters}
                className="h-11 shrink-0 rounded-xl border-warning-line bg-warning-soft px-3 text-[11px] font-black text-warning-content transition-colors hover:bg-warning-soft/80"
              >
                <X size={13} className="me-1" aria-hidden="true" /> {t("expenses.clearFilters")}
              </Button>
            )}
          </div>
        </div>

        {/* Collapsible filter panel */}
        {filtersOpen && (
          <div
            id="expense-filter-panel"
            className="grid grid-cols-1 gap-3 rounded-2xl border border-line bg-sunken/40 p-3 sm:grid-cols-2 xl:grid-cols-3"
          >
            <label className="space-y-1.5">
              <span className="flex items-center gap-1.5 text-[12px] font-black text-content-tertiary">
                <Tags size={11} aria-hidden="true" /> {t("expenses.fieldCategory")}
              </span>
              <Select value={categoryFilter} onValueChange={(v) => reset(setCategoryFilter, v)}>
                <SelectTrigger className="h-11 w-full rounded-xl border-line bg-raised font-bold text-content"><SelectValue placeholder={t("expenses.categoryShort")} /></SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all">{t("expenses.allCategories")}</SelectItem>
                  {categoryChoices.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>

            <label className="space-y-1.5">
              <span className="flex items-center gap-1.5 text-[12px] font-black text-content-tertiary">
                <CreditCard size={11} aria-hidden="true" /> {t("expenses.fieldPaymentMethod")}
              </span>
              <Select value={paymentFilter} onValueChange={(v) => reset(setPaymentFilter, v)}>
                <SelectTrigger className="h-11 w-full rounded-xl border-line bg-raised font-bold text-content"><SelectValue placeholder={t("expenses.paymentShort")} /></SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all">{t("expenses.allMethods")}</SelectItem>
                  {PAYMENT_METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{paymentMethodLabel(t, m.value)}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>

            <label className="space-y-1.5">
              <span className="flex items-center gap-1.5 text-[12px] font-black text-content-tertiary">
                <Wallet size={11} aria-hidden="true" /> {t("expenses.statusLabel")}
              </span>
              <Select value={statusFilter} onValueChange={(v) => reset(setStatusFilter, v)}>
                <SelectTrigger className="h-11 w-full rounded-xl border-line bg-raised font-bold text-content"><SelectValue placeholder={t("expenses.statusShort")} /></SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all">{t("expenses.allStatuses")}</SelectItem>
                  <SelectItem value="approved">{t("expenses.statusApproved")}</SelectItem>
                  <SelectItem value="pending_audit">{t("expenses.statusPending")}</SelectItem>
                  <SelectItem value="rejected">{t("expenses.statusRejected")}</SelectItem>
                </SelectContent>
              </Select>
            </label>

            <label className="space-y-1.5">
              <span className="flex items-center gap-1.5 text-[12px] font-black text-content-tertiary">
                <User size={11} aria-hidden="true" /> {t("expenses.creatorFilterLabel")}
              </span>
              <Select value={createdByFilter} onValueChange={(v) => reset(setCreatedByFilter, v)}>
                <SelectTrigger className="h-11 w-full rounded-xl border-line bg-raised font-bold text-content"><SelectValue placeholder={t("expenses.creatorFilterLabel")} /></SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all">{t("expenses.allCreators")}</SelectItem>
                  {creators.map((creator) => <SelectItem key={creator.id} value={String(creator.id)}>{creator.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>

            <label className="space-y-1.5">
              <span className="flex items-center gap-1.5 text-[12px] font-black text-content-tertiary">
                <CalendarRange size={11} aria-hidden="true" /> {t("expenses.from")}
              </span>
              <Input
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(e) => { setDateFrom(e.target.value); onQuickRange("custom"); setCurrentPage(1); }}
                aria-invalid={dateRangeInvalid}
                aria-describedby={dateRangeInvalid ? "expense-date-range-error" : undefined}
                className="h-11 w-full rounded-xl border-line bg-raised text-xs font-bold text-content"
              />
            </label>

            <label className="space-y-1.5">
              <span className="flex items-center gap-1.5 text-[12px] font-black text-content-tertiary">
                <CalendarRange size={11} aria-hidden="true" /> {t("expenses.to")}
              </span>
              <Input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => { setDateTo(e.target.value); onQuickRange("custom"); setCurrentPage(1); }}
                aria-invalid={dateRangeInvalid}
                aria-describedby={dateRangeInvalid ? "expense-date-range-error" : undefined}
                className="h-11 w-full rounded-xl border-line bg-raised text-xs font-bold text-content"
              />
            </label>
          </div>
        )}

        {dateRangeInvalid && (
          <p id="expense-date-range-error" role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-[11px] font-black text-danger-content">
            {t("expenses.invalidDateRange")}
          </p>
        )}

        {/* Active filter chips stay visible even when the panel is closed */}
        {activeFilters.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" aria-label={t("expenses.activeFiltersLabel")}>
            <span className="inline-flex items-center gap-1.5 text-[12px] font-black text-content-tertiary"><SlidersHorizontal size={12} aria-hidden="true" />{t("expenses.activeFiltersLabel")}</span>
            {activeFilters.map((filter) => (
              <button key={filter.id} type="button" onClick={filter.clear} className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-accent/20 bg-accent-soft px-3 text-[12px] font-black text-content-accent transition-colors hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40" aria-label={t("expenses.removeFilter", { filter: filter.label })}>
                <span className="truncate">{filter.label}</span><X size={11} className="shrink-0" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 px-4 py-3 text-[12px] font-bold text-content-tertiary sm:px-5">
        <span className="inline-flex items-center gap-1"><ShieldCheck size={11} className="text-success" aria-hidden="true" /> {t("expenses.cashboxProtected")}</span>
        <span className="tabular-nums">{dataAvailable ? `${expenseRowsCount} / ${totalCount}` : "…"}</span>
      </div>
    </PremiumCard>
  );
}
