import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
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
  onViewTransactions: (start: string) => void;
  onRetry: () => void;
}

type Translator = (key: string, options?: Record<string, unknown>) => string;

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
  const [sheetLifted, setSheetLifted] = useState(true);

  const monthLabel = formatMonthLabel(selected.year, selected.month, i18n.language);
  const monthOptions = useMemo(() => {
    const unique = new Map<string, SelectedMonth>();
    months.forEach((row) => unique.set(monthKey(row.year, row.month), { year: row.year, month: row.month }));
    unique.set(selectedKey, selected);
    return [...unique.values()].sort((a, b) => b.year - a.year || b.month - a.month);
  }, [months, selected, selectedKey]);
  const railYears = useMemo(() => {
    const years = new Set(months.map((row) => row.year));
    years.add(selected.year);
    return [...years].sort((a, b) => b - a);
  }, [months, selected.year]);
  const [railYear, setRailYear] = useState(selected.year);
  useEffect(() => {
    setRailYear(selected.year);
  }, [selected.year]);
  const railMonths = useMemo(
    () => monthOptions.filter((option) => option.year === railYear),
    [monthOptions, railYear],
  );

  const OlderIcon = isRtl ? ChevronRight : ChevronLeft;
  const NewerIcon = isRtl ? ChevronLeft : ChevronRight;

  const official = report?.approved && report.closure ? report.closure : null;
  const snapshot = official?.snapshot ?? null;
  const live = {
    opening: report?.opening_balance ?? 0,
    in: report?.total_in ?? 0,
    out: report?.total_out ?? 0,
    remaining: report?.closing_balance ?? 0,
    count: report?.transaction_count ?? 0,
  };
  const approved = {
    opening: official?.opening_balance ?? live.opening,
    in: official?.total_in ?? live.in,
    out: official?.total_out ?? live.out,
    remaining: official?.closing_balance ?? live.remaining,
    count: official?.transaction_count ?? live.count,
  };
  const display = official ? approved : live;
  const breakdownIn = snapshot?.breakdown_in ?? report?.breakdown_in ?? [];
  const breakdownOut = snapshot?.breakdown_out ?? report?.breakdown_out ?? [];
  const methodIn = snapshot?.by_method_in ?? report?.by_method_in ?? [];
  const methodOut = snapshot?.by_method_out ?? report?.by_method_out ?? [];
  const days = snapshot?.days ?? report?.days ?? [];
  const hasMovements = display.count > 0;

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
      className="overflow-hidden rounded-2xl border border-line bg-raised shadow-soft"
    >
      <header className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-black uppercase tracking-[0.18em] text-content-tertiary">
            {t("cashbox.monthlySubtitle")}
          </p>
          <h2 className="mt-1 font-display text-title-lg font-bold text-content sm:text-display-sm">
            {t("cashbox.monthlyTitle")}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-line bg-sunken/40 p-1">
            <Button type="button" variant="ghost" size="icon" onClick={onOlder} disabled={!canGoOlder || loading} className="h-10 w-10 rounded-lg" aria-label={t("cashbox.monthlyOlder")}>
              <OlderIcon size={15} aria-hidden />
            </Button>
            <span className="min-w-[9rem] px-2 text-center text-body-sm font-bold text-content" dir="ltr">
              {monthLabel}
            </span>
            <Button type="button" variant="ghost" size="icon" onClick={onNewer} disabled={!canGoNewer || loading} className="h-10 w-10 rounded-lg" aria-label={t("cashbox.monthlyNewer")}>
              <NewerIcon size={15} aria-hidden />
            </Button>
          </div>

          <StatusBadge status={status} t={t} />

          <Button type="button" variant="outline" size="sm" onClick={() => report && onViewTransactions(report.start_date)} disabled={!report} className="h-10 gap-1.5 rounded-xl px-3 text-body-xs">
            <ListFilter size={14} aria-hidden /> {t("cashbox.monthlyViewLedger")}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={handlePrint} disabled={!report} className="h-10 gap-1.5 rounded-xl px-3 text-body-xs" aria-label={t("cashbox.monthlyPrint")}>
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
        <div className="grid gap-0 xl:grid-cols-[minmax(0,1fr)_13rem]">
          <div className="min-w-0 p-4 sm:p-5">
            {/* Statement figures on a neutral ramp baseline */}
            <div className="cb-ramp grid grid-cols-2 overflow-hidden rounded-xl border border-line lg:grid-cols-4">
              <FigureCell icon={Landmark} label={t("cashbox.monthlyOpening")} value={display.opening} hint={t("cashbox.monthlyMovements", { count: display.count })} ramp="var(--cb-r1)" />
              <FigureCell icon={ArrowUpCircle} label={t("cashbox.monthlyIn")} value={display.in} hint={t("cashbox.tabIn")} tone="success" ramp="var(--cb-r2)" />
              <FigureCell icon={ArrowDownCircle} label={t("cashbox.monthlyOut")} value={display.out} hint={t("cashbox.tabOut")} tone="danger" ramp="var(--cb-r3)" />
              <FigureCell icon={Wallet} label={t("cashbox.monthlyRemaining")} value={display.remaining} hint={t("cashbox.zoneClosing")} tone="accent" ramp="var(--cb-r4)" closing />
            </div>

            {/* Comparison: live figures with translucent approved sheet */}
            <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
              <div className="min-w-0 rounded-xl border border-line bg-sunken/20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-body-sm font-black text-content">{t("cashbox.approvedVsLive")}</h3>
                    <p className="mt-0.5 text-[11px] font-bold text-content-secondary">{t("cashbox.sheetLiftHint")}</p>
                  </div>
                  {official ? (
                    <Button
                      type="button"
                      variant={sheetLifted ? "secondary" : "outline"}
                      size="sm"
                      className="h-8 rounded-lg px-2.5 text-[11px] font-bold"
                      onClick={() => setSheetLifted((v) => !v)}
                      aria-pressed={sheetLifted}
                    >
                      <ShieldCheck size={12} aria-hidden className="me-1" />
                      {t("cashbox.compareApproved")}
                    </Button>
                  ) : null}
                </div>

                <div className={cn("relative mt-4 min-h-[12rem]", official && sheetLifted && "pb-28 sm:pb-0")}>
                  <ComparisonGrid label={t("cashbox.liveFigures")} values={live} t={t} muted={Boolean(official && sheetLifted)} />
                  {official && sheetLifted ? (
                    <div className="cb-sheet absolute inset-x-2 top-2 rounded-xl p-3 sm:inset-x-3 sm:top-3">
                      <div className="relative">
                        <div className="mb-2 flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.14em] text-content-accent">
                          <ShieldCheck size={12} aria-hidden />
                          {t("cashbox.approvedFigures")}
                        </div>
                        <ComparisonGrid label={t("cashbox.approvedFigures")} values={approved} t={t} compact />
                      </div>
                    </div>
                  ) : null}
                </div>

                {report.has_variance ? (
                  <div className={cn("mt-4 flex items-start gap-2 rounded-xl border border-warning-line p-3 text-warning-content", "cb-variance")}>
                    <AlertTriangle size={14} aria-hidden className="mt-0.5 shrink-0" />
                    <div className="min-w-0 text-body-xs font-bold leading-relaxed">
                      <p className="font-black">{t("cashbox.monthlyVarianceTitle")}</p>
                      <p className="mt-0.5 text-warning-content/90">{t("cashbox.monthlyVarianceHint")}</p>
                      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums" dir="ltr">
                        {report.variance?.total_in ? <span>{t("cashbox.varianceIn")} {formatCurrency(report.variance.total_in)}</span> : null}
                        {report.variance?.total_out ? <span>{t("cashbox.varianceOut")} {formatCurrency(report.variance.total_out)}</span> : null}
                        {report.variance?.closing_balance ? <span>{t("cashbox.varianceClosing")} {formatCurrency(report.variance.closing_balance)}</span> : null}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              <ApprovalPanel
                status={status}
                report={report}
                official={official}
                approving={approving}
                onApprove={() => setApproveOpen(true)}
                t={t}
              />
            </div>

            {/* Daily swatch strip */}
            <div className="mt-4 rounded-xl border border-line bg-raised p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-body-sm font-black text-content">{t("cashbox.dailySwatch")}</h3>
                  <p className="mt-0.5 text-[11px] font-bold text-content-secondary">{t("cashbox.monthlyDailyFlowHint")}</p>
                </div>
                <div className="flex items-center gap-3 text-[10px] font-bold text-content-secondary">
                  <span className="inline-flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-[2px] cb-swatch-in" />{t("cashbox.tabIn")}</span>
                  <span className="inline-flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-[2px] cb-swatch-out" />{t("cashbox.tabOut")}</span>
                </div>
              </div>
              <div className="mt-3">
                {hasMovements ? <DailyBars days={days} language={i18n.language} t={t} /> : <EmptyInline t={t} />}
              </div>
            </div>

            {/* Type & method legends */}
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <LegendTable title={t("cashbox.typeLegend")} hint={t("cashbox.monthlyTypesHint")} inRows={breakdownIn} outRows={breakdownOut} inTotal={display.in} outTotal={display.out} t={t} kind="type" />
              <LegendTable title={t("cashbox.methodLegend")} hint={t("cashbox.monthlyMethodsHint")} inRows={methodIn} outRows={methodOut} inTotal={display.in} outTotal={display.out} t={t} kind="method" />
            </div>
          </div>

          {/* Shade rail */}
          <aside className="border-t border-line p-4 xl:border-s xl:border-t-0 sm:p-5" aria-label={t("cashbox.monthShadeRail")}>
            <p className="mb-3 text-[11px] font-black uppercase tracking-[0.18em] text-content-tertiary">{t("cashbox.monthShadeRail")}</p>
            <div className="mb-2 flex flex-wrap gap-1" role="group" aria-label={t("cashbox.monthShadeRail")}>
              {railYears.map((year) => (
                <button
                  key={year}
                  type="button"
                  aria-pressed={railYear === year}
                  onClick={() => setRailYear(year)}
                  className={cn(
                    "h-8 rounded-lg border px-2.5 text-[11px] font-black tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/50",
                    railYear === year
                      ? "border-accent-500/40 bg-accent-subtle text-content-accent"
                      : "border-line bg-raised text-content-secondary hover:text-content",
                  )}
                >
                  {year}
                </button>
              ))}
            </div>
            <div
              className="cb-shade-rail max-h-[28rem] overflow-auto pe-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/50"
              tabIndex={0}
              role="region"
              aria-label={t("cashbox.monthShadeRailRegion")}
            >
              {railMonths.map((option) => {
                const key = monthKey(option.year, option.month);
                const row = months.find((m) => monthKey(m.year, m.month) === key);
                const active = key === selectedKey;
                return (
                  <button
                    key={key}
                    type="button"
                    className="cb-shade-step rounded-lg"
                    aria-current={active ? "true" : undefined}
                    data-approved={row?.approved ? "true" : "false"}
                    onClick={() => onSelectMonth(option)}
                  >
                    <span className="min-w-0 truncate">{formatMonthLabel(option.year, option.month, i18n.language)}</span>
                    <span className="cb-shade-dot" aria-hidden />
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      ) : null}

      <Dialog open={approveOpen} onOpenChange={(open) => { setApproveOpen(open); if (!open) setNotes(""); }}>
        <DialogContent className="max-w-md overflow-hidden rounded-2xl bg-raised p-0">
          <div aria-hidden className="h-1 w-full bg-accent-600" />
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
              <SummaryCell label={t("cashbox.monthlyOpening")} value={formatCurrency(display.opening)} />
              <SummaryCell label={t("cashbox.monthlyRemaining")} value={formatCurrency(display.remaining)} strong />
              <SummaryCell label={t("cashbox.tabIn")} value={formatCurrency(display.in)} tone="success" />
              <SummaryCell label={t("cashbox.tabOut")} value={formatCurrency(display.out)} tone="danger" />
            </div>
            <div className="flex items-start gap-2 rounded-xl border border-line bg-sunken/60 p-2.5 text-body-xs font-bold leading-relaxed text-content-secondary">
              <ShieldCheck size={13} aria-hidden className="mt-0.5 shrink-0 text-content-accent" />
              <span>{t("cashbox.monthlyApproveNote")}</span>
            </div>
            <div>
              <label htmlFor="cashbox-approve-notes" className="mb-1 block text-label-sm font-black text-content-tertiary">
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
            <Button type="button" variant="outline" onClick={() => setApproveOpen(false)} className="h-11 flex-1 rounded-xl text-body-xs">
              {t("cashbox.cancel")}
            </Button>
            <Button type="button" variant="success" onClick={() => void handleApprove()} disabled={approving} className="h-11 flex-1 gap-1.5 rounded-xl bg-success-content text-[12px] text-content-inverse">
              {approving ? <RefreshCw size={13} className="animate-spin" aria-hidden /> : <ShieldCheck size={13} aria-hidden />}
              {approving ? t("cashbox.submitting") : t("cashbox.monthlyApproveConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function StatusBadge({ status, t }: { status: string; t: Translator }) {
  if (status === "approved") return <Badge variant="success" className="gap-1 rounded-full border-success-line px-2.5 py-1 text-[10px] font-black"><ShieldCheck size={11} aria-hidden />{t("cashbox.monthlyApproved")}</Badge>;
  if (status === "ready") return <Badge variant="warning" className="gap-1 rounded-full border-warning-line px-2.5 py-1 text-[10px] font-black text-warning-content"><Lock size={11} aria-hidden />{t("cashbox.monthlyReady")}</Badge>;
  if (status === "current") return <Badge variant="outline" className="gap-1 rounded-full border-line bg-raised px-2.5 py-1 text-[10px] font-black text-content-secondary"><CalendarDays size={11} aria-hidden />{t("cashbox.monthlyInProgress")}</Badge>;
  return <Badge variant="outline" className="rounded-full border-line bg-raised px-2.5 py-1 text-[10px] font-black text-content-secondary">{t("cashbox.monthlyFuture")}</Badge>;
}

function FigureCell({ icon: Icon, label, value, hint, tone, ramp, closing }: { icon: typeof Wallet; label: string; value: number; hint: string; tone?: "success" | "danger" | "accent"; ramp: string; closing?: boolean }) {
  return (
    <div className={cn("min-w-0 border-b border-e border-line p-4 lg:border-b-0", closing && "lg:border-e-0")} style={{ backgroundColor: ramp }}>
      <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.14em] text-content-secondary">
        <Icon size={12} aria-hidden className={cn("shrink-0", tone === "success" ? "text-success-content" : tone === "danger" ? "text-danger-content" : tone === "accent" ? "text-content-accent" : "text-content-tertiary")} />
        <span className="min-w-0 break-words">{label}</span>
      </div>
      <p className={cn("cb-money mt-2 break-words font-mono text-lg font-bold tabular-nums sm:text-xl", tone === "success" ? "text-success-content" : tone === "danger" ? "text-danger-content" : "text-content")} dir="ltr">
        {formatCurrency(value)}
      </p>
      <p className="mt-1 break-words text-[10px] font-bold text-content-secondary">{hint}</p>
    </div>
  );
}

function ComparisonGrid({ label, values, t, muted, compact }: { label: string; values: { opening: number; in: number; out: number; remaining: number; count: number }; t: Translator; muted?: boolean; compact?: boolean }) {
  const rows = [
    { k: "cashbox.monthlyOpening", v: values.opening },
    { k: "cashbox.tabIn", v: values.in, tone: "success" as const },
    { k: "cashbox.tabOut", v: values.out, tone: "danger" as const },
    { k: "cashbox.monthlyRemaining", v: values.remaining, strong: true },
  ];
  return (
    <div role="group" aria-label={label} className={cn(muted && "opacity-75")}>
      <div className={cn("grid gap-2", compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4")}>
        {rows.map((r) => (
          <div key={r.k} className={cn("rounded-lg border border-line bg-raised/70 px-3 py-2", compact && "py-1.5")}>
            <p className="text-[10px] font-black uppercase tracking-[0.12em] text-content-tertiary">{t(r.k)}</p>
            <p className={cn("cb-money mt-1 break-words font-mono text-sm font-bold tabular-nums", r.tone === "success" ? "text-success-content" : r.tone === "danger" ? "text-danger-content" : "text-content", r.strong && "text-base")} dir="ltr">
              {formatCurrency(r.v)}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] font-bold text-content-tertiary">{t("cashbox.monthlyMovements", { count: values.count })}</p>
    </div>
  );
}

function ApprovalPanel({ status, report, official, approving, onApprove, t }: { status: string; report: CashboxMonthReport; official: CashboxMonthReport["closure"]; approving: boolean; onApprove: () => void; t: Translator }) {
  if (status === "approved" && official) {
    return (
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-success-line bg-success-bg p-4 text-success-content">
        <div>
          <div className="flex items-center gap-2">
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl border border-success-line bg-raised/60"><ShieldCheck size={16} /></span>
            <div className="min-w-0">
              <p className="text-body-sm font-black">{t("cashbox.monthlyApproved")}</p>
              <p className="text-[11px] font-bold text-success-content/85">{t("cashbox.monthlyApprovedHint")}</p>
            </div>
          </div>
          <dl className="mt-4 space-y-2 text-body-xs font-bold">
            <div className="flex justify-between gap-2"><dt className="text-success-content/80">{t("cashbox.monthlyApprovedBy")}</dt><dd className="truncate font-black">{official.approved_by_name || "—"}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-success-content/80">{t("cashbox.monthlyApprovedAt")}</dt><dd className="truncate font-black">{formatDateTimeLocal(official.approved_at)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-success-content/80">{t("cashbox.monthlyRemaining")}</dt><dd className="font-mono tabular-nums font-black" dir="ltr">{formatCurrency(official.closing_balance)}</dd></div>
          </dl>
          {official.notes ? <p className="mt-3 line-clamp-3 rounded-lg border border-success-line/60 bg-raised/50 p-2 text-body-xs font-bold text-content-secondary">{official.notes}</p> : null}
        </div>
        {report.has_variance ? (
          <p className="flex items-start gap-1.5 rounded-lg border border-warning-line bg-warning-bg p-2 text-[11px] font-black text-warning-content">
            <AlertTriangle size={11} aria-hidden className="mt-0.5 shrink-0" />
            {t("cashbox.monthlyVarianceShort", { amount: formatCurrency(report.variance?.closing_balance ?? 0) })}
          </p>
        ) : <p className="text-[11px] font-bold text-success-content/85">{t("cashbox.monthlyNoVariance")}</p>}
      </div>
    );
  }

  if (status === "ready" || report.can_approve) {
    return (
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-warning-line bg-warning-bg p-4 text-warning-content">
        <div>
          <div className="flex items-center gap-2">
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl border border-warning-line bg-raised/60"><Lock size={16} /></span>
            <div>
              <p className="text-body-sm font-black">{t("cashbox.monthlyReady")}</p>
              <p className="text-[11px] font-bold text-warning-content/85">{t("cashbox.monthlyReadyHint")}</p>
            </div>
          </div>
          <div className="mt-4 flex items-end justify-between gap-2 rounded-xl border border-warning-line/60 bg-raised/50 p-2.5">
            <span className="text-[10px] font-black uppercase tracking-[0.12em] text-content-secondary">{t("cashbox.monthlyRemaining")}</span>
            <span className="cb-money min-w-0 break-words text-end font-mono text-title-sm font-bold tabular-nums text-content" dir="ltr">{formatCurrency(report.closing_balance)}</span>
          </div>
        </div>
        <Button type="button" variant="success" onClick={onApprove} disabled={approving} className="h-11 gap-1.5 rounded-xl bg-success-content text-[12px] text-content-inverse">
          <ShieldCheck size={13} aria-hidden /> {t("cashbox.monthlyApprove")}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-sunken/30 p-4">
      <div>
        <div className="flex items-center gap-2">
          <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-raised text-content-secondary">{status === "future" ? <CalendarDays size={16} /> : <CalendarDays size={16} />}</span>
          <div>
            <p className="text-body-sm font-black text-content">{status === "future" ? t("cashbox.monthlyFuture") : t("cashbox.monthlyInProgress")}</p>
            <p className="text-[11px] font-bold text-content-secondary">{status === "future" ? t("cashbox.monthlyFutureHint") : t("cashbox.monthlyInProgressHint")}</p>
          </div>
        </div>
        <div className="mt-4 flex items-end justify-between gap-2 rounded-xl border border-line bg-raised p-2.5">
          <span className="text-[10px] font-black uppercase tracking-[0.12em] text-content-tertiary">{t("cashbox.monthlyRemaining")}</span>
          <span className="font-mono text-title-sm font-bold tabular-nums text-content" dir="ltr">{formatCurrency(report.closing_balance)}</span>
        </div>
      </div>
      <p className="text-[11px] font-bold leading-relaxed text-content-tertiary">{t("cashbox.monthlyLockedHint")}</p>
    </div>
  );
}

function SummaryCell({ label, value, tone, strong }: { label: string; value: string; tone?: "success" | "danger"; strong?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-sunken/60 p-2.5">
      <p className="text-[10px] font-black uppercase tracking-[0.12em] text-content-tertiary">{label}</p>
      <p className={cn("cb-money mt-0.5 break-words font-mono text-body-sm font-bold tabular-nums", tone === "success" ? "text-success-content" : tone === "danger" ? "text-danger-content" : "text-content", strong && "text-title-sm")} dir="ltr">{value}</p>
    </div>
  );
}

function DailyBars({ days, language, t }: { days: CashboxMonthDay[]; language: string; t: Translator }) {
  const peak = Math.max(1, ...days.map((d) => Math.max(d.in, d.out)));
  return (
    <div>
      <div
        className="custom-scrollbar overflow-x-auto pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/50"
        tabIndex={0}
        role="region"
        aria-label={t("cashbox.dailySwatchRegion")}
      >
        <div role="img" aria-label={t("cashbox.monthlyDailyFlowHint")} className="flex min-w-[34rem] gap-[3px]">
          {days.map((day) => {
            const inH = day.in > 0 ? Math.max(2, (day.in / peak) * 100) : 0;
            const outH = day.out > 0 ? Math.max(2, (day.out / peak) * 100) : 0;
            return (
              <div key={day.date} className="flex h-[7rem] flex-1 flex-col justify-center gap-[2px]" title={`${day.day} ${weekdayLabel(day.date, language)} · ${t("cashbox.tabIn")}: ${formatCurrency(day.in)} · ${t("cashbox.tabOut")}: ${formatCurrency(day.out)}`}>
                <div className="flex h-12 items-end"><span aria-hidden className="w-full max-w-[10px] rounded-t-[2px] cb-swatch-in" style={{ height: `${inH}%` }} /></div>
                <div className="h-px bg-line" />
                <div className="flex h-12 items-start"><span aria-hidden className="w-full max-w-[10px] rounded-b-[2px] cb-swatch-out" style={{ height: `${outH}%` }} /></div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-[11px] font-bold tabular-nums text-content-tertiary">
        <span>{days[0]?.day ?? 1}</span>
        <span>{t("cashbox.monthlyNetShort")}: <b className={cn("cb-money font-mono text-content", days.reduce((s, d) => s + d.net, 0) < 0 && "text-danger-content")} dir="ltr">{formatCurrency(days.reduce((s, d) => s + d.net, 0))}</b></span>
        <span>{days[days.length - 1]?.day ?? 31}</span>
      </div>
      <details className="group mt-3 rounded-lg border border-line bg-sunken/30">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-body-xs font-black text-content-secondary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/50">
          {t("cashbox.dailyValues")}
          <span aria-hidden className="text-content-tertiary transition-transform group-open:rotate-180">⌄</span>
        </summary>
        <div className="custom-scrollbar overflow-x-auto border-t border-line">
          <table className="w-full min-w-[30rem] text-start text-[11px] tabular-nums">
            <thead className="text-content-tertiary">
              <tr>
                <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.date")}</th>
                <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.tabIn")}</th>
                <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.tabOut")}</th>
                <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.monthlyNetShort")}</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.date} className="border-t border-line/70">
                  <th scope="row" className="whitespace-nowrap px-3 py-2 text-start font-bold text-content-secondary">{day.date}</th>
                  <td className="cb-money px-3 py-2 text-success-content" dir="ltr">{formatCurrency(day.in)}</td>
                  <td className="cb-money px-3 py-2 text-danger-content" dir="ltr">{formatCurrency(day.out)}</td>
                  <td className={cn("cb-money px-3 py-2 font-bold", day.net < 0 ? "text-danger-content" : "text-content")} dir="ltr">{formatCurrency(day.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function LegendTable({
  title, hint, inRows, outRows, inTotal, outTotal, t, kind,
}: {
  title: string; hint: string;
  inRows: Array<CashboxMonthTypeRow | CashboxMonthMethodRow>;
  outRows: Array<CashboxMonthTypeRow | CashboxMonthMethodRow>;
  inTotal: number; outTotal: number; t: Translator; kind: "type" | "method";
}) {
  const labelFor = (row: CashboxMonthTypeRow | CashboxMonthMethodRow) =>
    kind === "type" ? getTypeLabel((row as CashboxMonthTypeRow).type, t) : getPaymentLabel((row as CashboxMonthMethodRow).method, t);
  const keyFor = (row: CashboxMonthTypeRow | CashboxMonthMethodRow) =>
    kind === "type" ? (row as CashboxMonthTypeRow).type : (row as CashboxMonthMethodRow).method;

  const renderRows = (rows: typeof inRows, total: number, tone: "success" | "danger") => {
    // Beyond the top 5, fold the tail into one explicit "Other" row instead
    // of silently dropping it — the percentages must still add up to 100%.
    const visible = rows.slice(0, 5);
    const tail = rows.slice(5);
    const displayRows: Array<{ key: string; label: string; value: number; count: number; color?: string }> = [
      ...visible.map((row, i) => ({
        key: keyFor(row),
        label: labelFor(row),
        value: row.value,
        count: row.count,
        color: kind === "type" ? getTypeColor((row as CashboxMonthTypeRow).type, i + (tone === "danger" ? 4 : 0)) : undefined,
      })),
      ...(tail.length
        ? [{
            key: "__other",
            label: t("cashbox.otherTypes"),
            value: tail.reduce((sum, row) => sum + row.value, 0),
            count: tail.reduce((sum, row) => sum + row.count, 0),
          }]
        : []),
    ];
    return rows.length ? (
      <ul className="space-y-1.5">
        {displayRows.map((row) => {
          const pct = total > 0 ? (row.value / total) * 100 : 0;
          const color = row.color;
          return (
            <li key={row.key} className="min-w-0">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                <span className="min-w-0 truncate text-content">{row.label}</span>
                <span className="cb-money min-w-0 break-words text-end font-mono tabular-nums text-content-secondary" dir="ltr">{formatCurrency(row.value)}</span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-sunken" aria-hidden>
                <div className={cn("h-full rounded-full", !color && (tone === "success" ? "bg-success" : "bg-danger"))} style={{ width: `${Math.max(pct > 0 ? 2 : 0, pct)}%`, backgroundColor: color }} />
              </div>
            </li>
          );
        })}
      </ul>
    ) : <p className="py-3 text-center text-[11px] font-bold text-content-tertiary">{t("cashbox.monthlyEmpty")}</p>;
  };

  return (
    <div className="rounded-xl border border-line bg-raised p-4">
      <h3 className="text-body-sm font-black text-content">{title}</h3>
      <p className="mt-0.5 text-[11px] font-bold text-content-secondary">{hint}</p>
      <div className="mt-3 grid grid-cols-2 gap-4">
        <div>
          <p className="mb-2 text-[10px] font-black uppercase tracking-[0.12em] text-success-content">{t("cashbox.tabIn")}</p>
          {renderRows(inRows, inTotal, "success")}
        </div>
        <div>
          <p className="mb-2 text-[10px] font-black uppercase tracking-[0.12em] text-danger-content">{t("cashbox.tabOut")}</p>
          {renderRows(outRows, outTotal, "danger")}
        </div>
      </div>
    </div>
  );
}

function EmptyInline({ t }: { t: Translator }) {
  return (
    <div className="flex min-h-[7rem] flex-col items-center justify-center gap-1.5 text-center">
      <CalendarDays size={20} aria-hidden className="text-content-tertiary" />
      <p className="text-body-sm font-black text-content">{t("cashbox.monthlyEmpty")}</p>
      <p className="text-body-xs font-bold text-content-secondary">{t("cashbox.monthlyEmptyHint")}</p>
    </div>
  );
}

function MonthlySkeleton() {
  return (
    <div className="space-y-4 p-4 sm:p-5" role="status" aria-busy="true">
      <div className="h-28 animate-pulse rounded-xl border border-line bg-sunken" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="h-52 animate-pulse rounded-xl border border-line bg-sunken" />
        <div className="h-52 animate-pulse rounded-xl border border-line bg-sunken" />
      </div>
      <div className="h-36 animate-pulse rounded-xl border border-line bg-sunken" />
    </div>
  );
}

function buildMonthlySheet({
  report, official, monthLabel, locale, isRtl, t,
}: {
  report: CashboxMonthReport; official: CashboxMonthReport["closure"]; monthLabel: string; locale: string; isRtl: boolean; t: Translator;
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
  const printedAt = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date());
  const stat = (label: string, value: string) => `<div class="stat"><div class="stat-label">${escapeHtml(label)}</div><div class="stat-value">${escapeHtml(value)}</div></div>`;
  const rows = (list: Array<{ label: string; value: number; count: number }>) => list.map((row) => `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml(printQty(row.count))}</td><td>${escapeHtml(printMoney(row.value))}</td></tr>`).join("");
  const body = `
<div class="stats">
  ${stat(t("cashbox.monthlyOpening"), printMoney(opening))}
  ${stat(t("cashbox.monthlyIn"), printMoney(inValue))}
  ${stat(t("cashbox.monthlyOut"), printMoney(outValue))}
  ${stat(t("cashbox.monthlyRemaining"), printMoney(remaining))}
</div>
<p><b>${escapeHtml(t("cashbox.monthlyMovements", { count }))}</b> · ${approved ? escapeHtml(t("cashbox.monthlyApproved")) : escapeHtml(t("cashbox.monthlyNotApproved"))}</p>
<h2>${escapeHtml(t("cashbox.distribution"))}</h2>
<table><thead><tr><th>${escapeHtml(t("cashbox.typeLabel"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead><tbody>${rows(breakdownIn.map((row) => ({ label: getTypeLabel(row.type, t), value: row.value, count: row.count })))}</tbody><tfoot><tr><td>${escapeHtml(t("cashbox.tabIn"))}</td><td></td><td>${escapeHtml(printMoney(inValue))}</td></tr></tfoot></table>
<table><thead><tr><th>${escapeHtml(t("cashbox.typeLabel"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead><tbody>${rows(breakdownOut.map((row) => ({ label: getTypeLabel(row.type, t), value: row.value, count: row.count })))}</tbody><tfoot><tr><td>${escapeHtml(t("cashbox.tabOut"))}</td><td></td><td>${escapeHtml(printMoney(outValue))}</td></tr></tfoot></table>
<h2>${escapeHtml(t("cashbox.distributionMethods"))}</h2>
<table><thead><tr><th>${escapeHtml(t("cashbox.tabIn"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead><tbody>${rows(methodIn.map((row) => ({ label: getPaymentLabel(row.method, t), value: row.value, count: row.count })))}</tbody></table>
<table><thead><tr><th>${escapeHtml(t("cashbox.tabOut"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead><tbody>${rows(methodOut.map((row) => ({ label: getPaymentLabel(row.method, t), value: row.value, count: row.count })))}</tbody></table>
${official?.notes ? `<p><b>${escapeHtml(t("cashbox.notes"))}:</b> ${escapeHtml(official.notes)}</p>` : ""}
${official ? `<p><b>${escapeHtml(t("cashbox.monthlyApprovedBy"))}:</b> ${escapeHtml(official.approved_by_name || "—")} · ${escapeHtml(formatDateTimeLocal(official.approved_at))}</p>` : ""}
<div class="sig"><div class="sig-block"><div class="sig-line">${escapeHtml(t("cashbox.monthlySignatureOwner"))}</div></div><div class="sig-block"><div class="sig-line">${escapeHtml(t("cashbox.monthlySignatureAccountant"))}</div></div></div>`;
  return buildA4Sheet({ title: `${t("cashbox.monthlyPrintTitle")} — ${monthLabel}`, meta: `${monthLabel} · ${report.start_date} — ${report.end_date} · ${printedAt}`, body, locale, direction: isRtl ? "rtl" : "ltr", footer: t("cashbox.monthlyPrintFooter") });
}

export default CashboxMonthlyReport;
