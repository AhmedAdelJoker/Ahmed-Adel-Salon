import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Landmark,
  ListFilter,
  Lock,
  Printer,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn, formatCurrency } from "@/lib/core/utils";
import { buildA4Sheet, escapeHtml, printA4Document, printMoney, printQty } from "@/lib/print/a4";
import {
  formatDateTimeLocal,
  formatMonthLabel,
  getPaymentLabel,
  getTypeColor,
  getTypeLabel,
  monthKey,
  weekdayLabel,
} from "@/features/cashbox/utils/cashboxHelpers";
import type {
  CashboxMonthDay,
  CashboxMonthMethodRow,
  CashboxMonthReport,
  CashboxMonthSummary,
  CashboxMonthTypeRow,
} from "@/types/cashbox";

interface SelectedMonth {
  year: number;
  month: number;
}

interface CashboxMonthlyReportProps {
  months: CashboxMonthSummary[];
  selected: SelectedMonth;
  selectedKey: string;
  report: CashboxMonthReport | null;
  loading: boolean;
  approving: boolean;
  error: string | null;
  canGoOlder: boolean;
  canGoNewer: boolean;
  onSelectMonth: (month: SelectedMonth) => void;
  onOlder: () => void;
  onNewer: () => void;
  onApprove: (notes?: string) => Promise<boolean>;
  onViewTransactions: (start: string, end: string) => void;
  onRetry: () => void;
}

type Translator = (key: string, options?: Record<string, unknown>) => string;

/**
 * The monthly vault statement.
 *
 * The page used to stack four equal stat tiles above two more chart cards —
 * the same card grammar as every other screen. Here the figures form one
 * ledger line (opening + in − out = remaining), the approval sits beside it as
 * a decision, and the detail sections below are ruled areas rather than nested
 * cards. The skeleton still says what the panel is with the copy removed.
 */
export function CashboxMonthlyReport({
  months,
  selected,
  selectedKey,
  report,
  loading,
  approving,
  error,
  canGoOlder,
  canGoNewer,
  onSelectMonth,
  onOlder,
  onNewer,
  onApprove,
  onViewTransactions,
  onRetry,
}: CashboxMonthlyReportProps) {
  const { t, i18n } = useTranslation("owner");
  const isRtl = i18n.language === "ar";
  const [approveOpen, setApproveOpen] = useState(false);
  const [notes, setNotes] = useState("");

  const monthLabel = formatMonthLabel(selected.year, selected.month, i18n.language);
  const monthOptions = useMemo(() => {
    const unique = new Map<string, SelectedMonth>();
    months.forEach((row) => unique.set(monthKey(row.year, row.month), { year: row.year, month: row.month }));
    unique.set(selectedKey, selected);
    return [...unique.values()].sort((a, b) => b.year - a.year || b.month - a.month);
  }, [months, selected, selectedKey]);

  const OlderIcon = isRtl ? ChevronRight : ChevronLeft;
  const NewerIcon = isRtl ? ChevronLeft : ChevronRight;

  // A frozen statement reads its own snapshot, never the live ledger: a later
  // void shows up as a variance instead of silently rewriting history.
  const official = report?.approved && report.closure ? report.closure : null;
  const snapshot = official?.snapshot ?? null;
  const displayOpening = official?.opening_balance ?? report?.opening_balance ?? 0;
  const displayIn = official?.total_in ?? report?.total_in ?? 0;
  const displayOut = official?.total_out ?? report?.total_out ?? 0;
  const displayCashIn = official?.cash_in ?? report?.cash_in ?? 0;
  const displayCashOut = official?.cash_out ?? report?.cash_out ?? 0;
  const displayNonCashIn = official?.non_cash_in ?? report?.non_cash_in ?? 0;
  const displayNonCashOut = official?.non_cash_out ?? report?.non_cash_out ?? 0;
  const displayRemaining = official?.closing_balance ?? report?.closing_balance ?? 0;
  const displayCount = official?.transaction_count ?? report?.transaction_count ?? 0;
  const cashRemaining = displayCashIn - displayCashOut;
  const nonCashRemaining = displayNonCashIn - displayNonCashOut;
  const breakdownIn = snapshot?.breakdown_in ?? report?.breakdown_in ?? [];
  const breakdownOut = snapshot?.breakdown_out ?? report?.breakdown_out ?? [];
  const methodIn = snapshot?.by_method_in ?? report?.by_method_in ?? [];
  const methodOut = snapshot?.by_method_out ?? report?.by_method_out ?? [];
  const days = snapshot?.days ?? report?.days ?? [];
  const hasMovements = displayCount > 0;

  const status = !report
    ? "loading"
    : report.approved
      ? "approved"
      : report.can_approve
        ? "ready"
        : report.is_future_month
          ? "future"
          : "current";

  const handleApprove = async () => {
    const ok = await onApprove(notes.trim() || undefined);
    if (ok) {
      setApproveOpen(false);
      setNotes("");
    }
  };

  const handlePrint = () => {
    if (!report) return;
    printA4Document(buildMonthlySheet({ report, official, monthLabel, locale: i18n.language, isRtl, t }));
  };

  return (
    <section
      aria-label={t("cashbox.monthlyTitle")}
      className="relative overflow-hidden rounded-3xl border border-line-subtle bg-raised shadow-premium"
    >
      <header className="flex flex-col gap-4 border-b border-line-subtle bg-sunken/40 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-line-subtle bg-raised text-content-accent shadow-soft">
            <CalendarDays size={19} strokeWidth={2.1} />
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-display text-display-sm font-bold text-content">{t("cashbox.monthlyTitle")}</h2>
            <p className="mt-0.5 truncate text-body-xs font-bold text-content-secondary">{t("cashbox.monthlySubtitle")}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-line-subtle bg-raised p-1 shadow-soft">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onOlder}
              disabled={!canGoOlder || loading}
              className="h-8 w-8 rounded-lg"
              aria-label={t("cashbox.monthlyOlder")}
              title={t("cashbox.monthlyOlder")}
            >
              <OlderIcon size={15} aria-hidden />
            </Button>
            <Select
              value={selectedKey}
              onValueChange={(value) => {
                const [year, month] = value.split("-").map(Number);
                if (year && month) onSelectMonth({ year, month });
              }}
            >
              <SelectTrigger
                className="h-8 min-w-[142px] gap-1.5 rounded-lg border-0 bg-transparent px-2 text-body-sm font-bold shadow-none"
                aria-label={t("cashbox.monthlyMonth")}
              >
                <SelectValue placeholder={monthLabel} />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {monthOptions.map((option) => (
                  <SelectItem key={monthKey(option.year, option.month)} value={monthKey(option.year, option.month)}>
                    {formatMonthLabel(option.year, option.month, i18n.language)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onNewer}
              disabled={!canGoNewer || loading}
              className="h-8 w-8 rounded-lg"
              aria-label={t("cashbox.monthlyNewer")}
              title={t("cashbox.monthlyNewer")}
            >
              <NewerIcon size={15} aria-hidden />
            </Button>
          </div>

          <ApprovalBadge status={status} t={t} />

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => report && onViewTransactions(report.start_date, report.end_date)}
            disabled={!report}
            className="h-9 gap-1.5 rounded-xl px-3 text-body-xs"
          >
            <ListFilter size={14} aria-hidden /> {t("cashbox.monthlyViewLedger")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handlePrint}
            disabled={!report}
            className="h-9 gap-1.5 rounded-xl px-3 text-body-xs"
            aria-label={t("cashbox.monthlyPrint")}
            title={t("cashbox.monthlyPrint")}
          >
            <Printer size={14} aria-hidden /> <span className="hidden sm:inline">{t("cashbox.monthlyPrint")}</span>
          </Button>
        </div>
      </header>

      {loading ? (
        <MonthlySkeleton />
      ) : error ? (
        <div role="alert" className="flex flex-col items-center gap-3 p-6 text-center sm:flex-row sm:justify-between">
          <div className="flex items-center gap-3">
            <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-danger-line bg-danger-bg text-danger-content">
              <AlertTriangle size={18} />
            </span>
            <p className="text-body-sm font-bold text-danger-content">{error}</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onRetry} className="h-9 gap-1.5 rounded-xl">
            <RefreshCw size={13} aria-hidden /> {t("cashbox.retry")}
          </Button>
        </div>
      ) : report ? (
        <div className="space-y-5 p-5 sm:p-6">
          {/* The ledger line: one surface, one decisive accent cell. */}
          <div key={selectedKey} className="animate-slide-up overflow-hidden rounded-2xl border border-line-subtle bg-sunken/40">
            <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0">
                <div className="grid grid-cols-2 lg:grid-cols-4">
                  <EquationCell
                    icon={Landmark}
                    label={t("cashbox.monthlyOpening")}
                    value={displayOpening}
                    hint={t("cashbox.monthlyMovements", { count: displayCount })}
                  />
                  <EquationCell
                    icon={ArrowUpCircle}
                    label={t("cashbox.monthlyIn")}
                    value={displayIn}
                    hint={`${formatCurrency(displayCashIn)} · ${formatCurrency(displayNonCashIn)}`}
                    tone="success"
                  />
                  <EquationCell
                    icon={ArrowDownCircle}
                    label={t("cashbox.monthlyOut")}
                    value={displayOut}
                    hint={`${formatCurrency(displayCashOut)} · ${formatCurrency(displayNonCashOut)}`}
                    tone="danger"
                  />
                  <div className="relative min-w-0 overflow-hidden bg-accent-600 p-4 text-on-accent sm:p-5">
                    <span aria-hidden className="pointer-events-none absolute -end-8 -top-10 h-28 w-28 rounded-full bg-white/10" />
                    <div className="relative flex items-center gap-1.5 text-body-xs font-bold text-on-accent/80">
                      <Wallet size={13} aria-hidden /> {t("cashbox.monthlyRemaining")}
                    </div>
                    <p className="relative mt-2 truncate font-mono text-display-md font-bold tabular-nums" dir="ltr" title={formatCurrency(displayRemaining)}>
                      {formatCurrency(displayRemaining)}
                    </p>
                    <div className="relative mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-white/20 pt-2 text-[10px] font-bold tabular-nums text-on-accent/85">
                      <span>{t("cashbox.cash")} {formatCurrency(cashRemaining)}</span>
                      <span>{t("cashbox.nonCash")} {formatCurrency(nonCashRemaining)}</span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line-subtle px-4 py-2 text-body-xs font-bold text-content-secondary sm:px-5">
                  <span className="text-content-tertiary">{t("cashbox.monthlyDailyFlowHint")}</span>
                  <span className="font-mono tabular-nums text-content">{formatMonthLabel(selected.year, selected.month, i18n.language)}</span>
                  <span>{report.start_date} — {report.end_date}</span>
                </div>
              </div>

              <ApprovalPanel status={status} report={report} official={official} approving={approving} onApprove={() => setApproveOpen(true)} t={t} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
            <section className="min-w-0 rounded-2xl border border-line-subtle bg-raised p-4 xl:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-title-sm font-black text-content">{t("cashbox.monthlyDailyFlow")}</h3>
                  <p className="mt-0.5 truncate text-body-xs font-bold text-content-secondary">{t("cashbox.monthlyDailyFlowHint")}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2 text-[10px] font-bold text-content-secondary">
                  <span className="flex items-center gap-1"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-success" />{t("cashbox.tabIn")}</span>
                  <span className="flex items-center gap-1"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-danger" />{t("cashbox.tabOut")}</span>
                </div>
              </div>
              <div className="mt-4">
                {hasMovements ? (
                  <DailyBars days={days} language={i18n.language} t={t} />
                ) : (
                  <div className="flex min-h-[104px] flex-col items-center justify-center gap-1.5 text-center">
                    <CalendarDays size={20} aria-hidden className="text-content-tertiary" />
                    <p className="text-body-sm font-black text-content">{t("cashbox.monthlyEmpty")}</p>
                    <p className="text-body-xs font-bold text-content-secondary">{t("cashbox.monthlyEmptyHint")}</p>
                  </div>
                )}
              </div>
            </section>

            <div className="grid gap-4 xl:col-span-2">
              <section className="min-w-0 rounded-2xl border border-line-subtle bg-raised p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-title-sm font-black text-content">{t("cashbox.distribution")}</h3>
                    <p className="mt-0.5 truncate text-body-xs font-bold text-content-secondary">{t("cashbox.monthlyTypesHint")}</p>
                  </div>
                  <Badge variant="outline" className="shrink-0 rounded-full border-line-subtle bg-sunken text-[9px] font-black">
                    {breakdownIn.length + breakdownOut.length} {t("cashbox.typesCount")}
                  </Badge>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-4">
                  <TypeList title={t("cashbox.tabIn")} rows={breakdownIn} total={displayIn} tone="success" t={t} />
                  <TypeList title={t("cashbox.tabOut")} rows={breakdownOut} total={displayOut} tone="danger" t={t} />
                </div>
              </section>

              <section className="min-w-0 rounded-2xl border border-line-subtle bg-raised p-4">
                <h3 className="text-title-sm font-black text-content">{t("cashbox.distributionMethods")}</h3>
                <p className="mt-0.5 truncate text-body-xs font-bold text-content-secondary">{t("cashbox.monthlyMethodsHint")}</p>
                <div className="mt-3 grid grid-cols-2 gap-4">
                  <MethodList title={t("cashbox.tabIn")} rows={methodIn} total={displayIn} t={t} />
                  <MethodList title={t("cashbox.tabOut")} rows={methodOut} total={displayOut} t={t} />
                </div>
              </section>
            </div>
          </div>

          {report.has_variance ? (
            <div className="flex items-start gap-2.5 rounded-2xl border border-warning-line bg-warning-bg p-3 text-warning-content">
              <AlertTriangle size={15} aria-hidden className="mt-0.5 shrink-0" />
              <div className="min-w-0 text-body-xs font-bold leading-relaxed">
                <p className="font-black">{t("cashbox.monthlyVarianceTitle")}</p>
                <p className="mt-0.5 text-warning-content/90">{t("cashbox.monthlyVarianceHint")}</p>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums" dir="ltr">
                  {report.variance?.total_in ? <span>+IN {formatCurrency(report.variance.total_in)}</span> : null}
                  {report.variance?.total_out ? <span>+OUT {formatCurrency(report.variance.total_out)}</span> : null}
                  {report.variance?.closing_balance ? <span>Δ {formatCurrency(report.variance.closing_balance)}</span> : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <Dialog open={approveOpen} onOpenChange={(open) => { setApproveOpen(open); if (!open) setNotes(""); }}>
        <DialogContent className="max-w-md overflow-hidden rounded-2xl bg-raised p-0">
          <div aria-hidden className={cn("h-1 w-full", report?.approved ? "bg-success" : "bg-accent-600")} />
          <DialogHeader className="p-5 pb-3 text-center">
            <span aria-hidden className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl border border-accent-500/25 bg-accent-500/10 text-content-accent">
              <Lock size={20} />
            </span>
            <DialogTitle className="text-title-lg font-black text-content">{t("cashbox.monthlyApproveTitle")}</DialogTitle>
            <DialogDescription className="text-body-sm leading-relaxed text-content-secondary">
              {t("cashbox.monthlyApproveDesc", { month: monthLabel })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 px-5">
            <div className="grid grid-cols-2 gap-2 text-body-sm">
              <SummaryCell label={t("cashbox.monthlyOpening")} value={formatCurrency(displayOpening)} />
              <SummaryCell label={t("cashbox.monthlyRemaining")} value={formatCurrency(displayRemaining)} strong />
              <SummaryCell label={t("cashbox.tabIn")} value={formatCurrency(displayIn)} tone="success" />
              <SummaryCell label={t("cashbox.tabOut")} value={formatCurrency(displayOut)} tone="danger" />
            </div>
            <div className="flex items-start gap-2 rounded-xl border border-line-subtle bg-sunken/60 p-2.5 text-body-xs font-bold leading-relaxed text-content-secondary">
              <ShieldCheck size={13} aria-hidden className="mt-0.5 shrink-0 text-content-accent" />
              <span>{t("cashbox.monthlyApproveNote")}</span>
            </div>
            <div>
              <label htmlFor="cashbox-approve-notes" className="mb-1 block text-label-sm font-black uppercase tracking-widest text-content-tertiary">
                {t("cashbox.monthlyApproveNotes")}
              </label>
              <textarea
                id="cashbox-approve-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={500}
                placeholder={t("cashbox.monthlyApproveNotesPlaceholder")}
                className="h-16 w-full resize-none rounded-xl border border-line bg-sunken/60 p-2.5 text-body-sm text-content outline-none transition-colors placeholder:text-content-tertiary focus:border-accent-600 focus-visible:ring-2 focus-visible:ring-accent-500/40"
              />
            </div>
          </div>
          <DialogFooter className="flex gap-2 p-4">
            <Button type="button" variant="outline" onClick={() => setApproveOpen(false)} className="h-9 flex-1 rounded-xl text-body-xs">
              {t("cashbox.cancel")}
            </Button>
            <Button
              type="button"
              variant="success"
              onClick={() => void handleApprove()}
              disabled={approving}
              className="h-9 flex-1 gap-1.5 rounded-xl text-body-xs"
            >
              {approving ? <RefreshCw size={13} className="animate-spin" aria-hidden /> : <ShieldCheck size={13} aria-hidden />}
              {approving ? t("cashbox.submitting") : t("cashbox.monthlyApproveConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function ApprovalBadge({ status, t }: { status: string; t: Translator }) {
  if (status === "approved") {
    return (
      <Badge variant="success" className="gap-1 rounded-full border-success-line px-2.5 py-1 text-[10px] font-black">
        <ShieldCheck size={11} aria-hidden /> {t("cashbox.monthlyApproved")}
      </Badge>
    );
  }
  if (status === "ready") {
    return (
      <Badge variant="warning" className="gap-1 rounded-full border-warning-line px-2.5 py-1 text-[10px] font-black">
        <Clock size={11} aria-hidden /> {t("cashbox.monthlyReady")}
      </Badge>
    );
  }
  if (status === "current") {
    return (
      <Badge variant="outline" className="gap-1 rounded-full border-line-subtle bg-raised px-2.5 py-1 text-[10px] font-black text-content-secondary">
        <Clock size={11} aria-hidden /> {t("cashbox.monthlyInProgress")}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="rounded-full border-line-subtle bg-raised px-2.5 py-1 text-[10px] font-black text-content-secondary">
      {t("cashbox.monthlyFuture")}
    </Badge>
  );
}

function EquationCell({
  icon: Icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: typeof Wallet;
  label: string;
  value: number;
  hint: string;
  tone?: "success" | "danger";
}) {
  return (
    <div className="min-w-0 border-b border-e border-line-subtle p-4 sm:p-5 lg:border-b-0">
      <div className="flex items-center gap-1.5 text-body-xs font-bold text-content-tertiary">
        <Icon size={13} aria-hidden className={tone === "success" ? "text-success-content" : tone === "danger" ? "text-danger-content" : "text-content-tertiary"} />
        <span className="truncate">{label}</span>
      </div>
      <p
        className={cn(
          "mt-2 truncate font-mono text-display-sm font-bold tabular-nums",
          tone === "success" ? "text-success-content" : tone === "danger" ? "text-danger-content" : "text-content",
        )}
        dir="ltr"
        title={formatCurrency(value)}
      >
        {formatCurrency(value)}
      </p>
      <p className="mt-1 truncate text-[10px] font-bold tabular-nums text-content-tertiary" title={hint}>{hint}</p>
    </div>
  );
}

function ApprovalPanel({
  status,
  report,
  official,
  approving,
  onApprove,
  t,
}: {
  status: string;
  report: CashboxMonthReport;
  official: CashboxMonthReport["closure"];
  approving: boolean;
  onApprove: () => void;
  t: Translator;
}) {
  if (status === "approved" && official) {
    return (
      <div className="flex flex-col justify-between gap-3 border-t border-line-subtle bg-success-bg p-4 text-success-content lg:border-s lg:border-t-0 lg:p-5">
        <div>
          <div className="flex items-center gap-2">
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl border border-success-line bg-raised/60">
              <ShieldCheck size={17} />
            </span>
            <div className="min-w-0">
              <p className="text-body-sm font-black">{t("cashbox.monthlyApproved")}</p>
              <p className="truncate text-body-xs font-bold text-success-content/85">{t("cashbox.monthlyApprovedHint")}</p>
            </div>
          </div>
          <dl className="mt-4 space-y-2 text-body-xs font-bold">
            <DetailRow label={t("cashbox.monthlyApprovedBy")} value={official.approved_by_name || "—"} />
            <DetailRow label={t("cashbox.monthlyApprovedAt")} value={formatDateTimeLocal(official.approved_at)} />
            <DetailRow label={t("cashbox.monthlyRemaining")} value={formatCurrency(official.closing_balance)} />
          </dl>
          {official.notes ? (
            <p className="mt-3 line-clamp-2 rounded-lg border border-success-line/60 bg-raised/50 p-2 text-body-xs font-bold text-content-secondary">
              {official.notes}
            </p>
          ) : null}
        </div>
        {report.has_variance ? (
          <p className="flex items-start gap-1.5 rounded-lg border border-warning-line bg-warning-bg p-2 text-body-xs font-black text-warning-content">
            <AlertTriangle size={11} aria-hidden className="mt-0.5 shrink-0" />
            {t("cashbox.monthlyVarianceShort", { amount: formatCurrency(report.variance?.closing_balance ?? 0) })}
          </p>
        ) : (
          <p className="text-body-xs font-bold text-success-content/85">{t("cashbox.monthlyNoVariance")}</p>
        )}
      </div>
    );
  }

  if (status === "ready" || report.can_approve) {
    return (
      <div className="flex flex-col justify-between gap-3 border-t border-line-subtle bg-warning-bg p-4 text-warning-content lg:border-s lg:border-t-0 lg:p-5">
        <div>
          <div className="flex items-center gap-2">
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl border border-warning-line bg-raised/60">
              <Lock size={16} />
            </span>
            <div className="min-w-0">
              <p className="text-body-sm font-black">{t("cashbox.monthlyReady")}</p>
              <p className="text-body-xs font-bold text-warning-content/85">{t("cashbox.monthlyReadyHint")}</p>
            </div>
          </div>
          <div className="mt-4 flex items-end justify-between gap-2 rounded-xl border border-warning-line/60 bg-raised/50 p-2.5">
            <span className="text-label-sm font-black uppercase tracking-widest text-content-secondary">{t("cashbox.monthlyRemaining")}</span>
            <span className="font-mono text-title-lg font-bold tabular-nums text-content">{formatCurrency(report.closing_balance)}</span>
          </div>
        </div>
        <Button type="button" variant="success" onClick={onApprove} disabled={approving} className="h-9 gap-1.5 rounded-xl text-body-xs">
          <ShieldCheck size={13} aria-hidden /> {t("cashbox.monthlyApprove")}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col justify-between gap-3 border-t border-line-subtle bg-raised p-4 lg:border-s lg:border-t-0 lg:p-5">
      <div>
        <div className="flex items-center gap-2">
          <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl border border-line-subtle bg-sunken text-content-secondary">
            {status === "future" ? <CalendarDays size={16} /> : <Clock size={16} />}
          </span>
          <div className="min-w-0">
            <p className="text-body-sm font-black text-content">
              {status === "future" ? t("cashbox.monthlyFuture") : t("cashbox.monthlyInProgress")}
            </p>
            <p className="text-body-xs font-bold text-content-secondary">
              {status === "future" ? t("cashbox.monthlyFutureHint") : t("cashbox.monthlyInProgressHint")}
            </p>
          </div>
        </div>
        <div className="mt-4 flex items-end justify-between gap-2 rounded-xl border border-line-subtle bg-sunken/60 p-2.5">
          <span className="text-label-sm font-black uppercase tracking-widest text-content-tertiary">{t("cashbox.monthlyRemaining")}</span>
          <span className="font-mono text-title-lg font-bold tabular-nums text-content">{formatCurrency(report.closing_balance)}</span>
        </div>
      </div>
      <p className="text-body-xs font-bold leading-relaxed text-content-tertiary">{t("cashbox.monthlyLockedHint")}</p>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-success-content/80">{label}</dt>
      <dd className="truncate font-black text-success-content">{value}</dd>
    </div>
  );
}

function SummaryCell({ label, value, tone, strong }: { label: string; value: string; tone?: "success" | "danger"; strong?: boolean }) {
  return (
    <div className="rounded-xl border border-line-subtle bg-sunken/60 p-2.5">
      <p className="text-label-sm font-black uppercase tracking-widest text-content-tertiary">{label}</p>
      <p
        className={cn(
          "mt-0.5 truncate font-mono text-body-sm font-bold tabular-nums",
          tone === "success" ? "text-success-content" : tone === "danger" ? "text-danger-content" : "text-content",
          strong && "text-title-sm",
        )}
        dir="ltr"
      >
        {value}
      </p>
    </div>
  );
}

function TypeList({
  title,
  rows,
  total,
  tone,
  t,
}: {
  title: string;
  rows: CashboxMonthTypeRow[];
  total: number;
  tone: "success" | "danger";
  t: Translator;
}) {
  return (
    <div className="min-w-0">
      <p className={cn("mb-2 text-label-sm font-black uppercase tracking-wider", tone === "success" ? "text-success-content" : "text-danger-content")}>
        {title}
      </p>
      {rows.length ? (
        <ul className="custom-scrollbar max-h-[140px] space-y-1.5 overflow-y-auto pe-1">
          {rows.slice(0, 6).map((row, index) => {
            const pct = total > 0 ? (row.value / total) * 100 : 0;
            return (
              <li key={row.type} className="relative min-w-0 border-b border-line-subtle pb-1.5 last:border-b-0" title={`${getTypeLabel(row.type, t)} · ${formatCurrency(row.value)}`}>
                <span
                  aria-hidden
                  className={cn("absolute bottom-0 h-0.5 rounded-full opacity-70", tone === "success" ? "bg-success" : "bg-danger")}
                  style={{ width: `${Math.max(2, pct)}%`, backgroundColor: getTypeColor(row.type, index + (tone === "danger" ? 4 : 0)) }}
                />
                <span className="flex min-w-0 items-center justify-between gap-1.5">
                  <span className="min-w-0 truncate text-body-xs font-bold text-content">{getTypeLabel(row.type, t)}</span>
                  <span className="shrink-0 font-mono text-[9px] font-bold tabular-nums text-content-secondary" dir="ltr">
                    {formatCurrency(row.value)}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="py-4 text-center text-body-xs font-bold text-content-tertiary">{t("cashbox.monthlyEmpty")}</p>
      )}
    </div>
  );
}

function MethodList({
  title,
  rows,
  total,
  t,
}: {
  title: string;
  rows: CashboxMonthMethodRow[];
  total: number;
  t: Translator;
}) {
  return (
    <div className="min-w-0">
      <p className="mb-2 text-label-sm font-black uppercase tracking-wider text-content-tertiary">{title}</p>
      {rows.length ? (
        <ul className="space-y-2">
          {rows.slice(0, 5).map((row) => {
            const pct = total > 0 ? (row.value / total) * 100 : 0;
            return (
              <li key={row.method} className="min-w-0 border-b border-line-subtle pb-1.5 last:border-b-0">
                <span className="flex min-w-0 items-center justify-between gap-1.5">
                  <span className="min-w-0 truncate text-body-xs font-bold text-content">{getPaymentLabel(row.method, t)}</span>
                  <span className="shrink-0 font-mono text-[9px] font-bold tabular-nums text-content-secondary">{Math.round(pct)}%</span>
                </span>
                <span aria-hidden className="mt-1 block h-0.5 rounded-full bg-accent-500/70" style={{ width: `${Math.max(2, pct)}%` }} />
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="py-4 text-center text-body-xs font-bold text-content-tertiary">{t("cashbox.monthlyEmpty")}</p>
      )}
    </div>
  );
}

function DailyBars({
  days,
  language,
  t,
}: {
  days: CashboxMonthDay[];
  language: string;
  t: Translator;
}) {
  const peak = Math.max(1, ...days.map((day) => Math.max(day.in, day.out)));
  return (
    <div>
      <div className="custom-scrollbar overflow-x-auto">
        <div
          role="img"
          aria-label={t("cashbox.monthlyDailyFlowHint")}
          className="flex min-w-[540px] gap-[3px]"
        >
          {days.map((day) => {
            const inHeight = day.in > 0 ? Math.max(2, (day.in / peak) * 100) : 0;
            const outHeight = day.out > 0 ? Math.max(2, (day.out / peak) * 100) : 0;
            const dayLabel = `${day.day} ${weekdayLabel(day.date, language)}`;
            return (
              <div
                key={day.date}
                className="flex h-[96px] flex-1 flex-col justify-center gap-[2px]"
                title={`${dayLabel} · ${t("cashbox.tabIn")}: ${formatCurrency(day.in)} · ${t("cashbox.tabOut")}: ${formatCurrency(day.out)}`}
              >
                <div className="flex h-11 items-end">
                  <span aria-hidden className="w-full max-w-[10px] rounded-t-sm bg-success/80" style={{ height: `${inHeight}%` }} />
                </div>
                <div className="h-px bg-line" />
                <div className="flex h-11 items-start">
                  <span aria-hidden className="w-full max-w-[10px] rounded-b-sm bg-danger/75" style={{ height: `${outHeight}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-line-subtle pt-2 text-body-xs font-bold tabular-nums text-content-tertiary">
        <span>{days[0]?.day ?? 1}</span>
        <span>
          {t("cashbox.monthlyNetShort")}:{" "}
          <b className={cn("font-mono text-content", days.reduce((sum, d) => sum + d.net, 0) < 0 && "text-danger-content")} dir="ltr">
            {formatCurrency(days.reduce((sum, d) => sum + d.net, 0))}
          </b>
        </span>
        <span>{days[days.length - 1]?.day ?? 31}</span>
      </div>
    </div>
  );
}

function MonthlySkeleton() {
  return (
    <div className="space-y-5 p-5 sm:p-6" role="status" aria-busy="true">
      <div className="h-44 animate-pulse rounded-2xl border border-line-subtle bg-sunken" />
      <div className="grid gap-4 xl:grid-cols-5">
        <div className="h-48 animate-pulse rounded-2xl border border-line-subtle bg-sunken xl:col-span-3" />
        <div className="grid gap-4 xl:col-span-2">
          <div className="h-32 animate-pulse rounded-2xl border border-line-subtle bg-sunken" />
          <div className="h-32 animate-pulse rounded-2xl border border-line-subtle bg-sunken" />
        </div>
      </div>
    </div>
  );
}

function buildMonthlySheet({
  report,
  official,
  monthLabel,
  locale,
  isRtl,
  t,
}: {
  report: CashboxMonthReport;
  official: CashboxMonthReport["closure"];
  monthLabel: string;
  locale: string;
  isRtl: boolean;
  t: Translator;
}): string {
  const snapshot = official?.snapshot ?? null;
  const inValue = official?.total_in ?? report.total_in;
  const outValue = official?.total_out ?? report.total_out;
  const opening = official?.opening_balance ?? report.opening_balance;
  const remaining = official?.closing_balance ?? report.closing_balance;
  const count = official?.transaction_count ?? report.transaction_count;
  const breakdownIn = snapshot?.breakdown_in ?? report.breakdown_in;
  const breakdownOut = snapshot?.breakdown_out ?? report.breakdown_out;
  const methodIn = snapshot?.by_method_in ?? report.by_method_in;
  const methodOut = snapshot?.by_method_out ?? report.by_method_out;
  const approved = Boolean(official);
  const printedAt = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date());

  const stat = (label: string, value: string) =>
    `<div class="stat"><div class="stat-label">${escapeHtml(label)}</div><div class="stat-value">${escapeHtml(value)}</div></div>`;

  const rows = (list: Array<{ label: string; value: number; count: number }>) =>
    list
      .map(
        (row) =>
          `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml(printQty(row.count))}</td><td>${escapeHtml(printMoney(row.value))}</td></tr>`,
      )
      .join("");

  const body = `
<div class="stats">
  ${stat(t("cashbox.monthlyOpening"), printMoney(opening))}
  ${stat(t("cashbox.monthlyIn"), printMoney(inValue))}
  ${stat(t("cashbox.monthlyOut"), printMoney(outValue))}
  ${stat(t("cashbox.monthlyRemaining"), printMoney(remaining))}
</div>
<p><b>${escapeHtml(t("cashbox.monthlyMovements", { count }))}</b> · ${
    approved ? escapeHtml(t("cashbox.monthlyApproved")) : escapeHtml(t("cashbox.monthlyNotApproved"))
  }</p>
<h2>${escapeHtml(t("cashbox.distribution"))}</h2>
<table><thead><tr><th>${escapeHtml(t("cashbox.typeLabel"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead>
<tbody>${rows(breakdownIn.map((row) => ({ label: getTypeLabel(row.type, t), value: row.value, count: row.count })))}</tbody>
<tfoot><tr><td>${escapeHtml(t("cashbox.tabIn"))}</td><td></td><td>${escapeHtml(printMoney(inValue))}</td></tr></tfoot></table>
<table><thead><tr><th>${escapeHtml(t("cashbox.typeLabel"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead>
<tbody>${rows(breakdownOut.map((row) => ({ label: getTypeLabel(row.type, t), value: row.value, count: row.count })))}</tbody>
<tfoot><tr><td>${escapeHtml(t("cashbox.tabOut"))}</td><td></td><td>${escapeHtml(printMoney(outValue))}</td></tr></tfoot></table>
<h2>${escapeHtml(t("cashbox.distributionMethods"))}</h2>
<table><thead><tr><th>${escapeHtml(t("cashbox.tabIn"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead>
<tbody>${rows(methodIn.map((row) => ({ label: getPaymentLabel(row.method, t), value: row.value, count: row.count })))}</tbody></table>
<table><thead><tr><th>${escapeHtml(t("cashbox.tabOut"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead>
<tbody>${rows(methodOut.map((row) => ({ label: getPaymentLabel(row.method, t), value: row.value, count: row.count })))}</tbody></table>
${
  official?.notes ? `<p><b>${escapeHtml(t("cashbox.notes"))}:</b> ${escapeHtml(official.notes)}</p>` : ""
}
${
  official
    ? `<p><b>${escapeHtml(t("cashbox.monthlyApprovedBy"))}:</b> ${escapeHtml(official.approved_by_name || "—")} · ${escapeHtml(
        formatDateTimeLocal(official.approved_at),
      )}</p>`
    : ""
}
<div class="sig">
  <div class="sig-block"><div class="sig-line">${escapeHtml(t("cashbox.monthlySignatureOwner"))}</div></div>
  <div class="sig-block"><div class="sig-line">${escapeHtml(t("cashbox.monthlySignatureAccountant"))}</div></div>
</div>`;

  return buildA4Sheet({
    title: `${t("cashbox.monthlyPrintTitle")} — ${monthLabel}`,
    meta: `${monthLabel} · ${report.start_date} — ${report.end_date} · ${printedAt}`,
    body,
    locale,
    direction: isRtl ? "rtl" : "ltr",
    footer: t("cashbox.monthlyPrintFooter"),
  });
}

export default CashboxMonthlyReport;
