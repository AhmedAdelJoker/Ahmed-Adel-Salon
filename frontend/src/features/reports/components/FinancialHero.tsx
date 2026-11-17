import { Printer, RefreshCw, TrendingDown, TrendingUp, Wallet, ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { formatCurrency } from "@/lib/core/utils";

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
}

function TrendChip({ value, invert = false }: { value: number; invert?: boolean }) {
  const positive = invert ? value <= 0 : value >= 0;
  const Icon = positive ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[9px] font-black tabular-nums ${
        positive ? "text-emerald-100" : "text-rose-100"
      }`}
    >
      <Icon size={11} />
      {value >= 0 ? "+" : ""}
      {value.toFixed(1)}%
    </span>
  );
}

/** Command band for the financial report — same visual DNA as the sibling
 *  heroes (gold-on-deep-slate gradient, dot mesh, black-weight figures). */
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
}: FinancialHeroProps) {
  const { t } = useTranslation("owner");

  return (
    <section className="relative overflow-hidden rounded-3xl border border-primary/25 bg-gradient-to-l from-primary-strong via-primary to-primary-strong p-5 text-primary-foreground shadow-premium sm:p-6 lg:p-7 print:break-inside-avoid">
      {/* Ambient glows */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-32 start-[-10%] h-96 w-96 rounded-full bg-white/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 end-[-8%] h-[26rem] w-[26rem] rounded-full bg-black/15 blur-3xl" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.4) 1px, transparent 0)",
          backgroundSize: "24px 24px",
        }}
      />

      <div className="relative flex flex-col gap-6 xl:flex-row xl:items-stretch xl:justify-between xl:gap-8">
        {/* Identity + actions */}
        <div className="flex max-w-xl flex-col justify-between gap-5">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.22em] text-white/90">
              {t("finRep.badge")}
            </span>
            <h1 className="mt-3 text-2xl font-black leading-[1.15] tracking-tight text-white sm:text-4xl">
              {t("finRep.title")}
            </h1>
            <p className="mt-1.5 max-w-md text-[12px] font-bold leading-relaxed text-white/80">
              {t("finRep.subtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              onClick={onRefresh}
              className="h-11 gap-2 rounded-2xl border border-white/30 bg-white px-5 text-[11px] font-black text-primary shadow-lg transition-all hover:bg-white/90"
            >
              <RefreshCw size={15} className={isFetching ? "animate-spin" : ""} />
              {t("finFeat.filter.refresh")}
            </Button>
            <Button
              variant="outline"
              onClick={onPrint}
              className="h-11 gap-2 rounded-2xl border-white/25 bg-white/10 px-4 text-[11px] font-black text-white backdrop-blur hover:bg-white/20 hover:text-white"
            >
              <Printer size={15} /> {t("finFeat.filter.print")}
            </Button>
          </div>
        </div>

        {/* Headline figures */}
        <div className="flex shrink-0 items-stretch gap-0 max-xl:w-full max-xl:justify-between xl:flex-col xl:justify-center xl:gap-0 xl:border-s xl:border-white/15 xl:ps-7">
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 border-white/15 px-4 py-2 max-xl:border-s first:max-xl:border-s-0 xl:border-t xl:px-0 xl:py-4 xl:first:border-t-0">
            <span className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/60">
              <TrendingUp size={11} /> {t("finFeat.kpi.revenue")}
            </span>
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="whitespace-nowrap text-lg font-black tabular-nums tracking-tight text-white sm:text-2xl"
            >
              {formatCurrency(revenue)}
            </motion.div>
            {growthRevenue !== null && <TrendChip value={growthRevenue} />}
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 border-white/15 px-4 py-2 max-xl:border-s xl:border-t xl:px-0 xl:py-4">
            <span className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/60">
              <Wallet size={11} /> {t("finFeat.kpi.net")}
            </span>
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08, duration: 0.35 }}
              className="whitespace-nowrap text-lg font-black tabular-nums tracking-tight text-white sm:text-2xl"
            >
              {formatCurrency(net)}
            </motion.div>
            <span className="flex items-center gap-2">
              <span className="text-[9px] font-black tabular-nums text-white/70">
                {t("finFeat.kpi.netHint", { margin: marginPct.toFixed(1) })}
              </span>
              {growthNet !== null && <TrendChip value={growthNet} />}
            </span>
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 border-white/15 px-4 py-2 max-xl:border-s xl:border-t xl:px-0 xl:py-4">
            <span className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/60">
              <TrendingDown size={11} /> {t("finFeat.kpi.expenses")}
            </span>
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.16, duration: 0.35 }}
              className="whitespace-nowrap text-lg font-black tabular-nums tracking-tight text-white sm:text-2xl"
            >
              {formatCurrency(expenses)}
            </motion.div>
            {growthExpenses !== null && <TrendChip value={growthExpenses} invert />}
          </div>
        </div>
      </div>

      <div aria-hidden="true" className="mt-5 h-0.5 w-full bg-gradient-to-r from-transparent via-white/40 to-transparent" />
    </section>
  );
}
export default FinancialHero;
