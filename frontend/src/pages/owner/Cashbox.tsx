import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  RefreshCw,
  Wallet,
  Download,
  TrendingUp,
  TrendingDown,
  Package,
  Users,
  Receipt,
  Banknote,
  CreditCard,
  ArrowRightLeft,
  User,
  ShieldCheck,
  Clock,
  FileText,
  ExternalLink,
  X,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { formatCurrency, cn } from "@/lib/core/utils";
import { PageShell } from "@/components/shared/PageShell";
import { PageHeader, PremiumCard, SkeletonCard } from "@/components/shared/PremiumUI";
import { StatCard as StatCardDisplay } from "@/components/shared/DisplayComponents";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCashbox, type CashDirectionTab } from "@/features/cashbox/hooks/useCashbox";
import { CashboxCharts, CashboxTable, CashboxHero, CashboxInsights } from "@/features/cashbox";
import {
  formatDateTimeLocal,
  isVoided,
  buildCashboxCsv,
  getCreator,
  getRoleMeta,
  getLinkedEntity,
  parseRecipientNotes,
  translatePeriodLabel,
} from "@/features/cashbox/utils/cashboxHelpers";
import type { Transaction } from "@/types/cashbox";
import cashboxService from "@/services/cashboxService";
import { staticURL } from "@/services/api";
import { currencyLabel } from "@/lib/core/currency";
import { useTranslation } from "react-i18next";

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

export default function Cashbox() {
  const { t } = useTranslation("owner");
  const navigate = useNavigate();

  const typeLabel = (type?: string | null): string => {
    if (!type) return t("cashbox.unspecified");
    const map: Record<string, string> = {
      invoice_payment: t("cashbox.typeInvoice"),
      expense_payment: t("cashbox.typeExpense"),
      manual_deposit: t("cashbox.typeDeposit"),
      manual_withdraw: t("cashbox.typeWithdraw"),
      opening_balance: t("cashbox.typeOpening"),
      closing_balance: t("cashbox.typeClosing"),
      refund: t("cashbox.typeRefund"),
      payroll_payment: t("cashbox.typePayroll"),
      salary_advance: t("cashbox.typeAdvance"),
    };
    return map[type] ?? type;
  };

  const methodLabel = (pm?: string | null): string => {
    const k = String(pm ?? "cash").trim().toLowerCase();
    if (k === "cash") return t("cashbox.methodCash");
    if (k === "card") return t("cashbox.methodCard");
    if (k === "bank_transfer") return t("cashbox.methodBank");
    if (k === "wallet") return t("cashbox.methodWallet");
    if (k === "non_cash") return t("cashbox.methodNonCash");
    return k;
  };

  const roleLabel = (role?: string | null): string => {
    const r = String(role ?? "").toLowerCase();
    if (["owner", "admin"].includes(r)) return t("cashbox.roleOwner");
    if (r === "manager") return t("cashbox.roleManager");
    if (r === "accountant") return t("cashbox.roleAccountant");
    if (r === "cashier") return t("cashbox.roleCashier");
    if (r === "barber") return t("cashbox.roleBarber");
    return role ? String(role) : t("cashbox.roleUser");
  };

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
    breakdown,
    byMethod,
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
    downloadReceipt,
  } = useCashbox({ pageSize: 20 });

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

  const openView = (row: Transaction) => {
    setViewTx(row);
    setIsViewOpen(true);
  };

  const handleCreateCash = async () => {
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
      if (hasActiveFilters || totalCount > transactions.length) {
        toast.loading(t("cashbox.exporting"), { id: "export-csv" });
        const params: Record<string, unknown> = { limit: 500 };
        if (searchTerm.trim()) params.q = searchTerm.trim();
        if (direction !== "all") {
          if (direction === "voided") params.is_voided = true;
          else params.direction = direction;
        }
        if (paymentMethod !== "all") params.payment_method = paymentMethod;
        if (typeFilter !== "all") params.type = typeFilter;
        if (period !== "all") {
          const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          const today = new Date();
          if (period === "day") {
            const s = fmt(today);
            params.from_date = s;
            params.to_date = s;
          } else if (period === "week") {
            const wd = today.getDay() === 0 ? 6 : today.getDay() - 1;
            const start = new Date(today);
            start.setDate(today.getDate() - wd);
            params.from_date = fmt(start);
            params.to_date = fmt(today);
          } else if (period === "month") {
            const start = new Date(today.getFullYear(), today.getMonth(), 1);
            params.from_date = fmt(start);
            params.to_date = fmt(today);
          } else if (period === "year") {
            const start = new Date(today.getFullYear(), 0, 1);
            params.from_date = fmt(start);
            params.to_date = fmt(today);
          } else if (period === "custom") {
            if (startDate) params.from_date = startDate;
            if (endDate) params.to_date = endDate;
          }
        } else {
          if (startDate) params.from_date = startDate;
          if (endDate) params.to_date = endDate;
        }
        const { items } = await cashboxService.listTransactions(params as never);
        rows = items as Transaction[];
        toast.dismiss("export-csv");
      }
      if (!rows.length) return toast.error(t("cashbox.noData"));
      const csv = buildCashboxCsv(rows as Transaction[]);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cashbox-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(t("cashbox.exportSuccess", { count: rows.length }));
    } catch {
      toast.dismiss("export-csv");
      toast.error(t("cashbox.exportFailed"));
    }
  };

  if (loading) {
    return (
      <PageShell className="gap-4 sm:gap-5">
        <div className="h-20 rounded-2xl bg-soft animate-pulse border border-border" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <SkeletonCard variant="chart" className="h-[320px]" />
          <SkeletonCard variant="chart" className="h-[320px]" />
        </div>
      </PageShell>
    );
  }

  const isPeriod = period !== "all";
  const netToday = summary.today_net;
  const periodLabel = translatePeriodLabel(summary.period_label, t);

  return (
    <PageShell className="gap-4 sm:gap-5">
      <PageHeader
        title={t("cashbox.title")}
        subtitle={t("cashbox.subtitle")}
        badge={t("cashbox.badge")}
        icon={Wallet}
        className="mb-0"
        actions={
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Button
              variant="outline"
              size="sm"
              className="h-10 flex-1 rounded-xl gap-2 px-3 text-xs sm:flex-none"
              onClick={() => void handleExportCsv()}
              title={t("cashbox.export")}
              aria-label={t("cashbox.export")}
            >
              <Download size={14} /> <span className="hidden md:inline">{t("cashbox.export")}</span>
            </Button>
            <Button
              size="sm"
              onClick={() => { setCashType("in"); setShowCashModal(true); }}
              className="h-10 flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 gap-1.5 px-4 text-xs sm:flex-none"
            >
              <ArrowUpCircle size={15} /> {t("cashbox.deposit")}
            </Button>
            <Button
              size="sm"
              onClick={() => { setCashType("out"); setShowCashModal(true); }}
              className="h-10 flex-1 rounded-xl bg-rose-600 hover:bg-rose-700 gap-1.5 px-4 text-xs sm:flex-none"
            >
              <ArrowDownCircle size={15} /> {t("cashbox.withdraw")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => refresh()}
              disabled={refreshing}
              className="h-10 rounded-xl border border-border px-3 text-xs"
              title={t("cashbox.refreshBtn")}
              aria-label={t("cashbox.refreshBtn")}
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1 bg-soft border border-border p-1 rounded-xl">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={period === p.id}
              onClick={() => setPeriod(p.id as typeof period)}
              className={cn(
                "px-3.5 h-9 rounded-lg text-xs font-bold transition-all",
                period === p.id ? "bg-slate-900 text-white" : "text-muted hover:text-main",
              )}
            >
              {t(p.key)}
            </button>
          ))}
          <div className="hidden sm:block w-px h-5 bg-border mx-1" />
          <button
            type="button"
            aria-pressed={period === "custom"}
            onClick={() => setPeriod("custom")}
            className={cn(
              "px-3.5 h-9 rounded-lg text-xs font-bold",
              period === "custom" ? "bg-slate-900 text-white" : "text-muted",
            )}
          >
            {t("cashbox.custom")}
          </button>
        </div>
        {period === "custom" && (
          <div className="flex items-center gap-1.5">
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-9 rounded-lg text-xs w-[140px]" aria-label={t("inventoryArchive.fromDate")} />
            <span className="text-xs text-muted">—</span>
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-9 rounded-lg text-xs w-[140px]" aria-label={t("inventoryArchive.toDate")} />
          </div>
        )}
        <Badge variant="outline" className="rounded-full text-[10px] hidden sm:flex">
          {periodLabel}
        </Badge>
        {hasActiveFilters && (
          <button type="button" onClick={clearFilters} className="inline-flex h-9 items-center gap-1.5 text-xs font-bold text-rose-600 hover:underline">
            <X size={12} /> {t("cashbox.clearFilters")}
          </button>
        )}
      </div>

      {error ? (
        <PremiumCard className="p-8 text-center">
          <p className="text-base font-black text-main">{t("cashbox.loadError")}</p>
          <p className="mt-1 text-xs font-bold text-muted">{error}</p>
          <Button className="mt-4 h-10 rounded-xl px-5" onClick={() => refresh()}>
            {t("cashbox.retry")}
          </Button>
        </PremiumCard>
      ) : (
        <>
          <CashboxHero summary={summary} drawer={drawer} trend={trend} loading={refreshing} />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <StatCardDisplay
              label={isPeriod ? `${t("cashbox.netPeriod")} • ${periodLabel}` : t("cashbox.netToday")}
              value={formatCurrency(isPeriod ? summary.period_net : netToday)}
              icon={netToday >= 0 ? TrendingUp : TrendingDown}
              variant={(isPeriod ? summary.period_net : netToday) >= 0 ? "success" : "danger"}
              hint={`${t("cashbox.cash")} ${formatCurrency(summary.cash_today_net)} • ${t("cashbox.nonCash")} ${formatCurrency(summary.non_cash_today_net)}`}
            />
            <StatCardDisplay
              label={t("cashbox.cashMovement")}
              value={`${formatCurrency(isPeriod ? summary.period_cash_in : summary.cash_in)} → ${formatCurrency(isPeriod ? summary.period_cash_out : summary.cash_out)}`}
              icon={Banknote}
              variant="primary"
              hint={`${t("cashbox.inShort")} → ${t("cashbox.outShort")}`}
            />
            <StatCardDisplay
              label={t("cashbox.nonCashMovement")}
              value={`${formatCurrency(isPeriod ? summary.period_non_cash_in : summary.non_cash_in)} → ${formatCurrency(isPeriod ? summary.period_non_cash_out : summary.non_cash_out)}`}
              icon={CreditCard}
              variant="secondary"
              hint={t("cashbox.cardTransferWallet")}
            />
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
            <div className="xl:col-span-3 min-w-0">
              <CashboxCharts trend={trend} breakdown={breakdown} todayNet={netToday} byMethod={byMethod} />
            </div>
            <div className="xl:col-span-2 min-w-0">
              <CashboxInsights insights={insights} loading={insightsLoading} />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {SYSTEM_LINKS.map((l) => (
              <button
                key={l.key}
                type="button"
                onClick={() => navigate(l.href)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-card text-xs font-bold hover:border-slate-900 hover:bg-soft transition-colors"
              >
                <l.icon size={12} /> {t(l.key)}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-[300px_1fr] gap-5">
            <aside className="space-y-3">
              <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.18em] text-muted">
                <span>{t("cashbox.filterLabel")}</span>
                <span className="flex-1 h-px bg-border" />
              </div>
              <PremiumCard noPadding className="overflow-hidden">
                <div className="p-4 space-y-3">
                  <div className="relative">
                    <Input
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder={t("cashbox.searchPlaceholder")}
                      className="h-10 pe-10 rounded-xl text-sm"
                      aria-label={t("cashbox.searchPlaceholder")}
                    />
                    <ArrowRightLeft size={12} className="absolute end-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                  </div>
                  <div className="flex gap-2">
                    <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                      <SelectTrigger className="h-9 rounded-xl text-xs font-bold flex-1" aria-label={t("cashbox.filterLabel")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("cashbox.methodAll")}</SelectItem>
                        <SelectItem value="cash">{t("cashbox.methodCash")}</SelectItem>
                        <SelectItem value="non_cash">{t("cashbox.methodNonCash")}</SelectItem>
                        <SelectItem value="card">{t("cashbox.methodCard")}</SelectItem>
                        <SelectItem value="bank_transfer">{t("cashbox.methodBank")}</SelectItem>
                        <SelectItem value="wallet">{t("cashbox.methodWallet")}</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select value={typeFilter} onValueChange={setTypeFilter}>
                      <SelectTrigger className="h-9 rounded-xl text-xs font-bold flex-1" aria-label={t("cashbox.typeAll")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("cashbox.typeAll")}</SelectItem>
                        <SelectItem value="invoice_payment">{t("cashbox.typeInvoice")}</SelectItem>
                        <SelectItem value="expense_payment">{t("cashbox.typeExpense")}</SelectItem>
                        <SelectItem value="manual_deposit">{t("cashbox.typeDeposit")}</SelectItem>
                        <SelectItem value="manual_withdraw">{t("cashbox.typeWithdraw")}</SelectItem>
                        <SelectItem value="opening_balance">{t("cashbox.typeOpening")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="text-[11px] text-muted font-medium pt-1 border-t border-border/40">
                    {t("cashbox.resultsCount", { total: totalCount, shown: transactions.length })}
                  </div>
                </div>
              </PremiumCard>
              <div className="rounded-2xl border border-border bg-soft/60 p-3 text-[11px] leading-relaxed text-muted font-medium">
                {t("cashbox.autoRegisterNote")}
              </div>
            </aside>

            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-1.5 bg-soft border border-border p-1 rounded-xl w-fit">
                {[
                  { id: "all", key: "cashbox.tabAll", count: totalCount },
                  { id: "in", key: "cashbox.tabIn" },
                  { id: "out", key: "cashbox.tabOut" },
                  { id: "voided", key: "cashbox.tabVoided" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={direction === tab.id}
                    onClick={() => setDirection(tab.id as CashDirectionTab)}
                    className={cn(
                      "px-3.5 h-9 rounded-lg text-xs font-bold transition-all",
                      direction === tab.id ? "bg-slate-900 text-white" : "text-muted hover:text-main",
                    )}
                  >
                    {t(tab.key)} {tab.count !== undefined ? `(${tab.count})` : ""}
                  </button>
                ))}
              </div>

              <CashboxTable rows={transactions} onView={openView} onPrint={downloadReceipt} />

              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs font-bold text-muted tabular-nums">
                    {t("cashbox.pageOf", { page: currentPage, total: totalPages, count: totalCount })}
                  </span>
                  <div className="flex gap-1.5">
                    <Button variant="outline" size="icon" className="h-9 w-9 rounded-lg" disabled={currentPage === 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} aria-label={t("common.back", { defaultValue: "السابق" })}>
                      <ArrowUpCircle className="rotate-90" size={14} />
                    </Button>
                    <Button variant="outline" size="icon" className="h-9 w-9 rounded-lg" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} aria-label={t("common.next", { defaultValue: "التالي" })}>
                      <ArrowDownCircle className="rotate-90" size={14} />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
        <DialogContent className="max-w-lg rounded-2xl p-0 overflow-hidden bg-card max-h-[90vh] flex flex-col">
          {viewTx ? (
            (() => {
              const creator = getCreator(viewTx);
              const roleMeta = getRoleMeta(creator.role);
              const linked = getLinkedEntity(viewTx);
              const { cleanNotes, recipient, reference } = parseRecipientNotes(viewTx.notes);
              const isIn = viewTx.direction === "in";
              return (
                <>
                  <div className={cn("p-5 text-white relative overflow-hidden shrink-0", isIn ? "bg-gradient-to-br from-emerald-600 to-emerald-700" : "bg-gradient-to-br from-rose-600 to-rose-700")}>
                    <div className="absolute -left-10 -top-10 h-32 w-32 rounded-full bg-white/10" />
                    <div className="relative flex items-center gap-3">
                      <div className="h-11 w-11 rounded-xl bg-white/15 flex items-center justify-center border border-white/20 shrink-0">
                        {isIn ? <ArrowUpCircle size={20} /> : <ArrowDownCircle size={20} />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-black truncate">{viewTx.transaction_no || `#${viewTx.id}`} • {typeLabel(viewTx.type)}</div>
                        <div className="text-xs font-bold text-white/80 truncate">{methodLabel(viewTx.payment_method)} • {isIn ? t("cashbox.inShort") : t("cashbox.outShort")}</div>
                      </div>
                      <Badge className={cn("rounded-full px-3 py-1 text-[10px] font-black border-0 shrink-0", isIn ? "bg-white text-emerald-700" : "bg-white text-rose-700")}>
                        {isIn ? t("cashbox.inShort") : t("cashbox.outShort")}
                      </Badge>
                    </div>
                  </div>

                  <div className="p-5 space-y-4 overflow-y-auto flex-1">
                    <div className="rounded-xl border bg-soft/50 p-3 flex items-center gap-3">
                      <div className="h-10 w-10 rounded-xl bg-white border flex items-center justify-center overflow-hidden shrink-0">
                        {creator.avatar ? (
                          <img src={creator.avatar.startsWith("http") ? creator.avatar : `${staticURL}${creator.avatar}`} alt="" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                        ) : (
                          <User size={16} className="text-muted" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-black truncate flex items-center gap-2">
                          {creator.name}
                          <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-black border", roleMeta.bg)}>{roleLabel(creator.role)}</span>
                        </div>
                        <div className="text-xs font-bold text-muted flex items-center gap-1">
                          <Clock size={10} /> {formatDateTimeLocal(viewTx.created_at ?? viewTx.transaction_date)}
                          <span className="h-1 w-1 rounded-full bg-border mx-1" />
                          {isVoided(viewTx) ? <span className="text-rose-600">{t("cashbox.voidedStatus")}</span> : <span className="text-emerald-600">{t("cashbox.activeStatus")}</span>}
                        </div>
                      </div>
                      <ShieldCheck size={16} className="text-emerald-500 shrink-0" />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-xl bg-soft p-3 border">
                        <div className="text-[10px] font-bold uppercase tracking-widest text-muted">{t("cashbox.amount")}</div>
                        <div className={cn("text-lg font-black", isIn ? "text-emerald-600" : "text-rose-600")}>{isIn ? "+" : "-"}{formatCurrency(viewTx.amount)}</div>
                        <div className="text-[11px] font-bold text-muted">{methodLabel(viewTx.payment_method)}</div>
                      </div>
                      <div className="rounded-xl bg-soft p-3 border">
                        <div className="text-[10px] font-bold uppercase tracking-widest text-muted">{t("cashbox.balanceAfter")}</div>
                        <div className="text-lg font-black">{viewTx.balance_after != null ? formatCurrency(viewTx.balance_after) : "—"}</div>
                        <div className="text-[11px] font-bold text-muted">{t("cashbox.afterMovement")}</div>
                      </div>
                    </div>

                    <div className="rounded-xl border p-3 space-y-2.5 text-xs bg-card">
                      <div className="flex justify-between"><span className="text-muted font-bold">{t("cashbox.typeLabel")}</span><span className="font-black">{typeLabel(viewTx.type)}</span></div>
                      <div className="flex justify-between"><span className="text-muted font-bold">{t("cashbox.reference")}</span><span className="font-black">{reference || viewTx.reference_no || "—"}</span></div>
                      {recipient && <div className="flex justify-between"><span className="text-muted font-bold">{t("cashbox.recipient")}</span><span className="font-black">{recipient}</span></div>}
                      <div className="flex justify-between"><span className="text-muted font-bold">{t("cashbox.date")}</span><span className="font-bold">{formatDateTimeLocal(viewTx.transaction_date ?? viewTx.created_at)}</span></div>
                      <div className="flex justify-between"><span className="text-muted font-bold">{t("cashbox.cashbox")}</span><span className={cn("px-2 py-0.5 rounded-full text-[10px] font-black border", viewTx.payment_method === "cash" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-indigo-50 border-indigo-200 text-indigo-700")}>{methodLabel(viewTx.payment_method)}</span></div>
                      {linked && (
                        <div className="flex justify-between items-center">
                          <span className="text-muted font-bold">{t("cashbox.linked")}</span>
                          <button type="button" onClick={() => linked.href && navigate(linked.href)} className="font-black text-indigo-600 hover:underline flex items-center gap-1 text-xs">
                            {linked.label} <ExternalLink size={10} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl bg-soft p-3 border">
                      <div className="text-[10px] font-bold uppercase tracking-widest text-muted mb-1 flex items-center gap-1"><FileText size={10} /> {t("cashbox.notes")}</div>
                      <p className="text-sm leading-relaxed font-medium whitespace-pre-wrap">{cleanNotes || "—"}</p>
                    </div>

                    <div className="flex gap-2">
                      <Button variant="outline" onClick={() => downloadReceipt(viewTx.id)} className="flex-1 h-9 rounded-xl text-xs gap-1">
                        <Download size={12} /> PDF
                      </Button>
                      <Button onClick={() => setIsViewOpen(false)} className="flex-1 h-9 rounded-xl bg-slate-900 text-white text-xs">
                        {t("cashbox.close")}
                      </Button>
                    </div>
                  </div>
                </>
              );
            })()
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={showCashModal} onOpenChange={setShowCashModal}>
        <DialogContent className="max-w-sm rounded-2xl p-0 overflow-hidden">
          <div className={cn("h-1 w-full", cashType === "in" ? "bg-emerald-500" : "bg-rose-500")} />
          <DialogHeader className="p-5 text-center">
            <div className={cn("h-12 w-12 rounded-xl mx-auto flex items-center justify-center mb-2", cashType === "in" ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600")}>
              {cashType === "in" ? <ArrowUpCircle size={20} /> : <ArrowDownCircle size={20} />}
            </div>
            <DialogTitle className="text-base font-black">{cashType === "in" ? t("cashbox.depositTitle") : t("cashbox.withdrawTitle")}</DialogTitle>
            <DialogDescription className="text-xs">{t("cashbox.moreDetails")}</DialogDescription>
          </DialogHeader>
          <div className="p-5 pt-0 space-y-3">
            <div className="flex bg-soft border rounded-xl p-1">
              <button type="button" onClick={() => setCashType("in")} className={cn("flex-1 h-8 rounded-lg text-xs font-bold", cashType === "in" ? "bg-emerald-600 text-white" : "text-muted")}>
                {t("cashbox.deposit")}
              </button>
              <button type="button" onClick={() => setCashType("out")} className={cn("flex-1 h-8 rounded-lg text-xs font-bold", cashType === "out" ? "bg-rose-600 text-white" : "text-muted")}>
                {t("cashbox.withdraw")}
              </button>
            </div>
            <div className="relative">
              <Input type="number" value={cashAmount} onChange={(e) => setCashAmount(e.target.value)} placeholder="0.00" className="h-12 text-xl font-black text-center pe-4 ps-10 rounded-xl" autoFocus />
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted">{currencyLabel()}</span>
            </div>
            <div className="text-xs text-muted">{t("cashbox.cashBalanceCash")} <b className="text-main">{formatCurrency(summary.cash_balance_detail)}</b> • {t("cashbox.cashBalanceDigital")} <b className="text-main">{formatCurrency(summary.non_cash_balance)}</b></div>

            <Select value={cashMethod} onValueChange={setCashMethod}>
              <SelectTrigger className="h-9 rounded-xl text-xs font-bold"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">{t("cashbox.cashDeposit")}</SelectItem>
                <SelectItem value="card">{t("cashbox.cardDigital")}</SelectItem>
                <SelectItem value="bank_transfer">{t("cashbox.bankTransfer")}</SelectItem>
                <SelectItem value="wallet">{t("cashbox.wallet")}</SelectItem>
              </SelectContent>
            </Select>

            <Input value={cashRecipient} onChange={(e) => setCashRecipient(e.target.value)} placeholder={t("cashbox.recipientPlaceholder")} className="h-9 rounded-xl text-sm" />
            <Input value={cashRef} onChange={(e) => setCashRef(e.target.value)} placeholder={t("cashbox.refPlaceholder")} className="h-9 rounded-xl text-sm" />
            <textarea value={cashReason} onChange={(e) => setCashReason(e.target.value)} placeholder={t("cashbox.reasonPlaceholder")} className="w-full h-20 rounded-xl border bg-soft p-3 text-sm resize-none outline-none focus:border-slate-900" maxLength={300} aria-label={t("cashbox.reasonPlaceholder")} />
            <div className="text-[11px] text-muted">{t("cashbox.savedWith", { target: cashMethod === "cash" ? t("cashbox.cashType") : t("cashbox.nonCashType") })}</div>
          </div>
          <DialogFooter className="p-4 pt-0 flex gap-2">
            <Button variant="outline" onClick={() => setShowCashModal(false)} className="flex-1 h-9 rounded-xl text-xs">
              {t("cashbox.cancel")}
            </Button>
            <Button onClick={() => void handleCreateCash()} disabled={!cashAmount || Number(cashAmount) <= 0 || !cashReason.trim() || isSubmitting} className={cn("flex-1 h-9 rounded-xl text-xs text-white", cashType === "in" ? "bg-emerald-600" : "bg-rose-600")}>
              {isSubmitting ? t("cashbox.submitting") : t("cashbox.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
