import { ArrowDownRight, ArrowUpRight, CalendarRange, Download, Printer, RefreshCw, Target, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn, formatCurrency } from "@/lib/core/utils";

interface FinancialHeroProps {
  revenue: number;
  net: number;
  expenses: number;
  marginPct: number;
  growthRevenue: number | null;
  growthNet: number | null;
  growthExpenses: number | null;
  growthMargin: number | null;
  isFetching: boolean;
  onRefresh: () => void;
  onPrint: () => void;
  onExportAll: () => void | Promise<void>;
  rangeLabel?: string;
  compareLabel?: string;
  onTarget?: () => void;
}

function TrendPill({ value, unit = "%", positive = value >= 0 }: { value: number; unit?: string; positive?: boolean }) {
  const Icon = positive ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-label-sm font-bold tabular-nums",
        positive ? "bg-success-bg text-success-content" : "bg-danger-bg text-danger-content",
      )}
    >
      <Icon size={12} aria-hidden />
      <span dir="ltr">{value > 0 ? "+" : ""}{value.toFixed(1)}{unit}</span>
    </span>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  trend,
  invert,
  hint,
  featured = false,
  trendUnit,
}: {
  icon: typeof Wallet;
  label: string;
  value: string;
  trend: number | null;
  invert?: boolean;
  hint?: string;
  featured?: boolean;
  trendUnit?: string;
}) {
  const positive = invert ? (trend ?? 0) <= 0 : (trend ?? 0) >= 0;
  const displayedTrend = invert && trend !== null ? -trend : trend;

  return (
    <article className={cn("flex min-w-0 flex-col rounded-2xl border bg-raised p-4 shadow-soft sm:p-5", featured ? "border-accent/25 bg-gradient-to-br from-accent/5 to-raised" : "border-line")}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-label-sm font-bold text-content-secondary">
          <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", featured ? "bg-accent/10 text-accent" : "bg-sunken text-content-secondary")} aria-hidden>
            <Icon size={16} />
          </span>
          <span className="truncate">{label}</span>
        </div>
        {displayedTrend !== null && <TrendPill value={displayedTrend} unit={trendUnit} positive={positive} />}
      </div>
      <p className="mt-5 break-words font-display text-[clamp(1.55rem,2.2vw,2.1rem)] font-bold leading-none tabular-nums tracking-tight text-content" dir="ltr">
        {value}
      </p>
      {hint ? <p className="mt-3 text-label-sm font-medium leading-relaxed text-content-secondary">{hint}</p> : null}
    </article>
  );
}

export function FinancialHero({
  revenue,
  net,
  expenses,
  marginPct,
  growthRevenue,
  growthNet,
  growthExpenses,
  growthMargin,
  isFetching,
  onRefresh,
  onPrint,
  onExportAll,
  rangeLabel,
  compareLabel,
  onTarget,
}: FinancialHeroProps) {
  const { t } = useTranslation("owner");

  return (
    <div className="space-y-4">
      <section className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between" aria-label={t("finRep.title")}>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5 text-label-sm font-semibold text-content-secondary">
          {rangeLabel && (
            <span className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-sunken/60 px-3">
              <CalendarRange size={14} className="text-content-tertiary" aria-hidden />
              <span className="font-mono tabular-nums text-content" dir="ltr">{rangeLabel}</span>
            </span>
          )}
          {compareLabel && <span>{t("finRep.hero.compare", { range: compareLabel })}</span>}
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button onClick={onRefresh} loading={isFetching} className="min-h-11 gap-2 rounded-xl px-4 text-label-sm font-bold">
            <RefreshCw size={15} /> {t("finFeat.filter.refresh")}
          </Button>
          {onTarget && (
            <Button variant="outline" onClick={onTarget} className="min-h-11 gap-2 rounded-xl px-4 text-label-sm font-bold">
              <Target size={15} /> {t("finRep.quick.newTarget")}
            </Button>
          )}
          <Button variant="outline" onClick={() => void onExportAll()} className="min-h-11 gap-2 rounded-xl px-4 text-label-sm font-bold">
            <Download size={15} /> {t("finRep.quick.exportAll")}
          </Button>
          <Button variant="outline" onClick={onPrint} className="min-h-11 gap-2 rounded-xl px-4 text-label-sm font-bold">
            <Printer size={15} /> {t("finFeat.filter.print")}
          </Button>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 print:break-inside-avoid">
        <Metric icon={TrendingUp} label={t("finFeat.kpi.revenue")} value={formatCurrency(revenue)} trend={growthRevenue} featured />
        <Metric icon={Wallet} label={t("finFeat.kpi.net")} value={formatCurrency(net)} trend={growthNet} hint={t("finFeat.kpi.netHint", { margin: `${marginPct.toFixed(1)}%` })} />
        <Metric icon={TrendingDown} label={t("finFeat.kpi.expenses")} value={formatCurrency(expenses)} trend={growthExpenses} invert hint={t("finFeat.kpi.expenseRatioHint")} />
        <Metric icon={Target} label={t("finFeat.kpi.margin")} value={`${marginPct.toFixed(1)}%`} trend={growthMargin} trendUnit=" pp" hint={t("finFeat.kpi.deltaHint", { delta: growthMargin === null ? "—" : `${growthMargin > 0 ? "+" : ""}${growthMargin.toFixed(1)}` })} />
      </div>
    </div>
  );
}

export default FinancialHero;
