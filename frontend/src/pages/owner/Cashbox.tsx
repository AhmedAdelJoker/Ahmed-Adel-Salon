import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import "@/features/cashbox/styles/cashbox.css";
import {
  AlertTriangle,
  Archive,
  ArrowDownCircle,
  ArrowUpCircle,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  RefreshCw,
  Scale,
  Users,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatCurrency, cn } from "@/lib/core/utils";
import { PageShell } from "@/components/shared/PageShell";
import { SavedViewsMenu } from "@/features/operational-reports";
import {
  CashboxCharts,
  CashboxJournal,
  CashboxMonthlyReport,
  useCashboxMonthly,
  CashboxHero,
  NeedsAttention,
  CashboxInsights,
  FullWidthFilterBar,
  CashboxSkeleton,
  MonthRail,
  MonthRailEmpty,
  VaultScopeSwitcher,
  useCashbox,
  canOperateCashbox,
  cashSettlementHrefForTransaction,
  formatDateTimeLocal,
  formatMonthLabel,
  isVoided,
  monthKey,
  getCreator,
  getRoleMeta,
  getLinkedEntity,
  TYPE_LABEL_KEYS,
  getPaymentLabel,
  getTypeLabel,
  type VaultPeriod,
} from "@/features/cashbox";
import type { Transaction, CashboxListParams, CashboxAnomaly } from "@/types/cashbox";
import cashboxService from "@/services/cashboxService";
import { staticURL } from "@/services/api";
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
  const navigate = useNavigate();
  const { user } = useAuth();
  const canOperate = canOperateCashbox(user?.role);
  const canViewSettlement = ["owner", "admin", "accountant"].includes(String(user?.role ?? "").toLowerCase());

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
  } = useCashbox({ pageSize: 20, ledgerMonth });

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
          `<tr><td>${escapeHtml(tx.transaction_no || `#${tx.id}`)}</td><td>${escapeHtml(formatDateTimeLocal(tx.transaction_date ?? tx.created_at))}</td><td>${escapeHtml(getTypeLabel(tx.type, t))}</td><td>${escapeHtml(getPaymentLabel(tx.payment_method, t))}</td><td>${escapeHtml(printMoney(tx.direction === "in" ? tx.amount : -tx.amount))}</td><td>${escapeHtml(tx.balance_after != null ? printMoney(tx.balance_after) : "—")}</td><td>${escapeHtml(tx.recipient_name || "")}</td></tr>`,
      )
      .join("");
    const body = `<p><b>${escapeHtml(t("cashbox.selectedMovements", { count: selected.length }))}</b> · ${escapeHtml(scopeLabel)}</p><table><thead><tr><th>${escapeHtml(t("cashbox.colMovement"))}</th><th>${escapeHtml(t("cashbox.colTime"))}</th><th>${escapeHtml(t("cashbox.typeLabel"))}</th><th>${escapeHtml(t("cashbox.colMethod"))}</th><th>${escapeHtml(t("cashbox.colAmount"))}</th><th>${escapeHtml(t("cashbox.balanceAfter"))}</th><th>${escapeHtml(t("cashbox.recipient"))}</th></tr></thead><tbody>${rows}</tbody></table>`;
    printA4Document(
      buildA4Sheet({
        title: t("cashbox.printSelectedTitle"),
        meta: `${scopeLabel} · ${formatDateTimeLocal(new Date().toISOString())}`,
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
          {error ? (
            <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-danger-line bg-danger-bg px-6 py-8 text-center sm:flex-row sm:justify-between">
              <div className="flex min-w-0 items-center gap-3 text-start">
                <div aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-danger-line bg-raised text-danger-content">
                  <AlertTriangle size={22} strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <p className="text-base font-black text-danger-content">{t("cashbox.loadError")}</p>
                  <p className="mt-1 max-w-md text-xs font-bold text-danger-content/90">{error}</p>
                </div>
              </div>
              <Button variant="danger" size="sm" onClick={() => void refresh()} className="gap-2 rounded-xl px-4">
                <RefreshCw size={14} aria-hidden /> {t("cashbox.retry")}
              </Button>
            </div>
          ) : (
            <>
              <NeedsAttention />
              <CashboxHero summary={summary} drawer={drawer} loading={statsLoading || refreshing} periodLabel={scopeLabel} />
            </>
          )}

          {!error && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
              <div className="min-w-0 xl:col-span-3">
                <CashboxCharts trend={trend} />
              </div>
              <div className="min-w-0 xl:col-span-2">
                <CashboxInsights insights={insights} loading={insightsLoading} onInspect={inspectAnomaly} />
              </div>
            </div>
          )}

          <section aria-label={t("cashbox.recentMovements")} className="space-y-3">
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-black text-content">{t("cashbox.recentMovements")}</h2>
                <p className="mt-0.5 text-xs font-bold text-content-secondary">{t("cashbox.recentMovementsHint")}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setActiveTab("ledger")} className="h-10 shrink-0 gap-1 rounded-xl px-3 text-xs font-bold text-content-accent">
                {t("cashbox.viewAll")} <ChevronLeft size={14} aria-hidden className={isRtl ? "rotate-180" : ""} />
              </Button>
            </div>
            {transactionsError ? (
              <TransactionError message={transactionsError} onRetry={() => void refresh()} />
            ) : transactionsLoading && transactions.length === 0 ? (
              <LedgerLoading label={t("inventory.loading")} />
            ) : (
              <div aria-busy={transactionsLoading || undefined}>
                <CashboxJournal
                  rows={transactions.slice(0, 5)}
                  onView={(row) => { setViewTx(row); setIsViewOpen(true); }}
                  onPrint={downloadReceipt}
                  onVoid={openVoidDialog}
                  showSettlementLink={canViewSettlement}
                  onPrintSelected={printSelectedMovements}
                />
              </div>
            )}
          </section>
        </TabsContent>

        <TabsContent value="ledger" className="space-y-3">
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
                    {ledgerScope === "current" ? t("cashbox.ledgerCurrentYearHint", { year: monthly.currentYear }) : t("cashbox.ledgerArchiveHint")}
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
                  currentYear={monthly.currentYear}
                  archiveYears={archiveYears}
                  archiveYear={visibleArchiveYear}
                  onArchiveYearChange={selectArchiveYear}
                  labels={{
                    group: t("cashbox.ledgerScopeLabel"),
                    currentYear: t("cashbox.ledgerCurrentYear", { year: monthly.currentYear }),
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

              {monthly.firstDataDate ? (
                <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-content-tertiary">
                  <Archive size={12} aria-hidden /> {t("cashbox.ledgerArchiveSince", { date: monthly.firstDataDate })}
                </p>
              ) : null}

              <div className="mt-3">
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
                <CashboxJournal rows={transactions} onView={(row) => { setViewTx(row); setIsViewOpen(true); }} onPrint={downloadReceipt} onVoid={openVoidDialog} showSettlementLink={canViewSettlement} onPrintSelected={printSelectedMovements} />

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
        </TabsContent>

        <TabsContent value="monthly" className="space-y-4">
          <CashboxMonthlyReport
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
            onViewTransactions={(start) => {
              const [year, month] = start.split("-").map(Number);
              clearFilters();
              selectLedgerMonth(year, month);
              setActiveTab("ledger");
            }}
            onRetry={() => void monthly.refresh()}
          />
        </TabsContent>
      </Tabs>

      <Dialog open={voidTx !== null} onOpenChange={(open) => { if (!open && !voidBusy) setVoidTx(null); }}>
        <DialogContent className="max-w-md rounded-2xl bg-raised p-0">
          <DialogHeader className="border-b border-line p-5 pb-4">
            <DialogTitle className="flex items-center gap-2 text-base font-black text-content">
              <AlertTriangle size={18} className="text-danger" aria-hidden />
              {t("cashbox.voidTitle")}
            </DialogTitle>
            <DialogDescription className="text-xs font-bold leading-relaxed text-content-secondary">
              {voidTx ? `${voidTx.transaction_no || `#${voidTx.id}`} · ${formatCurrency(voidTx.amount)}` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 p-5">
            <Label htmlFor="cashbox-void-reason" className="text-xs font-black text-content">{t("cashbox.voidReasonLabel")}</Label>
            <textarea
              id="cashbox-void-reason"
              value={voidReason}
              onChange={(event) => setVoidReason(event.target.value)}
              placeholder={t("cashbox.voidReasonPh")}
              rows={3}
              autoFocus
              aria-invalid={voidReason.trim().length > 0 && voidReason.trim().length < 3}
              className="w-full rounded-xl border border-line bg-sunken/40 px-3 py-2.5 text-sm font-bold text-content outline-none focus:border-accent"
            />
          </div>
          <DialogFooter className="gap-2 border-t border-line bg-sunken/40 p-4">
            <Button variant="outline" onClick={() => setVoidTx(null)} disabled={voidBusy} className="h-11 flex-1 rounded-xl font-black">
              {t("cashbox.close")}
            </Button>
            <Button variant="danger" onClick={() => void confirmVoid()} disabled={voidBusy || voidReason.trim().length < 3} className="h-11 flex-1 rounded-xl font-black">
              {t("cashbox.voidConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
        <DialogContent className="flex max-h-[90vh] max-w-lg flex-col overflow-hidden rounded-2xl bg-raised p-0">
          <DialogTitle className="sr-only">{t("cashbox.txDetails")}</DialogTitle>
          <DialogDescription className="sr-only">{t("cashbox.txDetails")}</DialogDescription>
          {viewTx ? (
            (() => {
              const creator = getCreator(viewTx);
              const roleMeta = getRoleMeta(creator.role);
              const linked = getLinkedEntity(viewTx);
              const cleanNotes = viewTx.notes ?? "";
              const recipient = viewTx.recipient_name;
              const isIn = viewTx.direction === "in";
              const txTypeLabel = getTypeLabel(viewTx.type, t);
              const settlementDay = salonDayKey(viewTx.transaction_date ?? viewTx.created_at);
              const settlementHref = canViewSettlement ? cashSettlementHrefForTransaction(viewTx) : undefined;
              return (
                <>
                  <div className={cn("relative shrink-0 overflow-hidden border-b p-5", isIn ? "border-success-line bg-success-bg" : "border-danger-line bg-danger-bg")}>
                    <div className="relative flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-raised shadow-sm">
                        {isIn ? <ArrowUpCircle size={20} className="text-success-content" aria-hidden /> : <ArrowDownCircle size={20} className="text-danger-content" aria-hidden />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="break-all font-mono text-sm font-bold tabular-nums text-content" dir="ltr">{viewTx.transaction_no || `#${viewTx.id}`}</div>
                        <div className="truncate text-xs font-bold text-content-secondary">{txTypeLabel}</div>
                      </div>
                      <Badge variant={isIn ? "success" : "danger"} className="shrink-0 rounded-full px-3 py-1 text-[11px] font-black uppercase">
                        {isIn ? t("cashbox.tabIn") : t("cashbox.tabOut")}
                      </Badge>
                    </div>
                  </div>
                  <div className="flex-1 space-y-4 overflow-y-auto p-5">
                    <div className="flex items-center gap-3 rounded-xl border border-line bg-sunken/40 p-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-raised">
                        {creator.avatar ? (
                          <img src={creator.avatar.startsWith("http") ? creator.avatar : `${staticURL}${creator.avatar}`} alt="" className="h-full w-full object-cover" onError={(event) => { event.currentTarget.style.display = "none"; }} />
                        ) : (
                          <Users size={16} className="text-content-tertiary" aria-hidden />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="break-words text-sm font-black text-content">{creator.name} <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-black", roleMeta.bg)}>{creator.role}</span></div>
                        <div className="flex items-center gap-1 text-xs font-bold text-content-secondary"><Clock size={13} aria-hidden /> <span dir="ltr">{formatDateTimeLocal(viewTx.created_at ?? viewTx.transaction_date)}</span></div>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                      <div className="rounded-xl border border-line bg-sunken/40 p-3">
                        <div className="text-[11px] font-bold text-content-tertiary">{t("cashbox.amount")}</div>
                        <div className={cn("cb-money mt-1 font-mono text-lg font-bold tabular-nums", isIn ? "text-success-content" : "text-danger-content")} dir="ltr">{isIn ? "+" : "-"}{formatCurrency(viewTx.amount)}</div>
                      </div>
                      <div className="rounded-xl border border-line bg-sunken/40 p-3">
                        <div className="text-[11px] font-bold text-content-tertiary">{t("cashbox.balanceAfter")}</div>
                        <div className="cb-money mt-1 font-mono text-lg font-bold tabular-nums text-content" dir="ltr">{viewTx.balance_after != null ? formatCurrency(viewTx.balance_after) : "—"}</div>
                      </div>
                    </div>
                    <div className="space-y-2 rounded-xl border border-line bg-raised p-3 text-xs">
                      <div className="flex justify-between gap-3"><span className="font-bold text-content-secondary">{t("cashbox.typeLabel")}</span><span className="break-words text-end font-black text-content">{txTypeLabel}</span></div>
                      <div className="flex justify-between gap-3"><span className="font-bold text-content-secondary">{t("cashbox.reference")}</span><span className="break-all text-end font-mono font-black tabular-nums text-content" dir="ltr">{viewTx.reference_no || "—"}</span></div>
                      <div className="flex justify-between gap-3"><span className="font-bold text-content-secondary">{t("cashbox.date")}</span><span className="break-all text-end font-mono font-bold tabular-nums text-content" dir="ltr">{formatDateTimeLocal(viewTx.transaction_date ?? viewTx.created_at)}</span></div>
                    </div>
                    {linked && (
                      <button type="button" onClick={() => linked.href && navigate(linked.href)} className="flex items-center gap-1 text-xs font-black text-content-accent hover:underline">
                        {t("cashbox.linked")}: {linked.label}
                      </button>
                    )}
                    {settlementHref && settlementDay ? (
                      <Button asChild variant="outline" className="h-10 w-full gap-2 rounded-xl text-xs">
                        <Link to={settlementHref} onClick={() => setIsViewOpen(false)}>
                          <Scale size={14} aria-hidden /> {t("cashbox.settlementForDayDate", { date: settlementDay })}
                        </Link>
                      </Button>
                    ) : null}
                    <div className="rounded-xl border border-line bg-sunken/40 p-3">
                      <div className="mb-1 flex items-center gap-1 text-[11px] font-bold text-content-tertiary"><FileText size={13} aria-hidden /> {t("cashbox.notes")}</div>
                      <p className="whitespace-pre-wrap text-sm font-medium leading-relaxed text-content">{cleanNotes || "—"}</p>
                    </div>
                    {recipient && <div className="rounded-xl border border-line bg-sunken/40 p-3 text-xs"><span className="font-bold">{t("cashbox.recipient")}: </span>{recipient}</div>}
                    {isVoided(viewTx) && (
                      <div className="space-y-2 rounded-xl border border-danger-line bg-danger-bg p-3 text-xs">
                        <Badge variant="danger">{t("cashbox.voidedStatus")}</Badge>
                        {viewTx.void_reason ? (
                          <div className="flex justify-between gap-3"><span className="font-bold text-danger-content/80">{t("cashbox.voidReasonLabel")}</span><span className="break-words text-end font-black text-danger-content">{viewTx.void_reason}</span></div>
                        ) : null}
                        {viewTx.voided_by_user?.full_name || viewTx.voided_by_user?.username ? (
                          <div className="flex justify-between gap-3"><span className="font-bold text-danger-content/80">{t("cashbox.voidedBy")}</span><span className="break-words text-end font-black text-danger-content">{viewTx.voided_by_user.full_name || viewTx.voided_by_user.username}</span></div>
                        ) : null}
                        {viewTx.voided_at ? (
                          <div className="flex justify-between gap-3"><span className="font-bold text-danger-content/80">{t("cashbox.voidedAt")}</span><span className="break-all text-end font-mono font-bold tabular-nums text-danger-content" dir="ltr">{formatDateTimeLocal(viewTx.voided_at)}</span></div>
                        ) : null}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2 border-t border-line p-4">
                    <Button variant="outline" onClick={() => setIsViewOpen(false)} className="h-10 flex-1 rounded-xl text-xs">{t("cashbox.close")}</Button>
                    <Button onClick={() => void downloadReceipt(viewTx.id)} className="h-10 flex-1 gap-1 rounded-xl bg-accent-600 text-[12px] text-content-inverse hover:bg-accent-700"><Download size={12} aria-hidden /> {t("cashbox.pdf")}</Button>
                  </div>
                </>
              );
            })()
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={showCashModal && canOperate} onOpenChange={(open) => setShowCashModal(open && canOperate)}>
        <DialogContent className="max-w-sm overflow-hidden rounded-2xl bg-raised p-0">
          <div aria-hidden className={cn("h-1 w-full", cashType === "in" ? "bg-success" : "bg-danger")} />
          <DialogHeader className="p-5 pb-3 text-center">
            <div aria-hidden className={cn("mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl border", cashType === "in" ? "border-success-line bg-success-bg text-success-content" : "border-danger-line bg-danger-bg text-danger-content")}>
              {cashType === "in" ? <ArrowUpCircle size={20} /> : <ArrowDownCircle size={20} />}
            </div>
            <DialogTitle className="text-base font-black text-content">{cashType === "in" ? t("cashbox.depositTitle") : t("cashbox.withdrawTitle")}</DialogTitle>
            <DialogDescription className="text-xs text-content-secondary">{t("cashbox.moreDetails")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 p-5 pt-2">
            <div className="flex rounded-xl border border-line bg-sunken p-1" role="group" aria-label={t("cashbox.badge")}>
              <button type="button" onClick={() => setCashType("in")} aria-pressed={cashType === "in"} className={cn("h-10 flex-1 rounded-lg text-xs font-bold transition-all", cashType === "in" ? "border border-success-line bg-success-bg text-success-content" : "text-content-secondary")}>
                {t("cashbox.deposit")}
              </button>
              <button type="button" onClick={() => setCashType("out")} aria-pressed={cashType === "out"} className={cn("h-10 flex-1 rounded-lg text-xs font-bold transition-all", cashType === "out" ? "border border-danger-line bg-danger-bg text-danger-content" : "text-content-secondary")}>
                {t("cashbox.withdraw")}
              </button>
            </div>
            <div>
              <Label htmlFor="cashbox-amount" className="mb-1 block text-xs font-black text-content-secondary">{t("cashbox.amount")}</Label>
              <div className="relative">
                <Input id="cashbox-amount" type="number" inputMode="decimal" min="0" step="0.01" value={cashAmount} onChange={(event) => { setCashAmount(event.target.value); setCashErrors((previous) => ({ ...previous, amount: undefined })); }} placeholder="0.00" className="h-12 rounded-xl ps-12 pe-4 text-center font-mono text-xl font-bold tabular-nums" autoFocus aria-invalid={Boolean(cashErrors.amount)} aria-describedby={cashErrors.amount ? "cashbox-amount-error" : undefined} />
                <span aria-hidden className="absolute start-4 top-1/2 -translate-y-1/2 text-xs font-bold text-content-tertiary">{currencyLabel()}</span>
              </div>
              {cashErrors.amount ? (
                <p id="cashbox-amount-error" role="alert" className="mt-1 text-[11px] font-bold text-danger">{cashErrors.amount}</p>
              ) : null}
            </div>
            <div>
              <Label htmlFor="cashbox-method" className="mb-1 block text-xs font-black text-content-secondary">{t("cashbox.paymentMethodLabel")}</Label>
              <Select value={cashMethod} onValueChange={setCashMethod}>
                <SelectTrigger id="cashbox-method" className="h-11 rounded-xl text-xs font-bold"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">{t("cashbox.cashDeposit")}</SelectItem>
                  <SelectItem value="card">{t("cashbox.cardDigital")}</SelectItem>
                  <SelectItem value="bank_transfer">{t("cashbox.bankTransfer")}</SelectItem>
                  <SelectItem value="wallet">{t("cashbox.wallet")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="cashbox-recipient" className="mb-1 block text-xs font-black text-content-secondary">{t("cashbox.recipientLabel")} <span className="font-bold text-content-tertiary">({t("cashbox.optional")})</span></Label>
              <Input id="cashbox-recipient" value={cashRecipient} onChange={(event) => setCashRecipient(event.target.value)} placeholder={t("cashbox.recipientPlaceholder")} className="h-11 rounded-xl text-sm" />
            </div>
            <div>
              <Label htmlFor="cashbox-reference" className="mb-1 block text-xs font-black text-content-secondary">{t("cashbox.referenceLabel")} <span className="font-bold text-content-tertiary">({t("cashbox.optional")})</span></Label>
              <Input id="cashbox-reference" value={cashRef} onChange={(event) => setCashRef(event.target.value)} placeholder={t("cashbox.refPlaceholder")} className="h-11 rounded-xl text-sm" />
            </div>
            <div>
              <Label htmlFor="cashbox-reason" className="mb-1 block text-xs font-black text-content-secondary">{t("cashbox.reasonLabel")}</Label>
              <textarea id="cashbox-reason" value={cashReason} onChange={(event) => { setCashReason(event.target.value); setCashErrors((previous) => ({ ...previous, reason: undefined })); }} placeholder={t("cashbox.reasonPlaceholder")} className="h-20 w-full resize-none rounded-xl border border-line bg-sunken/60 p-3 text-sm text-content outline-none placeholder:text-content-tertiary focus-visible:ring-2 focus-visible:ring-accent/30" maxLength={300} aria-invalid={Boolean(cashErrors.reason)} aria-describedby={cashErrors.reason ? "cashbox-reason-error" : undefined} />
              {cashErrors.reason ? (
                <p id="cashbox-reason-error" role="alert" className="mt-1 text-[11px] font-bold text-danger">{cashErrors.reason}</p>
              ) : null}
            </div>
          </div>
          <DialogFooter className="flex gap-2 p-4 pt-0">
            <Button variant="outline" onClick={() => setShowCashModal(false)} className="h-11 flex-1 rounded-xl text-xs">{t("cashbox.cancel")}</Button>
            <Button variant={cashType === "in" ? "success" : "danger"} onClick={() => void handleCreateCash()} disabled={!cashAmount || Number(cashAmount) <= 0 || cashReason.trim().length < 3 || isSubmitting} className={cn("h-11 flex-1 rounded-xl text-[12px] text-content-inverse", cashType === "in" ? "bg-success-content" : "bg-danger-content")}>
              {isSubmitting ? t("cashbox.submitting") : t("cashbox.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}

function TransactionError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation("owner");
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-danger-line bg-danger-bg px-5 py-6 text-center sm:flex-row sm:justify-between sm:text-start">
      <div className="flex min-w-0 items-center gap-3">
        <AlertTriangle aria-hidden className="shrink-0 text-danger-content" size={20} />
        <div>
          <p className="text-sm font-black text-danger-content">{t("cashbox.txLoadError")}</p>
          <p className="mt-1 text-xs font-bold text-danger-content/85">{message}</p>
        </div>
      </div>
      <Button variant="outline" size="sm" onClick={onRetry} className="h-10 shrink-0 gap-1.5 rounded-xl text-xs">
        <RefreshCw size={13} aria-hidden /> {t("cashbox.retry")}
      </Button>
    </div>
  );
}

function LedgerLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="space-y-2 rounded-2xl border border-line bg-raised p-4">
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex items-center gap-3 rounded-xl border border-line bg-sunken/30 p-3">
          <div className="size-9 animate-pulse rounded-xl bg-sunken" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3 w-1/3 animate-pulse rounded bg-sunken" />
            <div className="h-3 w-2/3 animate-pulse rounded bg-sunken" />
          </div>
          <div className="h-6 w-20 animate-pulse rounded-lg bg-sunken" />
        </div>
      ))}
    </div>
  );
}
