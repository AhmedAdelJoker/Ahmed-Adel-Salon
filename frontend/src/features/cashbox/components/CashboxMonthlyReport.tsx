import { useState } from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Landmark,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { printA4Document } from "@/lib/print/a4";
import { buildMonthlySheet } from "@/features/cashbox/utils/monthlyPrint";
import { EmptyInline, MonthlySkeleton } from "@/features/cashbox/components/monthly/MonthlyStates";
import { FigureCell } from "@/features/cashbox/components/monthly/MonthlyFigures";
import { LegendTable } from "@/features/cashbox/components/monthly/LegendTable";
import { ApprovalPanel } from "@/features/cashbox/components/monthly/ApprovalPanel";
import { DailyBars } from "@/features/cashbox/components/monthly/DailyBars";
import { MonthlyHeader } from "@/features/cashbox/components/monthly/MonthlyHeader";
import { MonthlyComparison } from "@/features/cashbox/components/monthly/MonthlyComparison";
import { MonthShadeRail } from "@/features/cashbox/components/monthly/MonthShadeRail";
import { ApproveMonthDialog } from "@/features/cashbox/components/monthly/ApproveMonthDialog";
import type { TranslateFn } from "@/i18n";
import {
  formatMonthLabel,
} from "@/features/cashbox/utils/cashboxHelpers";
import type {
  CashboxMonthReport,
  CashboxMonthSummary,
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
  /** Whether the signed-in role may approve the month (the server re-checks). */
  canApprove: boolean;
  /** Error from the months list query, if any. */
  monthsError?: string | null;
  /** Callback to refetch the months list. */
  onRetryMonths?: () => void;
}

type Translator = TranslateFn;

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
  canApprove,
  monthsError,
  onRetryMonths,
}: CashboxMonthlyReportProps) {
  const { t, i18n } = useTranslation("owner");
  const isRtl = i18n.language === "ar";
  const [approveOpen, setApproveOpen] = useState(false);
  const [notes, setNotes] = useState("");
  // Owned here rather than inside MonthlyComparison: the card unmounts while
  // the next month loads, and an in-card state would reset on every switch.
  const [sheetLifted, setSheetLifted] = useState(true);

  const monthLabel = formatMonthLabel(selected.year, selected.month, i18n.language);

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
      <MonthlyHeader
        monthLabel={monthLabel}
        status={status}
        loading={loading}
        canGoOlder={canGoOlder}
        canGoNewer={canGoNewer}
        onOlder={onOlder}
        onNewer={onNewer}
        report={report}
        onViewTransactions={onViewTransactions}
        onPrint={handlePrint}
        isRtl={isRtl}
        t={t}
      />

      {monthsError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-warning-line bg-warning-bg px-4 py-2 text-[11px] font-bold text-warning-content sm:px-5">
          <span className="min-w-0">{monthsError}</span>
          {onRetryMonths ? (
            <Button type="button" variant="outline" size="sm" onClick={onRetryMonths} className="h-8 gap-1.5 rounded-lg">
              <RefreshCw size={12} aria-hidden /> {t("cashbox.retry")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* A background refetch failure keeps the last good statement visible:
          the error is a banner above it, not a replacement for real figures. */}
      {!loading && error && report ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-danger-line bg-danger-bg px-4 py-2 text-[11px] font-bold text-danger-content sm:px-5">
          <span className="min-w-0">{error}</span>
          <Button type="button" variant="outline" size="sm" onClick={onRetry} className="h-8 gap-1.5 rounded-lg">
            <RefreshCw size={12} aria-hidden /> {t("cashbox.retry")}
          </Button>
        </div>
      ) : null}

      {loading ? (
        <MonthlySkeleton />
      ) : error && !report ? (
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
              <MonthlyComparison official={official} live={live} approved={approved} report={report} sheetLifted={sheetLifted} onToggleSheet={() => setSheetLifted((v) => !v)} t={t} />

              <ApprovalPanel
                status={status}
                report={report}
                official={official}
                approving={approving}
                canApprove={canApprove}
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

          <MonthShadeRail
            months={months}
            selected={selected}
            selectedKey={selectedKey}
            onSelectMonth={onSelectMonth}
            language={i18n.language}
            t={t}
          />
        </div>
      ) : null}

      <ApproveMonthDialog
        open={approveOpen}
        onOpenChange={setApproveOpen}
        notes={notes}
        onNotesChange={setNotes}
        onConfirm={handleApprove}
        approving={approving}
        display={display}
        monthLabel={monthLabel}
        t={t}
      />
    </section>
  );
}

export default CashboxMonthlyReport;
