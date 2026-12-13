import { ArrowDownRight, ArrowUpRight, CalendarRange, Download, Printer, RefreshCw, Target, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn, formatCurrency } from "@/lib/core/utils";

interface FinancialHeroProps {
  /** Customer-charged total, VAT-inclusive (legacy basis). */
  revenue: number;
  /** Earned revenue ex-VAT — the featured figure. Falls back to revenue. */
  netRevenue?: number;
  taxAmount?: number;
  /** Operating result (netRevenue − approved expenses). */
  net: number;
  expenses: number;
  pendingExpenses?: number;
  pendingExpenseCount?: number;
  marginPct: number;
  growthRevenue: number | null;
  growthNetRevenue?: number | null;
  growthNet: number | null;
  growthExpenses: number | null;
  growthMargin: number | null;
  isFetching: boolean;
  onRefresh: () => void;
  onPrint: () => void;
  /** Opens the exports centre (one deliberate download, never five). */
  onExportAll: () => void | Promise<void>;
  rangeLabel?: string;
  compareLabel?: string;
  onTarget?: () => void;
}

/**
 * Signed trend chip. The number always shows its true sign and the arrow
 * its true direction; `invert` only swaps which colour is "good" (an
 * expense decrease is good news). The old pill negated the displayed
 * value for inverted metrics, so a 100% expense *drop* proudly read
 * "+100.0%" in green — correct colour, lying number.
 */
function TrendPill({ value, unit = "%", invert = false }: { value: number; unit?: string; invert?: boolean }) {
  const rising = value >= 0;
  const good = invert ? !rising : rising;
  const Icon = rising ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-label-sm font-bold tabular-nums",
        good ? "bg-success-bg text-success-content" : "bg-danger-bg text-danger-content",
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
  return (
    <article className={cn("flex min-w-0 flex-col rounded-2xl border bg-raised p-4 shadow-soft", featured ? "border-accent/25 bg-gradient-to-br from-accent/5 to-raised" : "border-line")}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-label-sm font-bold text-content-secondary">
          <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", featured ? "bg-accent/10 text-accent" : "bg-sunken text-content-secondary")} aria-hidden>
            <Icon size={15} />
          </span>
          <span className="truncate">{label}</span>
        </div>
        {trend !== null && <TrendPill value={trend} unit={trendUnit} invert={invert} />}
      </div>
      <p className="mt-3 break-words font-display text-[clamp(1.35rem,1.8vw,1.75rem)] font-bold leading-none tabular-nums tracking-tight text-content" dir="ltr">
        {value}
      </p>
      {hint ? <p className="mt-2 line-clamp-1 text-label-sm font-medium leading-relaxed text-content-secondary" title={hint}>{hint}</p> : null}
    </article>
  );
}

export function FinancialHero({
  revenue,
  netRevenue,
  taxAmount = 0,
  net,
  expenses,
  pendingExpenses = 0,
  pendingExpenseCount = 0,
  marginPct,
  growthRevenue,
  growthNetRevenue,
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
  const earned = netRevenue ?? revenue;
  const pendingHint =
    pendingExpenseCount > 0
      ? t("finFeat.kpi.pendingHint", { amount: formatCurrency(pendingExpenses), count: pendingExpenseCount })
      : t("finFeat.kpi.expenseRatioHint");

  return (
    <div className="space-y-3">
      <section className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between" aria-label={t("finRep.title")}>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5 text-label-sm font-semibold text-content-secondary">
          {rangeLabel && (
            <span className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-line bg-sunken/60 px-3">
              <CalendarRange size={14} className="text-content-tertiary" aria-hidden />
              <span className="font-mono tabular-nums text-content" dir="ltr">{rangeLabel}</span>
            </span>
          )}
          {compareLabel && <span>{t("finRep.hero.compare", { range: compareLabel })}</span>}
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button variant="outline" onClick={onRefresh} loading={isFetching} className="min-h-10 gap-2 rounded-xl px-3.5 text-label-sm font-bold">
            <RefreshCw size={15} /> {t("finFeat.filter.refresh")}
          </Button>
          {onTarget && (
            <Button variant="outline" onClick={onTarget} className="min-h-10 gap-2 rounded-xl px-3.5 text-label-sm font-bold">
              <Target size={15} /> {t("finRep.quick.newTarget")}
            </Button>
          )}
          <Button variant="outline" onClick={() => void onExportAll()} className="min-h-10 gap-2 rounded-xl px-3.5 text-label-sm font-bold">
            <Download size={15} /> {t("finRep.quick.exportAll")}
          </Button>
          <Button onClick={onPrint} className="min-h-10 gap-2 rounded-xl px-3.5 text-label-sm font-bold">
            <Printer size={15} /> {t("finFeat.filter.print")}
          </Button>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 print:break-inside-avoid">
        <Metric
          icon={TrendingUp}
          label={t("finFeat.kpi.netRevenue")}
          value={formatCurrency(earned)}
          trend={growthNetRevenue ?? growthRevenue}
          hint={t("finFeat.kpi.netRevenueHint", { charged: formatCurrency(revenue), tax: formatCurrency(taxAmount) })}
          featured
        />
        <Metric icon={Wallet} label={t("finFeat.kpi.operatingNet")} value={formatCurrency(net)} trend={growthNet} hint={t("finFeat.kpi.netHint", { margin: `${marginPct.toFixed(1)}%` })} />
        <Metric icon={TrendingDown} label={t("finFeat.kpi.expenses")} value={formatCurrency(expenses)} trend={growthExpenses} invert hint={pendingHint} />
        <Metric icon={Target} label={t("finFeat.kpi.margin")} value={`${marginPct.toFixed(1)}%`} trend={growthMargin} trendUnit=" pp" hint={t("finFeat.kpi.deltaHint", { delta: growthMargin === null ? "—" : `${growthMargin > 0 ? "+" : ""}${growthMargin.toFixed(1)}` })} />
      </div>
    </div>
  );
}

export default FinancialHero;
