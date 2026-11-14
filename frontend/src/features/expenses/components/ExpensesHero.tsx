import { Landmark, Wallet, Download, Archive, Plus, RefreshCw, Tag, Hourglass, TrendingUp, TrendingDown, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { formatCurrency, cn } from "@/lib/core/utils";
import type { ExpenseSummary, ExpenseTrendPoint } from "@/types/expenses";

interface ExpensesHeroProps {
  summary: ExpenseSummary | null;
  trend: ExpenseTrendPoint[];
  pendingCount: number;
  pendingTotal: number;
  exporting?: boolean;
  onAdd: () => void;
  onExport: () => void;
  onPrintStatement: () => void;
  onArchive: () => void;
  onRefresh: () => void;
}

/**
 * Command panel for the expenses page — brand-gradient canvas (same idiom as
 * the inventory hero): identity, headline figures, pending-approvals alert,
 * every primary action in one place. Month-over-month movement of approved
 * spend travels with the "this month" figure so the owner reads trend, not
 * just the number.
 */
export function ExpensesHero({
  summary,
  trend,
  pendingCount,
  pendingTotal,
  exporting = false,
  onAdd,
  onExport,
  onPrintStatement,
  onArchive,
  onRefresh,
}: ExpensesHeroProps) {
  const { t } = useTranslation("owner");
  const topCategory = summary?.top_category_ar || summary?.top_category;
  const monthGoal = Number(summary?.month_total ?? 0);
  const yearTotal = Number(summary?.year_total ?? 0);
  const todayTotal = Number(summary?.today_total ?? 0);

  // Month-over-month delta from the trend series (last two buckets).
  const trendTotals = (trend ?? []).map((p) => Number(p.total || 0));
  const thisMonth = trendTotals[trendTotals.length - 1] ?? 0;
  const lastMonth = trendTotals[trendTotals.length - 2] ?? 0;
  const momDelta = lastMonth > 0 ? Math.round(((thisMonth - lastMonth) / lastMonth) * 100) : null;

  const stats: Array<{ id: "today" | "month" | "year"; label: string; value: number }> = [
    { id: "today", label: t("expenses.todayKpi"), value: todayTotal },
    { id: "month", label: t("expenses.monthKpi"), value: monthGoal },
    { id: "year", label: t("expenses.yearKpi"), value: yearTotal },
  ];

  return (
    <section
      aria-labelledby="expenses-hero-title"
      className="relative overflow-hidden rounded-3xl border border-primary/25 bg-gradient-to-l from-primary-strong via-primary to-primary-strong text-primary-foreground shadow-premium"
    >
      {/* Ambient glows */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-32 start-[-8%] h-96 w-96 rounded-full bg-white/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 end-[-6%] h-[26rem] w-[26rem] rounded-full bg-black/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.08]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.4) 1px, transparent 0)", backgroundSize: "26px 26px" }} />

      {/* Ghost brand mark */}
      <Landmark aria-hidden="true" size={230} strokeWidth={0.7} className="pointer-events-none absolute top-1/2 -translate-y-1/2 -end-8 text-white/10" />

      <div className="relative flex flex-col gap-6 p-6 sm:p-7 xl:flex-row xl:items-stretch xl:justify-between xl:gap-8 xl:p-8">
        {/* Identity + actions */}
        <div className="flex max-w-2xl flex-col justify-between gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.22em] text-white/90">
                <Landmark size={11} /> {t("expenses.heroKicker")}
              </span>
              {topCategory && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[10px] font-black text-white/90">
                  <Tag size={10} /> {t("expenses.topCategoryKpi")}: {topCategory}
                </span>
              )}
            </div>

            <h1 id="expenses-hero-title" className="mt-4 text-3xl font-black leading-[1.2] tracking-tight text-white sm:text-4xl">
              {t("expenses.title")}
            </h1>
            <p className="mt-2 max-w-md text-[12px] font-bold leading-relaxed text-white/80">
              {t("expenses.subtitle")}
            </p>

            {pendingCount > 0 && (
              <div role="status" className="mt-4 inline-flex items-center gap-2.5 rounded-2xl border border-white/25 bg-white/10 px-4 py-2 text-[11px] font-black text-white">
                <Hourglass size={14} className="shrink-0" />
                <span>{t("expenses.pendingRibbon", { count: pendingCount, amount: formatCurrency(pendingTotal) })}</span>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              onClick={onAdd}
              className="group h-12 rounded-2xl border border-white/30 bg-white px-6 text-[12px] font-black text-primary shadow-lg transition-all hover:bg-white/90"
            >
              <Plus size={16} className="me-1.5 transition-transform duration-200 group-hover:rotate-90" /> {t("expenses.addExpense")}
            </Button>
            <Button variant="outline" onClick={onPrintStatement} className="h-12 rounded-2xl border-white/25 bg-white/10 px-4 text-[11px] font-black text-white backdrop-blur transition-colors hover:bg-white/20 hover:text-white">
              <Printer size={15} className="me-1.5" /> {t("expenses.printStatement")}
            </Button>
            <Button variant="outline" onClick={onExport} disabled={exporting} className="h-12 rounded-2xl border-white/25 bg-white/10 px-4 text-[11px] font-black text-white backdrop-blur transition-colors hover:bg-white/20 hover:text-white">
              <Download size={15} className="me-1.5" /> {t("expenses.exportCsv")}
            </Button>
            <Button variant="outline" onClick={onArchive} className="h-12 rounded-2xl border-white/25 bg-white/10 px-4 text-[11px] font-black text-white backdrop-blur transition-colors hover:bg-white/20 hover:text-white">
              <Archive size={15} className="me-1.5" /> {t("expenses.archive")}
            </Button>
            <Button variant="ghost" size="icon" onClick={onRefresh} aria-label={t("expenses.refresh")} className="h-12 w-12 rounded-2xl border border-white/20 bg-white/10 text-white/90 backdrop-blur transition-colors hover:bg-white/20 hover:text-white">
              <RefreshCw size={16} />
            </Button>
          </div>
        </div>

        {/* Headline figures */}
        <div className="flex shrink-0 items-stretch self-stretch max-xl:mt-2 max-xl:w-full max-xl:justify-between xl:flex-col xl:justify-center xl:gap-0 xl:ps-8 xl:border-s xl:border-white/15">
          {stats.map((stat, i) => (
            <div
              key={stat.id}
              className={cn(
                "flex min-w-0 flex-1 flex-col justify-center gap-1 px-4 py-2",
                i > 0 && "max-xl:border-s max-xl:border-white/15",
                i > 0 && "xl:border-t xl:border-white/15 xl:py-5",
              )}
            >
              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-white/60">
                <Wallet size={11} />
                <span className="whitespace-nowrap">{stat.label}</span>
              </div>
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08 * i, duration: 0.4 }}
                className="whitespace-nowrap text-xl font-black tabular-nums tracking-tight text-white sm:text-2xl xl:text-[1.7rem]"
              >
                {formatCurrency(stat.value)}
              </motion.div>
              {stat.id === "month" && momDelta !== null && (
                <div className={cn("flex items-center gap-1 text-[10px] font-black tabular-nums", momDelta >= 0 ? "text-white/90" : "text-emerald-100")}>
                  {momDelta >= 0
                    ? <TrendingUp size={11} />
                    : <TrendingDown size={11} />}
                  {momDelta >= 0 ? "+" : ""}{momDelta}% {t("expenses.momDeltaHint")}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Bottom hairline */}
      <div aria-hidden="true" className="h-1 w-full bg-gradient-to-r from-transparent via-white/40 to-transparent" />
    </section>
  );
}
