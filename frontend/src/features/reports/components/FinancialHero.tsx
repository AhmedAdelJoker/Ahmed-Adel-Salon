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
  isFetching: boolean;
  onRefresh: () => void;
  onPrint: () => void;
  onExportAll: () => void | Promise<void>;
  rangeLabel?: string;
  compareLabel?: string;
  onTarget?: () => void;
}

function TrendPill({ value, invert = false }: { value: number; invert?: boolean }) {
  const positive = invert ? value <= 0 : value >= 0;
  const Icon = positive ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-label-sm font-semibold tabular-nums",
        positive ? "bg-success-bg text-success-content" : "bg-danger-bg text-danger-content",
      )}
    >
      <Icon size={12} aria-hidden />
      <span dir="ltr">{value >= 0 ? "+" : ""}{value.toFixed(1)}%</span>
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
}: {
  icon: typeof Wallet;
  label: string;
  value: number;
  trend: number | null;
  invert?: boolean;
  hint?: string;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-raised p-4 text-start shadow-soft transition-colors duration-base hover:border-line-strong sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex min-w-0 items-center gap-2 text-label-sm font-medium text-content-secondary">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sunken text-accent" aria-hidden>
            <Icon size={15} />
          </span>
          <span className="truncate">{label}</span>
        </span>
        {trend !== null && <TrendPill value={trend} invert={invert} />}
      </div>
      <p className="mt-4 font-display text-2xl font-bold tabular-nums tracking-tight text-content sm:text-3xl" dir="ltr">
        {formatCurrency(value)}
      </p>
      {hint ? <p className="mt-2 text-label-sm font-medium text-content-secondary">{hint}</p> : null}
    </div>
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
    <>
      {/* Toolbar band — period context + actions, no decorative shell */}
      <section className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5 text-sm font-medium text-content-secondary">
          {rangeLabel && (
            <span className="inline-flex items-center gap-2 rounded-xl border border-line bg-sunken/60 px-3 py-1.5">
              <CalendarRange size={14} className="text-content-secondary" aria-hidden />
              <span className="font-mono tabular-nums text-content" dir="ltr">{rangeLabel}</span>
            </span>
          )}
          {compareLabel && <span className="text-content-secondary">{t("finRep.hero.compare", { range: compareLabel })}</span>}
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button onClick={onRefresh} size="sm" className="h-10 gap-2 rounded-xl px-4 text-label-sm font-semibold">
            <RefreshCw size={15} className={isFetching ? "animate-spin" : ""} /> {t("finFeat.filter.refresh")}
          </Button>
          <Button variant="outline" size="sm" onClick={onTarget || onRefresh} className="h-10 gap-2 rounded-xl px-4 text-label-sm font-semibold">
            <Target size={15} /> {t("finRep.quick.newTarget")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void onExportAll()} className="h-10 gap-2 rounded-xl px-4 text-label-sm font-semibold">
            <Download size={15} /> {t("finRep.quick.exportAll")}
          </Button>
          <Button variant="outline" size="sm" onClick={onPrint} className="h-10 gap-2 rounded-xl px-4 text-label-sm font-semibold">
            <Printer size={15} /> {t("finFeat.filter.print")}
          </Button>
        </div>
      </section>

      {/* Totals band */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 print:break-inside-avoid">
        <Metric icon={TrendingUp} label={t("finFeat.kpi.revenue")} value={revenue} trend={growthRevenue} />
        <Metric icon={Wallet} label={t("finFeat.kpi.net")} value={net} trend={growthNet} hint={t("finFeat.kpi.netHint", { margin: `${marginPct.toFixed(1)}%` })} />
        <Metric icon={TrendingDown} label={t("finFeat.kpi.expenses")} value={expenses} trend={growthExpenses} invert />
      </div>
    </>
  );
}

export default FinancialHero;
