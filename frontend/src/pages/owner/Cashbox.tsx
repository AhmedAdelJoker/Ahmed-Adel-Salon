import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import "@/features/cashbox/styles/cashbox-mockup.css";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Package,
  Receipt,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { formatCurrency, cn } from "@/lib/core/utils";
import { PageShell } from "@/components/shared/PageShell";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  CashboxCharts,
  CashboxJournal,
  CashboxMonthlyReport,
  useCashboxMonthly,
  CashboxHero,
  CashboxInsights,
  CashboxPageHeader,
  FullWidthFilterBar,
  KpiCard,
  PillGroup,
  CashboxSkeleton,
  useCashbox,
  canOperateCashbox,
  type CashDirectionTab,
  formatDateTimeLocal,
  isVoided,
  buildCashboxCsv,
  getCreator,
  getRoleMeta,
  getLinkedEntity,
  parseRecipientNotes,
  translatePeriodLabel,
  TYPE_LABEL_KEYS,
} from "@/features/cashbox";
import type { Transaction } from "@/types/cashbox";
import cashboxService from "@/services/cashboxService";
import { staticURL } from "@/services/api";
import { currencyLabel } from "@/lib/core/currency";
import { salonDayKey } from "@/lib/format/salonTime";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/context/AuthContext";

const SYSTEM_LINKS = [
  { key: "cashbox.quickPos", icon: Receipt, href: "/pos" },
  { key: "cashbox.quickExpenses", icon: TrendingDown, href: "/expenses" },
  { key: "cashbox.quickPayroll", icon: Users, href: "/owner/payroll" },
  { key: "cashbox.quickInventory", icon: Package, href: "/inventory" },
] as const;

const PERIODS = [
  { id: "all", key: "cashbox.periodAll" },
  { id: "day", key: "cashbox.periodDay" },
  { id: "week", key: "cashbox.periodWeek" },
  { id: "month", key: "cashbox.periodMonth" },
  { id: "year", key: "cashbox.periodYear" },
] as const;

/** The endpoint refuses a page larger than this — the CSV export's ceiling. */
const EXPORT_LIMIT = 500;

export default function Cashbox() {
  const { t, i18n } = useTranslation("owner");
  const isRtl = i18n.language === "ar";
  const navigate = useNavigate();
  const { user } = useAuth();
  const canOperate = canOperateCashbox(user?.role);

  const {
    summary,
    transactions,
    totalCount,
    totalPages,
    currentPage,
    setCurrentPage,
    loading,
    refreshing,
    error,
    trend,
    drawer,
    insights,
    insightsLoading,
    searchTerm,
    setSearchTerm,
    debouncedSearch,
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
    downloadReceipt,
  } = useCashbox({ pageSize: 20 });

  const monthly = useCashboxMonthly();

  const [showCashModal, setShowCashModal] = useState(false);
  const [cashType, setCashType] = useState<"in" | "out">("in");
  const [cashAmount, setCashAmount] = useState("");
  const [cashReason, setCashReason] = useState("");
  const [cashMethod, setCashMethod] = useState("cash");
  const [cashRecipient, setCashRecipient] = useState("");
  const [cashRef, setCashRef] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [viewTx, setViewTx] = useState<Transaction | null>(null);
  const [isViewOpen, setIsViewOpen] = useState(false);

  const lastUpdate = useMemo(() => {
    const row = transactions[0];
    if (!row) return null;
    const stamp = formatDateTimeLocal(row.transaction_date ?? row.created_at);
    return stamp === "\u2014" ? null : stamp;
  }, [transactions]);

  const periodLabel = useMemo(() => translatePeriodLabel(summary.period_label, t), [summary.period_label, t]);
  const moneyIn = summary.period_in;
  const moneyOut = summary.period_out;
  const netValue = summary.period_net;
  const isNetPositive = netValue >= 0;
  const vaultTotal = summary.cash_balance;
  const netLabel = period !== "all" ? t("cashbox.netPeriodLabel") : t("cashbox.netAll");
  const splitHint = (cashPart: number, nonCashPart: number) => (
    <>
      {t("cashbox.cash")} <span dir="ltr">{formatCurrency(cashPart)}</span> · {t("cashbox.nonCash")} <span dir="ltr">{formatCurrency(nonCashPart)}</span>
    </>
  );

  const openCashModal = (type: "in" | "out") => {
    if (!canOperate) return;
    setCashType(type);
    setShowCashModal(true);
  };

  const handleCreateCash = async () => {
    if (!canOperate) return;
    if (!cashAmount || Number(cashAmount) <= 0) return toast.error(t("cashbox.amountDue"));
    if (!cashReason.trim() || cashReason.trim().length < 3) return toast.error(t("cashbox.reasonRequired"));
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

  const handleExportCsv = async () => {
    if (!transactions.length) return toast.error(t("cashbox.noData"));
    try {
      let rows = transactions;
      let matched = totalCount;
      if (hasActiveFilters || totalCount > transactions.length) {
        toast.loading(t("cashbox.exporting"), { id: "export-csv" });
        const params: Record<string, unknown> = { limit: EXPORT_LIMIT };
        if (searchTerm.trim()) params.q = searchTerm.trim();
        if (direction === "voided") params.is_voided = true;
        else {
          params.is_voided = false;
          if (direction === "in" || direction === "out") params.direction = direction;
        }
        if (paymentMethod !== "all") params.payment_method = paymentMethod;
        if (typeFilter !== "all") params.type = typeFilter;
        if (period !== "all" && period !== "custom") {
          const today = new Date(`${salonDayKey(new Date())}T00:00:00`);
          const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          if (period === "day") { params.from_date = fmt(today); params.to_date = fmt(today); }
          else if (period === "week") {
            const wd = today.getDay() === 0 ? 6 : today.getDay() - 1;
            const start = new Date(today);
            start.setDate(today.getDate() - wd);
            params.from_date = fmt(start);
            params.to_date = fmt(today);
          } else if (period === "month") {
            params.from_date = fmt(new Date(today.getFullYear(), today.getMonth(), 1));
            params.to_date = fmt(today);
          } else if (period === "year") {
            params.from_date = fmt(new Date(today.getFullYear(), 0, 1));
            params.to_date = fmt(today);
          }
        } else if (period === "custom") {
          if (startDate) params.from_date = startDate;
          if (endDate) params.to_date = endDate;
        }
        const { items, total } = await cashboxService.listTransactions(params as never);
        rows = items as Transaction[];
        matched = Number.isFinite(total) && total > 0 ? total : rows.length;
        toast.dismiss("export-csv");
      }
      if (!rows.length) return toast.error(t("cashbox.noData"));
      const csv = buildCashboxCsv(rows as Transaction[], t);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cashbox-${salonDayKey(new Date())}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      if (matched > rows.length) toast(t("cashbox.exportPartial", { count: rows.length, missing: matched - rows.length }), { id: "export-csv", icon: "⚠️" });
      else toast.success(t("cashbox.exportSuccess", { count: rows.length }));
    } catch {
      toast.dismiss("export-csv");
      toast.error(t("cashbox.exportFailed"));
    }
  };

  if (loading) {
    return (
      <PageShell className="cb-page gap-4 sm:gap-6">
        <CashboxSkeleton />
      </PageShell>
    );
  }

  return (
    <PageShell className="cb-page gap-3 sm:gap-4">
      <CashboxPageHeader
        title={t("cashbox.mockHeaderTitle")}
        subtitle={t("cashbox.mockHeaderSubtitle", { time: lastUpdate ?? t("cashbox.mockJustNow") })}
        icon={Wallet}
        className="mb-0"
        actions={
          <div role="group" aria-label={t("cashbox.badge")} className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button
              variant="outline"
              size="sm"
              className="cb-glass cb-hover-border h-10 flex-1 gap-2 rounded-xl border border-[var(--line-subtle)] px-4 text-sm font-semibold text-[var(--content-secondary)] hover:text-[var(--content-primary)] sm:flex-none"
              onClick={() => void handleExportCsv()}
            >
              <Download size={15} aria-hidden /> {t("cashbox.export")}
            </Button>
            {canOperate && (
              <>
                <Button size="sm" className="cb-btn-success h-10 flex-1 gap-2 rounded-xl px-5 text-sm font-bold sm:flex-none" onClick={() => openCashModal("in")}>
                  <ArrowUpCircle size={15} aria-hidden /> {t("cashbox.deposit")}
                </Button>
                <Button size="sm" className="cb-btn-danger h-10 flex-1 gap-2 rounded-xl px-5 text-sm font-bold sm:flex-none" onClick={() => openCashModal("out")}>
                  <ArrowDownCircle size={15} aria-hidden /> {t("cashbox.withdraw")}
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="cb-glass cb-hover-border h-10 rounded-xl border border-[var(--line-subtle)] p-2.5 text-[var(--content-secondary)] hover:text-[var(--content-primary)]"
              onClick={() => refresh()}
              disabled={refreshing}
              title={t("cashbox.refreshBtn")}
            >
              <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} aria-hidden />
            </Button>
          </div>
        }
      />

      {/* Quick navigation rail */}
      <div role="group" aria-label={t("cashbox.badge")} className="cb-anim cb-delay-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-y border-[var(--line-subtle)] py-2">
        <span aria-hidden className="cb-tint-accent flex h-7 w-7 shrink-0 items-center justify-center rounded-lg">
          <Zap size={13} strokeWidth={2.2} />
        </span>
        {SYSTEM_LINKS.map((l) => (
          <button
            key={l.key}
            type="button"
            onClick={() => navigate(l.href)}
            className="inline-flex items-center gap-1.5 rounded-md text-sm font-semibold text-[var(--content-secondary)] transition-colors hover:text-[var(--accent-400)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-500)]/60"
          >
            <l.icon size={12} aria-hidden /> {t(l.key)}
          </button>
        ))}
      </div>

      {/* Filter bar — period, then direction */}
      <div className="cb-anim cb-delay-1 cb-glass flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--line-subtle)] p-1.5">
        <PillGroup
          ariaLabel={t("cashbox.filterLabel")}
          value={period}
          onChange={(id) => setPeriod(id as typeof period)}
          items={[
            ...PERIODS.map((p) => ({ id: p.id as string, label: t(p.key) })),
            { id: "custom", label: t("cashbox.custom"), dividerBefore: true },
          ]}
        />
        {period === "custom" && (
          <>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="cb-input h-9 w-[140px] rounded-lg text-xs" aria-label={t("inventoryArchive.fromDate")} />
            <span aria-hidden className="text-xs text-[var(--content-tertiary)]">—</span>
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="cb-input h-9 w-[140px] rounded-lg text-xs" aria-label={t("inventoryArchive.toDate")} />
          </>
        )}
        <span aria-hidden className="mx-1 h-5 w-px bg-[var(--line-subtle)]" />
        <PillGroup
          ariaLabel={t("cashbox.filterLabel")}
          value={direction}
          onChange={(id) => setDirection(id as CashDirectionTab)}
          items={[
            { id: "all", label: t("cashbox.tabAll"), count: direction === "all" ? totalCount : undefined },
            { id: "in", label: t("cashbox.tabIn"), count: direction === "in" ? totalCount : undefined },
            { id: "out", label: t("cashbox.tabOut"), count: direction === "out" ? totalCount : undefined },
            { id: "voided", label: t("cashbox.tabVoided"), count: direction === "voided" ? totalCount : undefined },
          ]}
        />
        <Badge variant="outline" className="rounded-full border-[var(--line-subtle)] bg-[var(--surface-inset)] px-3 py-1 text-[12px] font-bold text-[var(--content-tertiary)]">
          {periodLabel}
        </Badge>
        {hasActiveFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters} className="h-9 rounded-xl px-2.5 text-xs font-bold text-[var(--rose-400)]" aria-label={t("cashbox.clearFilters")}>
            <X size={12} aria-hidden /> {t("cashbox.clearFilters")}
          </Button>
        )}
      </div>

      {error ? (
        <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-danger-line bg-danger-bg px-6 py-8 text-center sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <div aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-danger-line bg-danger-bg text-danger-content">
              <AlertTriangle size={22} strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <p className="text-base font-black text-danger-content">{t("cashbox.loadError")}</p>
              <p className="mt-1 max-w-md text-xs font-bold text-danger-content/90">{error}</p>
            </div>
          </div>
          <Button variant="danger" size="sm" onClick={() => refresh()} className="gap-2 rounded-xl px-4">
            <RefreshCw size={14} aria-hidden /> {t("cashbox.retry")}
          </Button>
        </div>
      ) : (
        <>
          <CashboxHero summary={summary} drawer={drawer} trend={trend} loading={refreshing} lastUpdate={lastUpdate} />

          {/* KPI strip */}
          <div className="cb-anim cb-delay-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <KpiCard delay={0} tone="accent" icon={Wallet} label={t("cashbox.total")} value={formatCurrency(vaultTotal)} hint={splitHint(summary.cash_balance_detail, summary.non_cash_balance)} />
            <KpiCard delay={60} tone="success" icon={ArrowUpCircle} label={t("cashbox.tabIn")} value={<span dir="ltr" className="text-[var(--emerald-400)]">+{formatCurrency(moneyIn)}</span>} hint={splitHint(summary.period_cash_in, summary.period_non_cash_in)} />
            <KpiCard delay={120} tone="danger" icon={ArrowDownCircle} label={t("cashbox.tabOut")} value={<span dir="ltr" className="text-[var(--rose-400)]">−{formatCurrency(moneyOut)}</span>} hint={splitHint(summary.period_cash_out, summary.period_non_cash_out)} />
            <KpiCard
              delay={180}
              tone={isNetPositive ? "net" : "danger"}
              icon={isNetPositive ? TrendingUp : TrendingDown}
              label={netLabel}
              value={
                <span dir="ltr" className={isNetPositive ? "text-[var(--emerald-400)]" : "text-[var(--rose-400)]"}>
                  {isNetPositive ? "+" : ""}{formatCurrency(netValue)}
                </span>
              }
              hint={splitHint(summary.period_cash_net, summary.period_non_cash_net)}
            />
          </div>

          {/* Area chart + smart insights, side by side */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
            <div className="min-w-0 xl:col-span-3">
              <CashboxCharts trend={trend} netValue={netValue} netLabel={netLabel} />
            </div>
            <div className="min-w-0 xl:col-span-2">
              <CashboxInsights insights={insights} loading={insightsLoading} />
            </div>
          </div>

          {/* Ledger */}
          <div className="space-y-3">
            <FullWidthFilterBar
              searchTerm={searchTerm}
              setSearchTerm={setSearchTerm}
              debouncedSearch={debouncedSearch}
              direction={direction}
              setDirection={setDirection}
              period={period}
              setPeriod={setPeriod}
              startDate={startDate}
              endDate={endDate}
              setStartDate={setStartDate}
              setEndDate={setEndDate}
              paymentMethod={paymentMethod}
              setPaymentMethod={setPaymentMethod}
              typeFilter={typeFilter}
              setTypeFilter={setTypeFilter}
              totalCount={totalCount}
              transactionsCount={transactions.length}
              hasActiveFilters={hasActiveFilters}
              onClear={clearFilters}
              TYPE_LABEL_KEYS={TYPE_LABEL_KEYS}
            />

            <div id="cashbox-ledger" className="min-w-0 space-y-3 scroll-mt-6">
              <CashboxJournal rows={transactions} onView={(row) => { setViewTx(row); setIsViewOpen(true); }} onPrint={downloadReceipt} />

              <div className="cb-glass flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--line-subtle)] px-4 py-3">
                <span className="cb-number text-sm font-bold text-[var(--content-secondary)]">
                  {t("cashbox.mockPageOf", { page: currentPage, total: totalPages, movements: totalCount })}
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="icon" className="cb-card cb-hover-border h-9 w-9 rounded-xl text-[var(--content-secondary)] hover:text-[var(--accent-400)]" disabled={currentPage === 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} aria-label={isRtl ? "السابق" : "Previous"}>
                    {isRtl ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
                  </Button>
                  <Button variant="outline" size="icon" className="cb-card cb-hover-border h-9 w-9 rounded-xl text-[var(--content-secondary)] hover:text-[var(--accent-400)]" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} aria-label={isRtl ? "التالي" : "Next"}>
                    {isRtl ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Monthly statement (month close + approval) */}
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
        onViewTransactions={(start, end) => {
          setDirection("all");
          setPeriod("custom");
          setStartDate(start);
          setEndDate(end);
          setCurrentPage(1);
        }}
        onRetry={() => void monthly.refresh()}
      />

      {/* Transaction detail */}
      <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
        <DialogContent className="flex max-h-[90vh] max-w-lg flex-col overflow-hidden rounded-2xl bg-raised p-0">
          {viewTx ? (
            (() => {
              const creator = getCreator(viewTx);
              const roleMeta = getRoleMeta(creator.role);
              const linked = getLinkedEntity(viewTx);
              const { cleanNotes, recipient, reference } = parseRecipientNotes(viewTx.notes);
              const isIn = viewTx.direction === "in";
              return (
                <>
                  <div className={cn("relative shrink-0 overflow-hidden border-b p-5", isIn ? "border-success-line bg-success-bg" : "border-danger-line bg-danger-bg")}>
                    <div aria-hidden className={cn("pointer-events-none absolute -end-10 -top-10 h-32 w-32 rounded-full opacity-15", isIn ? "bg-success" : "bg-danger")} />
                    <div className="relative flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line-subtle bg-raised shadow-sm">
                        {isIn ? <ArrowUpCircle size={20} className="text-success-content" aria-hidden /> : <ArrowDownCircle size={20} className="text-danger-content" aria-hidden />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-black text-content">{viewTx.transaction_no || `#${viewTx.id}`} • {t("cashbox.typeLabel")}</div>
                        <div className="truncate text-xs font-bold text-content-secondary">{t("cashbox.typeLabel")}: {viewTx.type}</div>
                      </div>
                      <Badge variant={isIn ? "success" : "danger"} className="shrink-0 rounded-full px-3 py-1 text-[10px] font-black uppercase">
                        {isIn ? t("cashbox.tabIn") : t("cashbox.tabOut")}
                      </Badge>
                    </div>
                  </div>
                  <div className="flex-1 space-y-4 overflow-y-auto p-5">
                    <div className="flex items-center gap-3 rounded-xl border border-line-subtle bg-sunken/60 p-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-raised">
                        {creator.avatar ? (
                          <img src={creator.avatar.startsWith("http") ? creator.avatar : `${staticURL}${creator.avatar}`} alt="" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                        ) : (
                          <Users size={16} className="text-content-tertiary" aria-hidden />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-black text-content">{creator.name} <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-black", roleMeta.bg)}>{creator.role}</span></div>
                        <div className="flex items-center gap-1 text-xs font-bold text-content-secondary"><Clock size={10} aria-hidden /> {formatDateTimeLocal(viewTx.created_at ?? viewTx.transaction_date)}</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-xl border border-line-subtle bg-sunken/60 p-3">
                        <div className="text-[10px] font-bold uppercase tracking-widest text-content-tertiary">{t("cashbox.amount")}</div>
                        <div className={cn("text-lg font-black tabular-nums", isIn ? "text-success-content" : "text-danger-content")} dir="ltr">{isIn ? "+" : "-"} {formatCurrency(viewTx.amount)}</div>
                      </div>
                      <div className="rounded-xl border border-line-subtle bg-sunken/60 p-3">
                        <div className="text-[10px] font-bold uppercase tracking-widest text-content-tertiary">{t("cashbox.balanceAfter")}</div>
                        <div className="text-lg font-black tabular-nums text-content" dir="ltr">{viewTx.balance_after != null ? formatCurrency(viewTx.balance_after) : "—"}</div>
                      </div>
                    </div>
                    <div className="space-y-2 rounded-xl border border-line-subtle bg-raised p-3 text-xs">
                      <div className="flex justify-between gap-3"><span className="font-bold text-content-secondary">{t("cashbox.typeLabel")}</span><span className="font-black text-content">{viewTx.type}</span></div>
                      <div className="flex justify-between gap-3"><span className="font-bold text-content-secondary">{t("cashbox.reference")}</span><span className="font-black text-content">{reference || viewTx.reference_no || "—"}</span></div>
                      <div className="flex justify-between gap-3"><span className="font-bold text-content-secondary">{t("cashbox.date")}</span><span className="font-bold tabular-nums text-content">{formatDateTimeLocal(viewTx.transaction_date ?? viewTx.created_at)}</span></div>
                    </div>
                    {linked && (
                      <button type="button" onClick={() => linked.href && navigate(linked.href)} className="flex items-center gap-1 text-xs font-black text-content-accent hover:underline">
                        {t("cashbox.linked")}: {linked.label}
                      </button>
                    )}
                    <div className="rounded-xl border border-line-subtle bg-sunken/60 p-3">
                      <div className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-content-tertiary"><FileText size={10} aria-hidden /> {t("cashbox.notes")}</div>
                      <p className="whitespace-pre-wrap text-sm font-medium leading-relaxed text-content">{cleanNotes || "—"}</p>
                    </div>
                    {recipient && <div className="rounded-xl border border-line-subtle bg-sunken/60 p-3 text-xs"><span className="font-bold">{t("cashbox.recipient")}: </span>{recipient}</div>}
                    {voidedTx(viewTx) && <Badge variant="danger">{t("cashbox.voidedStatus")}</Badge>}
                  </div>
                  <div className="flex gap-2 p-4">
                    <Button variant="outline" onClick={() => setIsViewOpen(false)} className="h-9 flex-1 rounded-xl text-xs">{t("cashbox.close")}</Button>
                    <Button onClick={() => void downloadReceipt(viewTx.id)} className="h-9 flex-1 gap-1 rounded-xl text-xs"><Download size={12} aria-hidden /> PDF</Button>
                  </div>
                </>
              );
            })()
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Deposit / withdrawal */}
      <Dialog open={showCashModal && canOperate} onOpenChange={(open) => setShowCashModal(open && canOperate)}>
        <DialogContent className="max-w-sm overflow-hidden rounded-2xl bg-raised p-0">
          <div aria-hidden className={cn("h-1 w-full", cashType === "in" ? "bg-success" : "bg-danger")} />
          <DialogHeader className="p-5 text-center">
            <div aria-hidden className={cn("mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl border", cashType === "in" ? "border-success-line bg-success-bg text-success-content" : "border-danger-line bg-danger-bg text-danger-content")}>
              {cashType === "in" ? <ArrowUpCircle size={20} /> : <ArrowDownCircle size={20} />}
            </div>
            <DialogTitle className="text-base font-black text-content">{cashType === "in" ? t("cashbox.depositTitle") : t("cashbox.withdrawTitle")}</DialogTitle>
            <DialogDescription className="text-xs text-content-secondary">{t("cashbox.moreDetails")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 p-5 pt-0">
            <div className="flex rounded-xl border border-line-subtle bg-sunken p-1" role="group" aria-label={t("cashbox.badge")}>
              <button type="button" onClick={() => setCashType("in")} aria-pressed={cashType === "in"} className={cn("h-8 flex-1 rounded-lg text-xs font-bold transition-all", cashType === "in" ? "border border-success-line bg-success-bg text-success-content" : "text-content-secondary")}>
                {t("cashbox.deposit")}
              </button>
              <button type="button" onClick={() => setCashType("out")} aria-pressed={cashType === "out"} className={cn("h-8 flex-1 rounded-lg text-xs font-bold transition-all", cashType === "out" ? "border border-danger-line bg-danger-bg text-danger-content" : "text-content-secondary")}>
                {t("cashbox.withdraw")}
              </button>
            </div>
            <div className="relative">
              <Input type="number" value={cashAmount} onChange={(e) => setCashAmount(e.target.value)} placeholder="0.00" className="h-12 rounded-xl ps-12 pe-4 text-center text-xl font-black tabular-nums" autoFocus aria-label={t("cashbox.amount")} />
              <span aria-hidden className="absolute start-4 top-1/2 -translate-y-1/2 text-xs font-bold text-content-tertiary">{currencyLabel()}</span>
            </div>
            <Select value={cashMethod} onValueChange={setCashMethod}>
              <SelectTrigger className="h-9 rounded-xl text-xs font-bold"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">{t("cashbox.cashDeposit")}</SelectItem>
                <SelectItem value="card">{t("cashbox.cardDigital")}</SelectItem>
                <SelectItem value="bank_transfer">{t("cashbox.bankTransfer")}</SelectItem>
                <SelectItem value="wallet">{t("cashbox.wallet")}</SelectItem>
              </SelectContent>
            </Select>
            <Input value={cashRecipient} onChange={(e) => setCashRecipient(e.target.value)} placeholder={t("cashbox.recipientPlaceholder")} className="h-9 rounded-xl text-sm" aria-label={t("cashbox.recipientPlaceholder")} />
            <Input value={cashRef} onChange={(e) => setCashRef(e.target.value)} placeholder={t("cashbox.refPlaceholder")} className="h-9 rounded-xl text-sm" aria-label={t("cashbox.refPlaceholder")} />
            <textarea value={cashReason} onChange={(e) => setCashReason(e.target.value)} placeholder={t("cashbox.reasonPlaceholder")} className="h-20 w-full resize-none rounded-xl border border-line bg-sunken/60 p-3 text-sm text-content outline-none placeholder:text-content-tertiary" maxLength={300} aria-label={t("cashbox.reasonPlaceholder")} />
          </div>
          <DialogFooter className="flex gap-2 p-4 pt-0">
            <Button variant="outline" onClick={() => setShowCashModal(false)} className="h-9 flex-1 rounded-xl text-xs">{t("cashbox.cancel")}</Button>
            <Button variant={cashType === "in" ? "success" : "danger"} onClick={() => void handleCreateCash()} disabled={!cashAmount || Number(cashAmount) <= 0 || !cashReason.trim() || isSubmitting} className="h-9 flex-1 rounded-xl text-xs">
              {isSubmitting ? t("cashbox.submitting") : t("cashbox.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}

function voidedTx(row: Transaction): boolean {
  return isVoided(row);
}

export { cashboxService };
