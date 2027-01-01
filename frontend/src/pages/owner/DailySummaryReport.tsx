import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  XCircle,
  Banknote,
  Building2,
  Clock,
  Download,
  Percent,
  Printer,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageShell } from "@/components/shared/PageShell";
import { ReportShell } from "@/components/shared/ReportShell";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { useDailySummary, useDailySummaryArchive } from "@/hooks/useApi";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";
import { longDayLabel, shiftDayKey } from "@/lib/format/salonTime";
import { readDayParam, writeDayParam } from "@/lib/reporting/dayParam";
import { pctChange } from "@/features/operational-reports";
import {
  DAILY_SUMMARY_LINKS,
  DateCommandBar,
  ExpenseRow,
  KpiTile,
  ShiftRow,
  SummarySkeleton,
  VerdictBand,
  buildDailySummaryCsv,
  calcDaySales,
  calcDiscountsRefunds,
  calcExpenseSplitByMethod,
  calcHeadcount,
  calcNetProfit,
  countOpenShifts,
  downloadCsv,
  expenseStatusLabels,
  getDailySummaryLabels,
  printDailySummary,
  printDailyArchive,
  todayKey,
  type DailySummaryCsvLabels,
  type DailySummaryData,
  ShiftDetailTable,
  ArchiveView,
} from "@/features/daily-summary";

function CompareTile({
  label,
  value,
  delta,
  invert = false,
}: {
  label: string;
  value: string;
  delta: number | null;
  invert?: boolean;
}) {
  const good = delta === null ? null : invert ? delta <= 0 : delta >= 0;
  return (
    <div className="rounded-2xl border border-line bg-raised p-3 shadow-soft">
      <p className="truncate text-[11px] font-bold text-content-tertiary" title={label}>
        {label}
      </p>
      <div className="mt-1 flex flex-wrap items-baseline gap-2">
        <span className="font-black tabular-nums text-content" dir="ltr">
          {value}
        </span>
        <span
          dir="ltr"
          className={
            good === null
              ? "text-[11px] font-black tabular-nums text-content-tertiary"
              : good
                ? "text-[11px] font-black tabular-nums text-success-content"
                : "text-[11px] font-black tabular-nums text-danger-content"
          }
        >
          {delta === null ? "—" : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%`}
        </span>
      </div>
    </div>
  );
}

/**
 * Daily close report.
 *
 * Rebuilt inside the project's Royal OS system: PageShell + global page header
 * (no duplicate title), one sticky toolbar for date + actions, a compact KPI
 * strip, a verdict summary, shifts/expenses panels and quick links. All copy
 * comes from i18n; all amounts are LTR-isolated; logical spacing keeps RTL/LTR
 * symmetric. No nested cards.
 */
const DailySummaryReport = () => {
  const { t, i18n } = useTranslation("owner");
  const language = i18n.resolvedLanguage || i18n.language || "ar";
  const isAr = language.toLowerCase().startsWith("ar");
  const locale = getIntlLocale(language);
  const labels = getDailySummaryLabels(isAr, t);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const LS_DATE = "dailySummary.date";
  const LS_MODE = "dailySummary.viewMode";
  type ViewMode = "daily" | "shifts" | "archive";

  const [date, setDate] = useState<string>(() => {
    // Only a well-formed day key is accepted from the URL: a stale or
    // hand-edited ?date= must never reach the endpoint as-is.
    const fromUrl = readDayParam(searchParams);
    if (fromUrl) return fromUrl;
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem(LS_DATE);
      if (saved) return saved;
    }
    return todayKey();
  });
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem(LS_MODE) as ViewMode | null;
      if (saved === "daily" || saved === "shifts" || saved === "archive") return saved;
    }
    return "daily";
  });

  // Sync date to URL (`?date=`) + remember it, without polluting history.
  useEffect(() => {
    const next = writeDayParam(searchParams, date);
    setSearchParams(next, { replace: true });
    if (typeof window !== "undefined") window.localStorage.setItem(LS_DATE, date);
     
  }, [date]);

  useEffect(() => {
    if (typeof window !== "undefined") window.localStorage.setItem(LS_MODE, viewMode);
  }, [viewMode]);

  const { data, isLoading, isFetching, isError, isPlaceholderData, refetch } =
    useDailySummary(date);

  const report: DailySummaryData | undefined = data;
  const summary = report?.summary;
  const shifts = report?.shifts || [];
  const expenses = report?.expenses || [];
  const net = calcNetProfit(report);

  const revenue = calcDaySales(report);
  const expensesTotal = Number(summary?.total_expenses || 0);
  const invoices = Number(summary?.invoice_count || 0);
  const openCount = countOpenShifts(shifts);
  const closedCount = shifts.length - openCount;
  const pendingCount = Number(summary?.pending_expenses_count || 0);
  const pendingTotal = Number(summary?.pending_expenses_total || 0);
  const isToday = date === todayKey();

  const isStale =
    isPlaceholderData && Boolean(report) && report?.date !== date;

  const { cash, nonCash } = calcExpenseSplitByMethod(expenses, summary);
  const headcount = calcHeadcount(shifts);
  const discountsRefunds = calcDiscountsRefunds(report);

  // Day-close checklist: derived only from the loaded report, so the owner
  // sees exactly what still blocks closing the day (open shifts, pending
  // expenses, unattributed sales, cash variances) before printing/signing.
  const cashVarianceCount = shifts.filter(
    (shift) =>
      shift.cash_difference != null &&
      Math.abs(Number(shift.cash_difference)) >= 0.005,
  ).length;
  const closeChecklist = report
    ? [
        {
          done: openCount === 0,
          label: t("daily.checklist.shiftsClosed"),
          detail:
            openCount > 0
              ? t("daily.checklist.shiftsClosedDetail", { count: openCount })
              : "",
        },
        {
          done: pendingCount === 0,
          label: t("daily.checklist.noPendingExpenses"),
          detail:
            pendingCount > 0
              ? t("daily.checklist.noPendingExpensesDetail", {
                  count: pendingCount,
                  total: formatCurrency(pendingTotal),
                })
              : "",
        },
        {
          done: Math.abs(Number(summary?.unattributed_sales || 0)) < 0.005,
          label: t("daily.checklist.attributed"),
          detail:
            Math.abs(Number(summary?.unattributed_sales || 0)) >= 0.005
              ? formatCurrency(Number(summary?.unattributed_sales || 0))
              : "",
        },
        {
          done: cashVarianceCount === 0,
          label: t("daily.checklist.noCashVariance"),
          detail:
            cashVarianceCount > 0
              ? t("daily.checklist.noCashVarianceDetail", { count: cashVarianceCount })
              : "",
        },
      ]
    : [];
  const closeReady =
    closeChecklist.length > 0 && closeChecklist.every((item) => item.done);

  // Yesterday comparison (same salon day yesterday, fetched only in daily view).
  const prevDate = shiftDayKey(date, -1);
  const { data: prevData } = useDailySummary(prevDate, { enabled: viewMode === "daily" });
  const prevReport: DailySummaryData | undefined =
    prevData && prevData.date === prevDate ? prevData : undefined;
  const prevRevenue = calcDaySales(prevReport);
  const prevNet = calcNetProfit(prevReport);
  const prevExpenses = Number(prevReport?.summary?.total_expenses || 0);
  const prevInvoices = Number(prevReport?.summary?.invoice_count || 0);

  // Archive print source: same query key ArchiveView uses, so printing the
  // archive tab reuses its fetched rows instead of the single selected day.
  const archiveEnd = todayKey();
  const { data: archiveData } = useDailySummaryArchive(
    shiftDayKey(archiveEnd, -29),
    archiveEnd,
    30,
    { enabled: viewMode === "archive" },
  );

  const handlePrint = useCallback(() => {
    if (viewMode === "archive") {
      const rows = Array.isArray(archiveData) ? archiveData : [];
      if (!rows.length) {
        toast.error(t("daily.exportError"));
        return;
      }
      try {
        printDailyArchive(t, rows, {
          locale: isAr ? "ar" : "en",
          direction: isAr ? "rtl" : "ltr",
        });
      } catch {
        toast.error(t("daily.printFailed"));
      }
      return;
    }
    if (!report) {
      toast.error(t("daily.exportError"));
      return;
    }
    try {
      printDailySummary(t, report, {
        locale: isAr ? "ar" : "en",
        direction: isAr ? "rtl" : "ltr",
        shiftFallback: (id) => t("dailyFeature.shiftFallback", { id }),
        statusLabels: expenseStatusLabels(t),
      });
    } catch {
      toast.error(t("daily.printFailed"));
    }
  }, [archiveData, isAr, report, t, viewMode]);

  const handleExport = useCallback(() => {
    if (!report || (!shifts.length && !expenses.length))
      return toast.error(t("daily.exportError"));
    const csvLabels: DailySummaryCsvLabels = {
      headers: [
        t("dailyFeature.cvs.item"),
        t("dailyFeature.cvs.details"),
        t("dailyFeature.cvs.value"),
      ],
      date: t("dailyFeature.cvs.date"),
      revenue: t("daily.statRevenue"),
      invoices: t("daily.statInvoices"),
      expenses: t("daily.statExpenses"),
      shifts: t("dailyFeature.cvs.shiftCount"),
      netProfit: t("daily.statNetProfit"),
      shiftSingular: t("dailyFeature.cvs.shifts"),
      shiftPlural: t("dailyFeature.cvs.expensesSection"),
      expenseFallback: t("dailyFeature.cvs.expenseFallback"),
      shiftNameFallback: (id) => t("dailyFeature.shiftFallback", { id }),
      shiftSalesLine: (total, count) =>
        t("dailyFeature.cvs.shiftSalesLine", { total, count }),
      active: t("dailyFeature.cvs.active"),
      completed: t("dailyFeature.cvs.completed"),
    };
    downloadCsv(`daily_summary_${date}.csv`, buildDailySummaryCsv(report, csvLabels));
    toast.success(t("daily.exported"));
  }, [report, shifts.length, expenses.length, date, t]);

  if (isLoading && !report) {
    return <SummarySkeleton />;
  }

  if (isError && !report) {
    return (
      <PageShell className="print:hidden">
        <div
          role="alert"
          className="mx-auto mt-14 flex max-w-md flex-col items-center gap-3 rounded-2xl border border-danger-line bg-danger-bg px-8 py-10 text-center"
        >
          <span
            aria-hidden="true"
            className="flex h-14 w-14 items-center justify-center rounded-2xl border border-danger-line bg-raised text-danger-content"
          >
            <AlertTriangle size={26} strokeWidth={1.75} />
          </span>
          <h2 className="font-display text-lg font-bold text-content">
            {labels.loadErrorTitle}
          </h2>
          <p className="text-sm font-semibold leading-relaxed text-content-secondary">
            {labels.loadErrorHint}
          </p>
          <Button
            onClick={() => refetch()}
            className="mt-2 h-11 rounded-xl px-6 font-black"
          >
            <RefreshCw size={16} className="ms-1.5" aria-hidden="true" />
            {labels.retry}
          </Button>
        </div>
      </PageShell>
    );
  }

  return (
    <ReportShell
      title={t("daily.title")}
      icon={Activity}
      printHideHeader
      badge={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line-accent bg-accent-soft px-2.5 py-1 text-[11px] font-bold tabular-nums text-content-accent">
          {longDayLabel(date)}
        </span>
      }
      actions={
        <>
          {/* View mode: summary / detailed shifts / multi-day archive */}
          <div
            role="group"
            aria-label={labels.dailyView}
            className="inline-flex flex-wrap gap-1 rounded-xl border border-line bg-inset p-1"
          >
            {([
              ["daily", labels.dailyView],
              ["shifts", labels.detailedShiftsView],
              ["archive", labels.archiveView],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                aria-pressed={viewMode === mode}
                className={cn(
                  "h-9 rounded-lg px-3 text-xs font-black transition-colors",
                  viewMode === mode
                    ? "bg-raised text-accent shadow-soft"
                    : "text-content-secondary hover:text-content",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            onClick={handleExport}
            disabled={!shifts.length && !expenses.length}
            className="h-11 rounded-xl px-4 font-black"
          >
            <Download size={16} className="ms-1.5" aria-hidden="true" />
            {t("daily.exportCsv")}
          </Button>
          <Button
            onClick={handlePrint}
            variant="outline"
            className="h-11 rounded-xl px-4 font-black"
          >
            <Printer size={16} className="ms-1.5" aria-hidden="true" />
            {t("daily.print")}
          </Button>
          <Button
            onClick={() => refetch()}
            disabled={isFetching}
            aria-label={labels.refresh}
            title={labels.refresh}
            className="h-11 w-11 rounded-xl p-0"
          >
            <RefreshCw
              size={18}
              className={isFetching ? "animate-spin" : ""}
              aria-hidden="true"
            />
          </Button>
        </>
      }
      toolbar={
        <>
          <DateCommandBar
            date={date}
            onDateChange={setDate}
            labels={labels}
            locale={locale}
            isAr={isAr}
            isToday={isToday}
            todayKeyValue={todayKey()}
          />
          {isStale && report ? (
            <p
              role="status"
              aria-live="polite"
              className="mt-2 flex items-center gap-1.5 text-label-sm font-bold text-content-secondary"
            >
              <RefreshCw
                size={12}
                className="shrink-0 animate-spin text-content-accent"
                aria-hidden="true"
              />
              {t("daily.updatingWithDate", { date: longDayLabel(report.date) })}
            </p>
          ) : null}
        </>
      }
    >
      {/* Print-only title */}
      <div className="hidden print:block border-b border-line pb-3 text-center">
        <p className="font-display text-2xl font-black text-content">
          {t("daily.printTitle", { date: longDayLabel(date) })}
        </p>
      </div>

      <div aria-busy={isStale} className="space-y-4 sm:space-y-6">
        {viewMode === "archive" ? (
          <ArchiveView
            labels={labels}
            shiftNameFallback={(id) => t("dailyFeature.shiftFallback", { id })}
          />
        ) : (
        <>
        {/* Day-at-a-glance verdict */}
        {report ? <VerdictBand report={report} labels={labels} /> : null}

        {report && prevReport && (
          <section
            aria-label={labels.compareTitle}
            className="grid grid-cols-2 gap-3 print:hidden xl:grid-cols-4"
          >
            <CompareTile
              label={labels.compareSales}
              value={formatCurrency(revenue)}
              delta={pctChange(revenue, prevRevenue)}
            />
            <CompareTile
              label={labels.compareProfit}
              value={formatCurrency(net)}
              delta={pctChange(net, prevNet)}
            />
            <CompareTile
              label={labels.compareExpenses}
              value={formatCurrency(expensesTotal)}
              delta={pctChange(expensesTotal, prevExpenses)}
              invert
            />
            <CompareTile
              label={labels.compareInvoices}
              value={formatNumber(invoices)}
              delta={pctChange(invoices, prevInvoices)}
            />
          </section>
        )}

        {/* KPI strip */}
        <section
          aria-label={t("daily.title")}
          className="grid grid-cols-1 gap-3 xs:grid-cols-2 sm:grid-cols-3 xl:grid-cols-6"
        >
          <KpiTile
            label={t("daily.statRevenue")}
            value={formatCurrency(revenue)}
            icon={TrendingUp}
            tint="success"
            context={`${formatNumber(invoices)} ${t("daily.invoices")}`}
          />
          <KpiTile
            label={labels.cashVsNonCash}
            value={formatCurrency(cash)}
            icon={Banknote}
            tint="neutral"
            context={
              <>
                {labels.nonCash}:{" "}
                <span dir="ltr">{formatCurrency(nonCash)}</span>
              </>
            }
          />
          <KpiTile
            label={t("daily.statExpenses")}
            value={formatCurrency(expensesTotal)}
            icon={ShoppingBag}
            tint="danger"
            context={
              pendingCount > 0
                ? `${labels.expenseLines(expenses.length)} · ${labels.pendingExpensesLine(
                    pendingCount,
                    pendingTotal,
                  )}`
                : labels.expenseLines(expenses.length)
            }
          />
          <KpiTile
            label={labels.discountsRefunds}
            value={discountsRefunds === null ? "—" : formatCurrency(discountsRefunds)}
            icon={Percent}
            tint="neutral"
          />
          <KpiTile
            label={t("daily.statShifts")}
            value={formatNumber(summary?.shift_count || 0)}
            icon={Clock}
            tint="warning"
            context={labels.openClosedShort(openCount, closedCount)}
          />
          <KpiTile
            label={labels.headcount}
            value={formatNumber(headcount)}
            icon={Users}
            tint="neutral"
          />
        </section>

        {/* Day-close checklist */}
        {report ? (
          <section
            aria-label={t("daily.checklist.title")}
            className="rounded-2xl border border-line bg-raised p-4 shadow-soft print:break-inside-avoid"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-content">
                <ClipboardCheck size={16} className="text-accent" aria-hidden="true" />
                {t("daily.checklist.title")}
              </h2>
              <Badge
                variant={closeReady ? "success" : "outline"}
                className="rounded-pill px-2.5 py-1 text-label-sm font-bold"
              >
                {closeReady
                  ? t("daily.checklist.ready")
                  : t("daily.checklist.remaining", {
                      count: closeChecklist.filter((item) => !item.done).length,
                    })}
              </Badge>
            </div>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {closeChecklist.map((item) => (
                <li key={item.label} className="flex items-start gap-2 text-sm">
                  {item.done ? (
                    <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success-content" aria-hidden="true" />
                  ) : (
                    <XCircle size={16} className="mt-0.5 shrink-0 text-warning-content" aria-hidden="true" />
                  )}
                  <span className="min-w-0">
                    <span className="font-semibold text-content">{item.label}</span>{" "}
                    {item.detail ? (
                      <span className="text-label-sm font-semibold tabular-nums text-content-tertiary">
                        {item.detail}
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* Source / meta strip — honesty about where the numbers come from */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-inset/60 px-4 py-2.5 text-label-sm font-semibold text-content-tertiary">
          <Badge
            variant={summary?.day_state === "open" ? "success" : "outline"}
            className="rounded-pill px-2.5 py-1 text-label-sm font-bold"
          >
            {summary?.day_state === "open"
              ? labels.dayStateOpen
              : summary?.day_state === "future"
                ? labels.dayStateFuture
                : labels.dayStateClosed}
          </Badge>
          <span className="tabular-nums">{labels.openShifts}: {formatNumber(summary?.open_shift_count || 0)}</span>
          {Number(summary?.unattributed_sales || 0) !== 0 ? (
            <span>
              {labels.unattributedSales}:{" "}
              <span dir="ltr" className="tabular-nums text-content-secondary">
                {formatCurrency(Number(summary?.unattributed_sales || 0))}
              </span>
            </span>
          ) : null}
          <span className="ms-auto flex flex-wrap items-center gap-2">
            <span>
              {labels.generatedAt}:{" "}
              <span dir="ltr" className="tabular-nums">
                {summary?.generated_at
                  ? new Date(summary.generated_at).toLocaleString(locale)
                  : "—"}
              </span>
            </span>
            <span>{labels.currency}: {summary?.currency || "—"}</span>
            <span>{labels.timezone}: {summary?.timezone || "—"}</span>
          </span>
        </div>

        {/* Shifts + expenses */}
        <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-3">
          <PremiumCard
            animate={false}
            wrapperClassName="xl:col-span-2"
            className="min-w-0 rounded-2xl border-line bg-raised p-4 sm:p-5"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="flex min-w-0 items-center gap-2.5 text-title-md font-bold text-content">
                <span
                  aria-hidden="true"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/15 bg-accent/10 text-accent"
                >
                  <UserCheck size={16} />
                </span>
                <span className="truncate">{t("daily.shiftsTitle")}</span>
              </h3>
              <Badge
                variant="outline"
                className="shrink-0 rounded-pill border-line bg-inset text-label-sm font-bold text-content-secondary"
              >
                {t("daily.shiftsBadge", { count: shifts.length })}
              </Badge>
            </div>

            {shifts.length === 0 ? (
              <EmptyState
                title={t("daily.noShiftsTitle")}
                message={`${t("daily.noShiftsMessage")} ${labels.emptyPickDate}`}
                icon={Clock}
                action={
                  <Button
                    variant="outline"
                    className="h-10 rounded-xl border-line bg-raised px-4 text-xs font-black"
                    onClick={() => setDate(todayKey())}
                  >
                    {labels.today}
                  </Button>
                }
              />
            ) : viewMode === "shifts" ? (
              <ShiftDetailTable
                shifts={shifts}
                labels={labels}
                shiftNameFallback={(id) => t("dailyFeature.shiftFallback", { id })}
                timezone={summary?.timezone}
              />
            ) : (
              <ul className="space-y-2.5">
                {shifts.map((shift) => (
                  <ShiftRow
                    key={shift.id}
                    shift={shift}
                    labels={labels}
                    daySales={revenue}
                  />
                ))}
              </ul>
            )}
          </PremiumCard>

          <PremiumCard
            animate={false}
            className="min-w-0 rounded-2xl border-line bg-raised p-4 sm:p-5"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="flex min-w-0 items-center gap-2.5 text-title-md font-bold text-content">
                <span
                  aria-hidden="true"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-danger-line bg-danger-bg text-danger-content"
                >
                  <ShoppingBag size={16} />
                </span>
                <span className="truncate">{t("daily.expensesTitle")}</span>
              </h3>
              <Badge
                variant="outline"
                className="shrink-0 rounded-pill border-line bg-inset text-label-sm font-bold text-content-secondary"
              >
                {t("daily.expensesBadge", { count: expenses.length })}
              </Badge>
            </div>

            {expenses.length === 0 ? (
              <EmptyState
                title={t("daily.noExpensesTitle")}
                message={`${t("daily.noExpensesMessage")} ${labels.emptyPickDate}`}
                icon={ShoppingBag}
                action={
                  <Button
                    variant="outline"
                    className="h-10 rounded-xl border-line bg-raised px-4 text-xs font-black"
                    onClick={() => setDate(todayKey())}
                  >
                    {labels.today}
                  </Button>
                }
              />
            ) : (
              <ul className="space-y-2.5">
                {expenses.map((exp) => (
                  <ExpenseRow key={exp.id} expense={exp} labels={labels} />
                ))}
              </ul>
            )}

            <div className="mt-5 grid grid-cols-2 gap-3 rounded-2xl border border-line bg-sunken/60 p-4">
              <div className="min-w-0">
                <p className="text-label-sm font-bold text-content-tertiary">
                  {t("daily.totalSpent")}
                </p>
                <p className="mt-1 min-w-0 break-words font-display text-base font-bold tabular-nums text-danger-content sm:text-lg">
                  <span dir="ltr">{formatCurrency(expensesTotal)}</span>
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-label-sm font-bold text-content-tertiary">
                  {t("daily.todayNet")}
                </p>
                <p
                  className={cn(
                    "mt-1 min-w-0 break-words font-display text-base font-bold tabular-nums sm:text-lg",
                    net >= 0 ? "text-success-content" : "text-danger-content",
                  )}
                >
                  <span dir="ltr">{formatCurrency(net)}</span>
                </p>
              </div>
            </div>
          </PremiumCard>
        </div>
        </>
        )}
      </div>

      {/* System relations */}
      <PremiumCard
        animate={false}
        noPadding
        className="overflow-hidden rounded-2xl border-line bg-raised print:hidden"
      >
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-accent"
            >
              <Building2 size={16} />
            </span>
            <div className="min-w-0">
              <h3 className="text-title-md font-bold text-content">
                {t("daily.relationsTitle")}
              </h3>
              <p className="mt-0.5 text-body-sm font-semibold text-content-tertiary">
                {t("daily.relationsSubtitle")}
              </p>
            </div>
            <Badge className="me-auto hidden rounded-pill border border-accent/20 bg-accent/10 text-label-sm font-bold text-accent sm:inline-flex">
              {t("daily.relationsBadge")}
            </Badge>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {DAILY_SUMMARY_LINKS.map((l) => (
              <button
                key={l.label}
                type="button"
                onClick={() => navigate(l.href)}
                className="group flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-raised p-3.5 text-start transition-colors duration-base hover:border-accent/40 hover:shadow-elev2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-base group-hover:scale-105",
                    l.iconBg,
                  )}
                >
                  <l.icon size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-xs font-black text-content">
                    {t(l.label)}
                    <ArrowUpRight
                      size={12}
                      aria-hidden="true"
                      className="shrink-0 text-content-tertiary transition-colors duration-fast group-hover:text-accent"
                    />
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-label-sm font-semibold leading-tight text-content-tertiary">
                    {t(l.desc)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </PremiumCard>

      {/* Footer branding for print */}
      <div className="hidden print:block mt-10 border-t border-dashed border-line-strong pt-6 text-center opacity-60">
        <p className="text-sm font-black text-content">{t("daily.printFooter")}</p>
        <p className="mt-2 text-label-sm font-bold text-content-tertiary">
          {t("daily.extractedAt", {
            date: summary?.generated_at
              ? new Date(summary.generated_at).toLocaleString(locale)
              : new Date().toLocaleString(locale),
          })}
          {summary?.currency && ` · ${summary.currency}`}
        </p>
      </div>
    </ReportShell>
  );
};

export default DailySummaryReport;
