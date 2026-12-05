import { ArrowDownRight, ArrowUpRight, Printer, RefreshCw, Wallet } from "lucide-react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/core/utils";

/**
 * The operational command band.
 *
 * The gradient deliberately runs through the *accent ramp* (`accent-700` →
 * `accent-900`) and not through `--primary`. `--primary` follows the theme —
 * in dark mode it resolves to `accent-500`, a light indigo — so the previous
 * band painted itself a pale gradient and then put white text on it. The
 * accent ramp is theme-invariant, so the band stays dark and the figures stay
 * readable in both themes and with every accent colour.
 *
 * Contrast note: the small text is `white/90`, not `white/55`. On the gold
 * accent, `white/60` measures about 2.98:1 — well below WCAG AA. `white/90`
 * clears 4.5:1 on every accent colour in the ramp.
 */

interface OpHeroProps {
  rangeLabel: string;
  compareLabel: string;
  lastUpdatedLabel: string;
  income: number | null;
  net: number | null;
  accrualProfit: number | null;
  expenses: number | null;
  marginPct: number | null;
  incomeDelta: number | null;
  netDelta: number | null;
  accrualDelta: number | null;
  expensesDelta: number | null;
  isFetching: boolean;
  onRefresh: () => void;
  onPrint: () => void;
  canPrint?: boolean;
  disabledHint?: string;
  children?: React.ReactNode;
}

function TrendChip({ value, invert = false }: { value: number; invert?: boolean }) {
  const positive = invert ? value <= 0 : value >= 0;
  const Icon = positive ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      dir="ltr"
      className={`inline-flex items-center gap-0.5 text-[10px] font-black tabular-nums ${
        positive ? "text-success" : "text-danger"
      }`}
    >
      <Icon size={11} aria-hidden="true" />
      {value >= 0 ? "+" : ""}
      {value.toFixed(1)}%
    </span>
  );
}

function Figure({
  label,
  value,
  delta,
  invert,
  hint,
  delay,
}: {
  label: string;
  value: number | null;
  delta: number | null;
  invert?: boolean;
  hint?: string;
  delay: number;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 border-white/15 px-4 py-3 border-t first:border-t-0 lg:border-s lg:border-t-0 lg:first:border-s-0 xl:border-t xl:border-s-0 xl:px-0 xl:py-4 xl:first:border-t-0">
      <span className="flex items-center gap-1.5 text-[10px] font-black text-white/90">{label}</span>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay }}
        className="whitespace-nowrap text-lg font-black tabular-nums tracking-tight text-white sm:text-2xl"
      >
        {value === null || value === undefined ? "—" : formatCurrency(value)}
      </motion.div>
      <span className="flex items-center gap-2">
        {hint && <span className="text-[10px] font-black tabular-nums text-white/90">{hint}</span>}
        {delta !== null && <TrendChip value={delta} invert={invert} />}
      </span>
    </div>
  );
}

export function OpHero({
  rangeLabel,
  compareLabel,
  lastUpdatedLabel,
  income,
  net,
  accrualProfit,
  expenses,
  marginPct,
  incomeDelta,
  netDelta,
  accrualDelta,
  expensesDelta,
  isFetching,
  onRefresh,
  onPrint,
  canPrint = true,
  disabledHint,
  children,
}: OpHeroProps) {
  const { t } = useTranslation("owner");

  return (
    <section className="relative overflow-hidden rounded-3xl border border-accent-800 bg-gradient-to-bl from-accent-700 via-accent-700 to-accent-900 p-5 text-white shadow-premium sm:p-6 lg:p-7 print:break-inside-avoid">
      <div aria-hidden="true" className="pointer-events-none absolute -top-32 start-[-10%] h-96 w-96 rounded-full bg-white/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 end-[-8%] h-[26rem] w-[26rem] rounded-full bg-black/20 blur-3xl" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 1px 1px, color-mix(in srgb, currentColor 50%, transparent) 1px, transparent 0)",
          backgroundSize: "24px 24px",
        }}
      />

      <div className="relative flex flex-col gap-6 xl:flex-row xl:items-stretch xl:justify-between xl:gap-8">
        <div className="flex max-w-xl flex-col justify-between gap-5">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[10px] font-black text-white/90">
              {t("opRep.hero.eyebrow")}
            </span>
            <p className="mt-3 max-w-lg text-sm font-black leading-snug text-white sm:text-lg">
              {t("opRep.hero.mission")}
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-bold leading-relaxed text-white/90">
              <span className="inline-flex items-center gap-1">
                <Wallet size={11} aria-hidden="true" />
                {rangeLabel}
              </span>
              <span aria-hidden="true">•</span>
              <span>{t("opRep.hero.compare", { range: compareLabel })}</span>
              <span aria-hidden="true">•</span>
              <span>{lastUpdatedLabel}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              onClick={onRefresh}
              className="h-11 gap-2 rounded-2xl border border-white/30 bg-white px-5 text-[11px] font-black text-accent-900 shadow-lg transition-all hover:bg-white/90"
            >
              <RefreshCw size={15} className={isFetching ? "animate-spin" : ""} aria-hidden="true" />
              {t("opRep.filters.refresh")}
            </Button>
            <Button
              variant="outline"
              onClick={onPrint}
              disabled={!canPrint}
              title={canPrint ? undefined : disabledHint}
              className="h-11 gap-2 rounded-2xl border-white/25 bg-white/10 px-4 text-[11px] font-black text-white backdrop-blur hover:bg-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Printer size={15} aria-hidden="true" /> {t("opRep.filters.print")}
            </Button>
            {children}
          </div>
        </div>

        <div className="flex shrink-0 items-stretch gap-0 w-full flex-col lg:w-auto lg:flex-row lg:justify-between xl:flex-col xl:justify-center xl:gap-0 xl:border-s xl:border-white/15 xl:ps-7">
          <Figure
            label={t("opRep.stats.income")}
            value={income}
            delta={incomeDelta}
            delay={0}
            hint={t("opRep.stats.cashBasis")}
          />
          <Figure
            label={t("opRep.stats.netProfit")}
            value={net}
            delta={netDelta}
            delay={0.08}
            hint={marginPct === null ? "—" : t("opRep.stats.netHint", { pct: marginPct.toFixed(1) })}
          />
          <Figure
            label={t("opRep.stats.accrualProfit")}
            value={accrualProfit}
            delta={accrualDelta}
            delay={0.14}
            hint={t("opRep.stats.accrualHint")}
          />
          <Figure
            label={t("opRep.stats.expenses")}
            value={expenses}
            delta={expensesDelta}
            invert
            delay={0.2}
            hint={t("opRep.stats.cashBasis")}
          />
        </div>
      </div>

      <div aria-hidden="true" className="mt-5 h-0.5 w-full bg-gradient-to-r from-transparent via-white/40 to-transparent" />
    </section>
  );
}

export default OpHero;
