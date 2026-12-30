import { Suspense, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import "@/features/cashbox/styles/cashbox.css";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BookOpen,
  CalendarDays,
  ChevronDown,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  RefreshCw,
  Scale,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/core/utils";
import { PageShell } from "@/components/shared/PageShell";
import { SavedViewsMenu } from "@/features/operational-reports";
import {
  useCashboxMonthly,
  CashboxSkeleton,
  useCashbox,
  CASHBOX_PAGE_SIZE,
  canOperateCashbox,
  formatDateTimeLocal,
  formatSalonDateTime,
  formatMonthLabel,
  monthKey,
  getPaymentLabel,
  getTypeLabel,
  VoidTransactionDialog,
  ViewTransactionDialog,
  LazyCashboxOverviewTab,
  LazyCashboxLedgerTab,
  LazyCashboxMonthlyReport,
  LedgerLoading,
  CashEntryDialog,
  type VaultPeriod,
} from "@/features/cashbox";
import type { Transaction, CashboxListParams, CashboxAnomaly } from "@/types/cashbox";
import cashboxService from "@/services/cashboxService";
import { currencyLabel } from "@/lib/core/currency";
import { buildA4Sheet, escapeHtml, printA4Document, printMoney } from "@/lib/print/a4";
import { salonDayKey } from "@/lib/format/salonTime";
import { useAuth } from "@/context/AuthContext";

const PERIOD_OPTIONS: Array<{ value: VaultPeriod; labelKey: string }> = [
  { value: "all", labelKey: "cashbox.periodAll" },
  { value: "day", labelKey: "cashbox.periodDay" },
  { value: "week", labelKey: "cashbox.periodWeek" },
  { value: "month", labelKey: "cashbox.periodMonth" },
  { value: "year", labelKey: "cashbox.periodYear" },
  { value: "custom", labelKey: "cashbox.custom" },
];

type CashboxTab = "overview" | "ledger" | "monthly";

export default function Cashbox() {
  const { t, i18n } = useTranslation("owner");
  const isRtl = i18n.language === "ar";
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const canOperate = canOperateCashbox(user?.role);
  const canViewSettlement = ["owner", "admin", "accountant"].includes(String(user?.role ?? "").toLowerCase());
  // The monthly approve endpoint requires an approver role (admin/owner/
  // manager); the UI disables the CTA for everyone else instead of a 403 toast.
  const canApproveMonth = ["owner", "admin", "manager"].includes(String(user?.role ?? "").toLowerCase());

  const initialMonth = useMemo(() => {
    const [year, month] = salonDayKey(new Date()).split("-").map(Number);
    return { year, month };
  }, []);
  const [ledgerMonth, setLedgerMonth] = useState(() => {
    const year = Number(searchParams.get("year"));
    const month = Number(searchParams.get("month"));
    if (Number.isFinite(year) && year >= 2000 && Number.isFinite(month) && month >= 1 && month <= 12) {
      return { year, month };
    }
    return initialMonth;
  });
  const [ledgerScope, setLedgerScope] = useState<"current" | "archive">(() =>
    searchParams.get("scope") === "archive" ? "archive" : "current",
  );
  const [archiveYear, setArchiveYear] = useState(ledgerMonth.year);
  const [showEmptyMonths, setShowEmptyMonths] = useState(true);

  const [activeTab, setActiveTab] = useState<CashboxTab>(() => {
    const tab = searchParams.get("tab");
    return tab === "ledger" || tab === "monthly" ? tab : "overview";
  });

  const {
    summary,
    transactions,
    totalCount,
    totalPages,
    currentPage,
    setCurrentPage,
    loading,
    refreshing,
    transactionsLoading,
    statsLoading,
    error,
    transactionsError,
    lastUpdatedAt,
    trend,
    drawer,
    insights,
    insightsLoading,
    searchTerm,
    setSearchTerm,
    direction,
    setDirection,
    paymentMethod,
    setPaymentMethod,
    typeFilter,
    setTypeFilter,
    period,
    setPeriod,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    hasActiveFilters,
    clearFilters,
    refresh,
    createTransaction,
    rotateCashCreateKey,
    voidTransaction,
    downloadReceipt,
    scopeRange,
  } = useCashbox({ pageSize: CASHBOX_PAGE_SIZE, ledgerMonth });

  // Unified scope: picking a month anywhere (rail, monthly report) anchors
  // the whole page to that month instead of silently forking a second window.
  const handleSelectMonth = (next: { year: number; month: number }) => {
    setLedgerMonth(next);
    setPeriod("month");
  };
  const monthly = useCashboxMonthly({
    selected: ledgerMonth,
    onSelect: handleSelectMonth,
    enabled: activeTab === "monthly",
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [ledgerMonth.year, ledgerMonth.month, setCurrentPage]);

  const [showCashModal, setShowCashModal] = useState(false);
  const [cashType, setCashType] = useState<"in" | "out">("in");
  const [cashAmount, setCashAmount] = useState("");
  const [cashReason, setCashReason] = useState("");
  // Phase 2 inline field errors for the deposit/withdraw modal.
  const [cashErrors, setCashErrors] = useState<{ amount?: string; reason?: string }>({});
  const [cashMethod, setCashMethod] = useState("cash");
  const [cashRecipient, setCashRecipient] = useState("");
  const [cashRef, setCashRef] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [viewTx, setViewTx] = useState<Transaction | null>(null);
  const [isViewOpen, setIsViewOpen] = useState(false);
  // Phase 0: voiding a hand-written movement (mandatory reason, server
  // rejects linked movements and closed months).
  const [voidTx, setVoidTx] = useState<Transaction | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidBusy, setVoidBusy] = useState(false);

  // Phase 1: the period filter joins the URL state (tab/scope/month
  // were already synced) so a shared/refreshed link restores the view.
  useEffect(() => {
    const periodParam = searchParams.get("period");
    if (periodParam && PERIOD_OPTIONS.some((option) => option.value === periodParam)) {
      setPeriod(periodParam as VaultPeriod);
    }
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const dayOk = (value: string | null) =>
      Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)));
    if (dayOk(fromParam)) setStartDate(fromParam as string);
    if (dayOk(toParam)) setEndDate(toParam as string);
    // Mount only — afterwards the sync effect below owns the params.
  }, []);

  useEffect(() => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("tab", activeTab);
      next.set("scope", ledgerScope);
      next.set("year", String(ledgerMonth.year));
      next.set("month", String(ledgerMonth.month));
      next.set("period", period);
      if (period === "custom") {
        if (startDate) next.set("from", startDate);
        if (endDate) next.set("to", endDate);
      }
      return next;
    }, { replace: true });
  }, [activeTab, ledgerScope, ledgerMonth.year, ledgerMonth.month, period, startDate, endDate, setSearchParams]);

  // The current scope always mirrors the salon's current year. If the month is
  // driven elsewhere (monthly report arrows, a restored URL), follow it into
  // the archive instead of showing a rail for a different year.
  useEffect(() => {
    setArchiveYear(ledgerMonth.year);
    if (ledgerMonth.year !== monthly.currentYear && ledgerScope !== "archive") {
      setLedgerScope("archive");
    }
  }, [ledgerMonth.year, monthly.currentYear, ledgerScope]);

  const ledgerMonthKey = monthKey(ledgerMonth.year, ledgerMonth.month);
  const archiveYears = monthly.availableYears.length > 0 ? monthly.availableYears : [ledgerMonth.year];
  const visibleArchiveYear = archiveYears.includes(archiveYear) ? archiveYear : archiveYears[0];
  const yearMonths = useMemo(() => {
    const year = ledgerScope === "current" ? monthly.currentYear : visibleArchiveYear;
    return monthly.months.filter((row) => row.year === year).sort((a, b) => a.month - b.month);
  }, [ledgerScope, monthly.currentYear, monthly.months, visibleArchiveYear]);
  const visibleLedgerMonths = useMemo(() => {
    if (yearMonths.length === 0 && ledgerScope === "current") {
      return [{
        ...ledgerMonth,
        total_in: 0,
        total_out: 0,
        net: 0,
        transaction_count: 0,
        approved: false,
        approved_at: null,
      }];
    }
    if (showEmptyMonths) return yearMonths;
    const filtered = yearMonths.filter(
      (row) => row.transaction_count > 0 || monthKey(row.year, row.month) === ledgerMonthKey,
    );
    return filtered.length > 0 ? filtered : yearMonths.slice(-1);
  }, [yearMonths, ledgerScope, ledgerMonth, ledgerMonthKey, showEmptyMonths]);
  const hasEmptyMonths = yearMonths.some((row) => row.transaction_count === 0);

  const selectLedgerMonth = (year: number, month: number) => {
    setLedgerMonth({ year, month });
    setPeriod("month");
  };

  const selectLedgerScope = (scope: "current" | "archive") => {
    setLedgerScope(scope);
    if (scope === "current") {
      if (ledgerMonth.year !== monthly.currentYear) {
        setLedgerMonth({ year: monthly.currentYear, month: initialMonth.month });
        setPeriod("month");
      }
      return;
    }
    const year = archiveYears.includes(ledgerMonth.year) ? ledgerMonth.year : archiveYears[0];
    setArchiveYear(year);
    if (year !== ledgerMonth.year) {
      const first = monthly.months.find((row) => row.year === year);
      setLedgerMonth({ year, month: first?.month ?? 1 });
      setPeriod("month");
    }
  };

  const selectArchiveYear = (year: number) => {
    setArchiveYear(year);
    const first = monthly.months.find((row) => row.year === year);
    setLedgerMonth({ year, month: first?.month ?? 1 });
    setPeriod("month");
  };

  const jumpToCurrentMonth = () => {
    setLedgerScope("current");
    setArchiveYear(monthly.currentYear);
    setLedgerMonth({ year: monthly.currentYear, month: initialMonth.month });
    setPeriod("month");
  };

  const lastUpdate = lastUpdatedAt ? formatDateTimeLocal(lastUpdatedAt) : null;

  // Saved views (kind "cashbox"): named snapshots of tab + unified scope +
  // ledger filters, restored defensively — a stale payload from another
  // client version must never crash the page or set invalid enum values.
  const applyCashboxView = (payload: Record<string, unknown>) => {
    const str = (key: string) => (typeof payload[key] === "string" ? (payload[key] as string) : undefined);
    const tab = str("tab");
    if (tab === "overview" || tab === "ledger" || tab === "monthly") setActiveTab(tab);
    const savedPeriod = str("period");
    if (savedPeriod && PERIOD_OPTIONS.some((option) => option.value === savedPeriod)) {
      setPeriod(savedPeriod as VaultPeriod);
    }
    const from = str("from");
    if (from !== undefined) setStartDate(from);
    const to = str("to");
    if (to !== undefined) setEndDate(to);
    const anchorYear = Number(payload.anchorYear);
    const anchorMonth = Number(payload.anchorMonth);
    if (
      Number.isInteger(anchorYear) && anchorYear >= 2000 &&
      Number.isInteger(anchorMonth) && anchorMonth >= 1 && anchorMonth <= 12
    ) {
      setLedgerMonth({ year: anchorYear, month: anchorMonth });
      setArchiveYear(anchorYear);
    }
    const scope = str("scope");
    if (scope === "current" || scope === "archive") setLedgerScope(scope);
    const savedDirection = str("direction");
    if (savedDirection === "all" || savedDirection === "in" || savedDirection === "out" || savedDirection === "voided") {
      setDirection(savedDirection);
    }
    const savedPaymentMethod = str("paymentMethod");
    if (savedPaymentMethod !== undefined) setPaymentMethod(savedPaymentMethod);
    const savedTypeFilter = str("typeFilter");
    if (savedTypeFilter !== undefined) setTypeFilter(savedTypeFilter);
    const savedSearch = str("search");
    if (savedSearch !== undefined) setSearchTerm(savedSearch);
  };

  // Anomaly review: jump the ledger to the flagged movement's salon day
  // (custom scope) pre-filtered by its transaction number, so the reviewer
  // lands exactly on the evidence instead of hunting the full ledger.
  const inspectAnomaly = (anomaly: CashboxAnomaly) => {
    const day = anomaly.occurred_at ? salonDayKey(anomaly.occurred_at) : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      setPeriod("custom");
      setStartDate(day);
      setEndDate(day);
    }
    if (anomaly.transaction_nos[0]) setSearchTerm(anomaly.transaction_nos[0]);
    setActiveTab("ledger");
  };

  // Bulk print: one A4 sheet for the checked movements (the journal's
  // selection lives in the component; ids resolve against this page here).
  const printSelectedMovements = (ids: number[]) => {
    const selected = transactions.filter((tx) => ids.includes(tx.id));
    if (!selected.length) return;
    const rows = selected
      .map(
        (tx) =>
          `<tr><td>${escapeHtml(tx.transaction_no || `#${tx.id}`)}</td><td>${escapeHtml(formatSalonDateTime(tx.transaction_date ?? tx.created_at))}</td><td>${escapeHtml(getTypeLabel(tx.type, t))}</td><td>${escapeHtml(getPaymentLabel(tx.payment_method, t))}</td><td>${escapeHtml(printMoney(tx.direction === "in" ? tx.amount : -tx.amount))}</td><td>${escapeHtml(tx.balance_after != null ? printMoney(tx.balance_after) : "—")}</td><td>${escapeHtml(tx.recipient_name || "")}</td></tr>`,
      )
      .join("");
    const body = `<p><b>${escapeHtml(t("cashbox.selectedMovements", { count: selected.length }))}</b> · ${escapeHtml(scopeLabel)}</p><table><thead><tr><th>${escapeHtml(t("cashbox.colMovement"))}</th><th>${escapeHtml(t("cashbox.colTime"))}</th><th>${escapeHtml(t("cashbox.typeLabel"))}</th><th>${escapeHtml(t("cashbox.colMethod"))}</th><th>${escapeHtml(t("cashbox.colAmount"))}</th><th>${escapeHtml(t("cashbox.balanceAfter"))}</th><th>${escapeHtml(t("cashbox.recipient"))}</th></tr></thead><tbody>${rows}</tbody></table>`;
    printA4Document(
      buildA4Sheet({
        title: t("cashbox.printSelectedTitle"),
        meta: `${scopeLabel} · ${formatSalonDateTime(new Date().toISOString())}`,
        body,
        locale: i18n.language,
        direction: isRtl ? "rtl" : "ltr",
        footer: t("cashbox.monthlyPrintFooter"),
      }),
    );
  };

  const scopeLabel =
    period === "month"
      ? formatMonthLabel(ledgerMonth.year, ledgerMonth.month, i18n.language)
      : period === "custom"
        ? `${startDate || "…"} — ${endDate || "…"}`
        : t(PERIOD_OPTIONS.find((option) => option.value === period)?.labelKey ?? "cashbox.periodAll");

  const openCashModal = (type: "in" | "out") => {
    if (!canOperate) return;
    // Fresh modal = fresh intent; a failed submit keeps its key for
    // retry inside the open modal (handled in useCashbox).
    rotateCashCreateKey();
    setCashErrors({});
    setCashType(type);
    setShowCashModal(true);
  };

  const openVoidDialog = (row: Transaction) => {
    setVoidTx(row);
    setVoidReason("");
  };

  const confirmVoid = async () => {
    if (!voidTx || voidReason.trim().length < 3) return;
    try {
      setVoidBusy(true);
      const ok = await voidTransaction(voidTx.id, voidReason.trim());
      if (ok) {
        setVoidTx(null);
        setVoidReason("");
        setIsViewOpen(false);
      }
    } finally {
      setVoidBusy(false);
    }
  };

  const handleCreateCash = async () => {
    if (!canOperate) return;
    const errors: { amount?: string; reason?: string } = {};
    if (!cashAmount || !Number.isFinite(Number(cashAmount)) || Number(cashAmount) <= 0) {
      errors.amount = t("cashbox.amountDue");
    }
    if (!cashReason.trim() || cashReason.trim().length < 3) {
      errors.reason = t("cashbox.reasonRequired");
    }
    if (Object.keys(errors).length > 0) {
      setCashErrors(errors);
      return;
    }
    try {
      setIsSubmitting(true);
      const ok = await createTransaction({
        direction: cashType,
        amount: Number(cashAmount),
        notes: cashReason.trim(),
        payment_method: cashMethod,
        recipient_name: cashRecipient.trim() || undefined,
        reference_no: cashRef.trim() || undefined,
      });
      if (ok) {
        setShowCashModal(false);
        setCashErrors({});
        setCashAmount("");
        setCashReason("");
        setCashMethod("cash");
        setCashRecipient("");
        setCashRef("");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportCsv = async (format: "csv" | "xlsx" = "csv") => {
    if (!transactions.length && totalCount === 0) return toast.error(t("cashbox.noData"));
    try {
      toast.loading(t("cashbox.exporting"), { id: "export-csv" });
      const params: CashboxListParams & { locale?: string; currency?: string } = {
        locale: i18n.language === "ar" ? "ar" : "en",
        currency: currencyLabel(),
      };
      if (searchTerm.trim()) params.q = searchTerm.trim();
      if (direction === "voided") params.is_voided = true;
      else {
        params.is_voided = false;
        if (direction === "in" || direction === "out") params.direction = direction;
      }
      if (paymentMethod !== "all") params.payment_method = paymentMethod;
      if (typeFilter !== "all") params.type = typeFilter;
      if (scopeRange.from) params.from_date = scopeRange.from;
      if (scopeRange.to) params.to_date = scopeRange.to;
      const { blob, count } =
        format === "xlsx"
          ? await cashboxService.exportTransactionsExcel(params)
          : await cashboxService.exportTransactionsCsv(params);
      toast.dismiss("export-csv");
      if (!count) return toast.error(t("cashbox.noData"));
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      const rangeLabel = scopeRange.from
        ? `${scopeRange.from}${scopeRange.to && scopeRange.to !== scopeRange.from ? `--${scopeRange.to}` : ""}`
        : "all";
      anchor.download = `cashbox-${rangeLabel}.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success(t("cashbox.exportSuccess", { count }), { id: "export-csv" });
    } catch {
      toast.dismiss("export-csv");
      toast.error(t("cashbox.exportFailed"));
    }
  };

  if (loading) {
    return (
      <PageShell className="gap-4 sm:gap-5">
        <CashboxSkeleton />
      </PageShell>
    );
  }

  return (
    <PageShell className="gap-4 sm:gap-5">
      <header className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-black uppercase tracking-[0.18em] text-content-tertiary">{t("cashbox.badge")}</p>
          <p className="mt-1 font-display text-display-sm font-bold tracking-tight text-content sm:text-display-md">
            {t("cashbox.financialCommandCenter")}
          </p>
          <p className="mt-1 text-body-sm font-bold text-content-secondary">
            {t("cashbox.headerSubtitle", { time: lastUpdate ?? t("cashbox.notSynced") })}
          </p>
        </div>
        <div role="group" aria-label={t("cashbox.financialCommandCenter")} className="flex flex-wrap items-center gap-2">
          <SavedViewsMenu
            kind="cashbox"
            current={{
              tab: activeTab,
              period,
              from: startDate,
              to: endDate,
              anchorYear: ledgerMonth.year,
              anchorMonth: ledgerMonth.month,
              scope: ledgerScope,
              direction,
              paymentMethod,
              typeFilter,
              search: searchTerm,
            }}
            onApply={applyCashboxView}
          />
          {canViewSettlement && (
            <Button asChild variant="outline" size="sm" className="h-10 gap-2 rounded-xl px-3 text-body-xs font-bold">
              <Link to="/owner/cashbox-settlement">
                <Scale size={15} aria-hidden /> {t("cashbox.settlementLink")}
              </Link>
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-10 gap-2 rounded-xl px-3 text-body-xs font-bold">
                <Download size={15} aria-hidden /> {t("cashbox.export")} <ChevronDown size={13} aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44 rounded-2xl">
              <DropdownMenuItem onSelect={() => void handleExportCsv("csv")} className="gap-2 rounded-xl font-bold">
                <FileSpreadsheet size={14} aria-hidden /> {t("cashbox.exportCsvFormat")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void handleExportCsv("xlsx")} className="gap-2 rounded-xl font-bold">
                <FileSpreadsheet size={14} aria-hidden /> {t("cashbox.exportExcelFormat")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {canOperate && (
            <>
              <Button size="sm" variant="success" className="h-10 gap-2 rounded-xl bg-success-content px-3 text-[12px] font-bold text-content-inverse" onClick={() => openCashModal("in")}>
                <ArrowUpCircle size={15} aria-hidden /> {t("cashbox.deposit")}
              </Button>
              <Button size="sm" variant="danger" className="h-10 gap-2 rounded-xl bg-danger-content px-3 text-[12px] font-bold text-content-inverse" onClick={() => openCashModal("out")}>
                <ArrowDownCircle size={15} aria-hidden /> {t("cashbox.withdraw")}
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="h-10 w-10 rounded-xl border border-line p-0 text-content-secondary hover:text-content"
            onClick={() => void refresh()}
            disabled={refreshing}
            title={t("cashbox.refreshBtn")}
            aria-label={t("cashbox.refreshBtn")}
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} aria-hidden />
          </Button>
        </div>
      </header>

      <section aria-label={t("cashbox.filterPeriod")} className="cb-period-bar flex flex-col gap-3 rounded-2xl border border-line bg-raised p-3 shadow-soft sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <span className="block text-xs font-black text-content">{t("cashbox.filterPeriod")}</span>
          <p className="mt-0.5 text-[11px] font-bold text-content-secondary">{t("cashbox.periodScopeHint")}</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div role="group" aria-label={t("cashbox.filterPeriod")} className="cb-period-chips flex gap-1 overflow-x-auto pb-0.5">
            {PERIOD_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={period === option.value}
                onClick={() => setPeriod(option.value as VaultPeriod)}
                className={cn(
                  "h-10 shrink-0 whitespace-nowrap rounded-xl border px-3.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/50",
                  period === option.value
                    ? "border-accent-500/40 bg-accent-subtle text-content-accent"
                    : "border-line bg-sunken/40 text-content-secondary hover:text-content",
                )}
              >
                {t(option.labelKey)}
              </button>
            ))}
          </div>
          {period === "custom" && (
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <Label htmlFor="cashbox-from-date" className="mb-1 block text-[11px] font-black text-content-tertiary">{t("cashbox.fromDate")}</Label>
                <Input id="cashbox-from-date" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="h-11 rounded-xl text-xs" />
              </div>
              <div className="min-w-0 flex-1">
                <Label htmlFor="cashbox-to-date" className="mb-1 block text-[11px] font-black text-content-tertiary">{t("cashbox.toDate")}</Label>
                <Input id="cashbox-to-date" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="h-11 rounded-xl text-xs" />
              </div>
            </div>
          )}
        </div>
      </section>

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as CashboxTab)} className="space-y-4">
        <TabsList className="grid h-auto w-full grid-cols-3 gap-1 rounded-2xl p-1 sm:inline-flex sm:w-auto">
          <TabsTrigger value="overview" className="h-11 gap-2 whitespace-normal rounded-xl px-1 text-center text-[11px] font-bold leading-tight sm:px-5 sm:text-xs">
            <LayoutDashboard size={15} aria-hidden /> {t("cashbox.tabOverview")}
          </TabsTrigger>
          <TabsTrigger value="ledger" className="h-11 gap-2 whitespace-normal rounded-xl px-1 text-center text-[11px] font-bold leading-tight sm:px-5 sm:text-xs">
            <BookOpen size={15} aria-hidden /> {t("cashbox.tabLedger")}
          </TabsTrigger>
          <TabsTrigger value="monthly" className="h-11 gap-2 whitespace-normal rounded-xl px-1 text-center text-[11px] font-bold leading-tight sm:px-5 sm:text-xs">
            <CalendarDays size={15} aria-hidden /> {t("cashbox.tabMonthly")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <Suspense fallback={<LedgerLoading label={t("inventory.loading")} />}>
          <LazyCashboxOverviewTab
            error={error}
            refresh={refresh}
            summary={summary}
            drawer={drawer}
            loading={statsLoading || refreshing}
            scopeLabel={scopeLabel}
            trend={trend}
            insights={insights}
            insightsLoading={insightsLoading}
            onInspect={inspectAnomaly}
            transactions={transactions}
            transactionsError={transactionsError}
            transactionsLoading={transactionsLoading}
            onView={(row) => { setViewTx(row); setIsViewOpen(true); }}
            onPrint={downloadReceipt}
            onVoid={openVoidDialog}
            canViewSettlement={canViewSettlement}
            onPrintSelected={printSelectedMovements}
            onViewAll={() => setActiveTab("ledger")}
            isRtl={isRtl}
          />
          </Suspense>
        </TabsContent>

        <TabsContent value="ledger" className="space-y-3">
          <Suspense fallback={<LedgerLoading label={t("inventory.loading")} />}>
          <LazyCashboxLedgerTab
            ledgerMonth={ledgerMonth}
            ledgerScope={ledgerScope}
            ledgerMonthKey={ledgerMonthKey}
            initialMonth={initialMonth}
            archiveYears={archiveYears}
            visibleArchiveYear={visibleArchiveYear}
            visibleLedgerMonths={visibleLedgerMonths}
            hasEmptyMonths={hasEmptyMonths}
            showEmptyMonths={showEmptyMonths}
            setShowEmptyMonths={setShowEmptyMonths}
            selectLedgerMonth={selectLedgerMonth}
            selectLedgerScope={selectLedgerScope}
            selectArchiveYear={selectArchiveYear}
            jumpToCurrentMonth={jumpToCurrentMonth}
            currentYear={monthly.currentYear}
            firstDataDate={monthly.firstDataDate}
            monthsError={monthly.monthsError}
            onRetryMonths={monthly.refetchMonths}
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
            clearFilters={clearFilters}
            transactions={transactions}
            transactionsError={transactionsError}
            transactionsLoading={transactionsLoading}
            refresh={refresh}
            onView={(row) => { setViewTx(row); setIsViewOpen(true); }}
            onPrint={downloadReceipt}
            onVoid={openVoidDialog}
            canViewSettlement={canViewSettlement}
            onPrintSelected={printSelectedMovements}
            currentPage={currentPage}
            setCurrentPage={setCurrentPage}
            totalPages={totalPages}
            isRtl={isRtl}
          />
          </Suspense>
        </TabsContent>

        <TabsContent value="monthly" className="space-y-4">
          <Suspense fallback={<LedgerLoading label={t("inventory.loading")} />}>
          <LazyCashboxMonthlyReport
            months={monthly.months}
            selected={monthly.selected}
            selectedKey={monthly.selectedKey}
            report={monthly.report}
            loading={monthly.loading}
            approving={monthly.approving}
            error={monthly.error}
            canGoOlder={monthly.canGoOlder}
            canGoNewer={monthly.canGoNewer}
            onSelectMonth={monthly.selectMonth}
            onOlder={monthly.goOlder}
            onNewer={monthly.goNewer}
            onApprove={monthly.approve}
            canApprove={canApproveMonth}
            monthsError={monthly.monthsError}
            onRetryMonths={monthly.refetchMonths}
            onViewTransactions={(start) => {
              const [year, month] = start.split("-").map(Number);
              clearFilters();
              selectLedgerMonth(year, month);
              setActiveTab("ledger");
            }}
            onRetry={() => void monthly.refresh()}
          />
          </Suspense>
        </TabsContent>
      </Tabs>

      <VoidTransactionDialog
        open={voidTx !== null}
        onOpenChange={(open) => { if (!open && !voidBusy) setVoidTx(null); }}
        transaction={voidTx}
        reason={voidReason}
        onReasonChange={setVoidReason}
        busy={voidBusy}
        onConfirm={() => void confirmVoid()}
      />

      <ViewTransactionDialog
        open={isViewOpen}
        onOpenChange={setIsViewOpen}
        transaction={viewTx}
        onPrintReceipt={downloadReceipt}
        canViewSettlement={canViewSettlement}
      />

      <CashEntryDialog
        open={showCashModal && canOperate}
        onOpenChange={(open) => setShowCashModal(open && canOperate)}
        cashType={cashType}
        onCashTypeChange={setCashType}
        cashAmount={cashAmount}
        onCashAmountChange={setCashAmount}
        cashReason={cashReason}
        onCashReasonChange={setCashReason}
        cashErrors={cashErrors}
        onCashErrorsChange={setCashErrors}
        cashMethod={cashMethod}
        onCashMethodChange={setCashMethod}
        cashRecipient={cashRecipient}
        onCashRecipientChange={setCashRecipient}
        cashRef={cashRef}
        onCashRefChange={setCashRef}
        isSubmitting={isSubmitting}
        onSubmit={() => void handleCreateCash()}
      />
    </PageShell>
  );
}
