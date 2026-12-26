import type { ReactNode } from "react";
import {
  CalendarDays,
  CheckCircle2,
  Clock3,
  Info,
  Landmark,
  Minus,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/core/utils";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatSignedPct, toNumber } from "@/features/payroll/hooks/usePayroll";
import { usePayrollMoney } from "@/features/payroll/hooks/usePayrollMoney";
import type { PayrollInsights, PayrollSummary, Period } from "@/types/payroll";

interface PayrollHeroProps {
  period: Period;
  setPeriod: React.Dispatch<React.SetStateAction<Period>>;
  /** The years the period picker offers — derived from the data, never fixed. */
  years: number[];
  summary: PayrollSummary | null;
  insights: PayrollInsights | null;
  paidPct: number;
  growth: number | null;
  periodLabel: string;
  prevLabel: string;
  advancesCount: number;
  isCurrentPreset: boolean;
  applyPreset: (preset: "current" | "prev") => void;
  /**
   * The table is filtered (status / search) while the hero shows the whole
   * period. The note tells the owner that the two numbers are not comparable.
   */
  filtersActive?: boolean;
  /** Total of the sheets on the discharge panel (0 when none built). */
  dischargeTotal?: number;
  loading?: boolean;
}

/**
 * The payroll run at a glance.
 *
 * Headline KPIs the owner reads in one band: the total owed this period, the
 * headcount paid vs still outstanding, the discharge total, and the period
 * context. The owner no longer has to do the arithmetic — total minus paid
 * equals remaining — in their head.
 */
export function PayrollHero({
  period,
  setPeriod,
  years,
  summary,
  insights,
  paidPct,
  growth,
  periodLabel,
  prevLabel,
  advancesCount,
  isCurrentPreset,
  applyPreset,
  filtersActive = false,
  dischargeTotal = 0,
  loading = false,
}: PayrollHeroProps) {
  const { t } = useTranslation("owner");
  const money = usePayrollMoney();

  const total = toNumber(summary?.total_net_salary);
  const paid = toNumber(summary?.paid_total);
  const remaining = toNumber(summary?.unpaid_total);
  const paidCount = toNumber(summary?.paid_count ?? insights?.paid_count);
  const unpaidCount = toNumber(summary?.unpaid_count ?? insights?.unpaid_count);
  const cancelledCount = toNumber(summary?.cancelled_count ?? insights?.cancelled_count);
  const headcount = toNumber(summary?.employees_count ?? insights?.headcount);
  const deductions = toNumber(summary?.total_deductions) + toNumber(summary?.total_advances);
  const ringLength = 2 * Math.PI * 46;

  return (
    <section
      aria-label={t("payroll.heroKicker")}
      className="relative overflow-hidden rounded-2xl border border-line bg-raised text-content shadow-soft print:hidden"
    >
      <div className="relative grid gap-6 p-5 sm:p-6 lg:grid-cols-12 lg:gap-8 lg:p-7">
        <div className="flex flex-col justify-between gap-5 lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-content-tertiary">
              <Wallet size={13} strokeWidth={2.5} aria-hidden />
              {t("payroll.heroKicker")}
              <span aria-hidden className="h-1 w-1 rounded-full bg-line-strong" />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sunken/60 px-2.5 py-1 normal-case tracking-normal text-content-secondary">
                <CalendarDays size={12} aria-hidden />
                {periodLabel}
              </span>
            </div>

            {loading ? (
              <>
                <div aria-hidden className="mt-4 h-14 w-64 motion-safe:animate-pulse rounded-2xl bg-sunken" />
                <div aria-hidden className="mt-3 h-4 w-52 motion-safe:animate-pulse rounded-lg bg-sunken" />
              </>
            ) : (
              <>
                <p className="payroll-money mt-4 font-display text-[clamp(2.25rem,1.5rem+3.5vw,3.5rem)] font-black leading-[1.08] tracking-tight tabular-nums" dir="ltr">
                  {money.format(total)}
                </p>
                {filtersActive ? (
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-sunken/60 px-2.5 py-1 text-[10px] font-bold text-content-secondary">
                    <Info size={12} aria-hidden />
                    {t("payroll.heroTotalScope")}
                  </p>
                ) : null}
                <p className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs font-bold text-content-secondary sm:text-sm">
                  <span className="inline-flex items-center gap-1.5">
                    <Users size={13} aria-hidden />
                    {t("payroll.heroHeadcount", { count: headcount })}
                  </span>
                  <span aria-hidden className="h-1 w-1 rounded-full bg-line-strong" />
                  <span className="inline-flex items-center gap-1.5">
                    <Clock3 size={13} aria-hidden />
                    {t("payroll.heroAdvances", { count: advancesCount })}
                  </span>
                  {cancelledCount > 0 ? (
                    <>
                      <span aria-hidden className="h-1 w-1 rounded-full bg-line-strong" />
                      <span className="text-danger">{t("payroll.heroCancelled", { count: cancelledCount })}</span>
                    </>
                  ) : null}
                </p>
              </>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-3 text-[10px] font-black uppercase tracking-[0.18em] text-content-tertiary">
              <span>{t("payroll.paidPctLabel")}</span>
              <span className="tabular-nums text-content">{paidPct}%</span>
            </div>
            <div
              className="h-2.5 overflow-hidden rounded-full bg-sunken"
              role="progressbar"
              aria-valuenow={paidPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t("payroll.paidPctLabel")}
            >
              <div
                className="h-full rounded-full bg-success transition-[width] duration-500 motion-reduce:transition-none"
                style={{ width: `${paidPct}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
              <span className="tabular-nums text-content-secondary">
                {t("payroll.heroPaidOf", {
                  paid: money.format(paid),
                  total: money.format(total),
                })}
              </span>
              <span className={cn("tabular-nums", remaining > 0 ? "text-warning" : "text-success")}>
                {remaining > 0
                  ? t("payroll.heroRemaining", { amount: money.format(remaining) })
                  : t("payroll.completed")}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 lg:col-span-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div
              className="inline-flex w-fit rounded-2xl border border-line bg-sunken/60 p-1"
              role="group"
              aria-label={t("payroll.heroKicker")}
            >
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={isCurrentPreset}
                onClick={() => applyPreset("current")}
                className={cn(
                  "h-7 rounded-xl px-3 text-[10px] font-black text-content-secondary hover:bg-raised hover:text-content focus-visible:ring-2 focus-visible:ring-accent/40",
                  isCurrentPreset && "bg-accent text-white shadow-sm hover:bg-accent hover:text-white",
                )}
              >
                {t("payroll.currentMonth")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={!isCurrentPreset}
                onClick={() => applyPreset("prev")}
                className={cn(
                  "h-7 rounded-xl px-3 text-[10px] font-black text-content-secondary hover:bg-raised hover:text-content focus-visible:ring-2 focus-visible:ring-accent/40",
                  !isCurrentPreset && "bg-accent text-white shadow-sm hover:bg-accent hover:text-white",
                )}
              >
                {t("payroll.prevMonth")}
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Select
                value={String(period.month)}
                onValueChange={(value) => setPeriod({ ...period, month: Number(value) })}
              >
                <SelectTrigger
                  aria-label={t("payroll.monthField")}
                  className="h-9 w-[8.5rem] rounded-xl border-line bg-sunken/60 font-black text-content focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((month) => (
                    <SelectItem key={month} value={String(month)}>
                      {t(`payroll.months.m${month}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={String(period.year)}
                onValueChange={(value) => setPeriod({ ...period, year: Number(value) })}
              >
                <SelectTrigger
                  aria-label={t("payroll.yearField")}
                  className="h-9 w-[5.5rem] rounded-xl border-line bg-sunken/60 font-black tabular-nums text-content focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map((year) => (
                    <SelectItem key={year} value={String(year)}>
                      {year}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center gap-4 rounded-2xl border border-line bg-sunken/50 p-4">
            <div className="relative h-24 w-24 shrink-0">
              <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" role="img" aria-label={t("payroll.paidPctLabel")}>
                <circle cx="60" cy="60" r="46" fill="none" stroke="var(--line-strong)" strokeWidth="12" />
                <circle
                  cx="60"
                  cy="60"
                  r="46"
                  fill="none"
                  stroke="var(--chart-3)"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={`${(paidPct / 100) * ringLength} ${ringLength}`}
                  className="transition-all duration-500 motion-reduce:transition-none"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xl font-black tabular-nums">{paidPct}%</span>
                <span className="text-[8px] font-black uppercase tracking-[0.14em] text-content-tertiary">
                  {t("payroll.heroPaidLabel")}
                </span>
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1.5 text-content-secondary">
                  <CheckCircle2 size={12} className="text-success" aria-hidden />
                  {t("payroll.paid")}
                </span>
                <span className="tabular-nums text-content">{paidCount}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1.5 text-content-secondary">
                  <Clock3 size={12} className="text-warning" aria-hidden />
                  {t("payroll.remaining")}
                </span>
                <span className="tabular-nums text-content">{unpaidCount}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-line pt-2 text-[11px] font-black">
                {growth === null ? (
                  <span className="inline-flex items-center gap-1.5 text-content-tertiary">
                    <Minus size={12} aria-hidden />
                    {t("payroll.noComparison")}
                  </span>
                ) : (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 tabular-nums",
                      growth >= 0 ? "text-success" : "text-danger",
                    )}
                  >
                    {growth >= 0 ? <TrendingUp size={12} aria-hidden /> : <TrendingDown size={12} aria-hidden />}
                    {formatSignedPct(growth)}
                    <span className="font-bold normal-case text-content-tertiary">{t("payroll.heroVs", { period: prevLabel })}</span>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="relative grid grid-cols-2 gap-2 border-t border-line bg-sunken/40 p-3 sm:grid-cols-5 sm:gap-3 sm:p-4">
        <HeroCell label={t("payroll.baseLabel")} value={money.format(summary?.total_base_salary)} icon={<Wallet size={15} />} tone="primary" />
        <HeroCell label={t("payroll.pieCommissions")} value={money.format(summary?.total_commissions)} icon={<TrendingUp size={15} />} tone="info" />
        <HeroCell label={t("payroll.pieBonuses")} value={money.format(summary?.total_bonuses)} icon={<CheckCircle2 size={15} />} tone="success" />
        <HeroCell label={t("payroll.deductionsAdvancesLabel")} value={money.format(deductions)} icon={<TrendingDown size={15} />} tone="danger" />
        <HeroCell label={t("payroll.dischargeSectionTitle")} value={money.format(dischargeTotal)} icon={<Landmark size={15} />} tone="warning" />
      </div>
    </section>
  );
}

function HeroCell({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: string;
  icon: ReactNode;
  tone: "primary" | "info" | "success" | "warning" | "danger";
}) {
  const tones = {
    primary: "text-accent bg-accent-soft",
    info: "text-info bg-info-soft",
    success: "text-success bg-success-bg",
    warning: "text-warning bg-warning-bg",
    danger: "text-danger bg-danger-bg",
  } as const;

  return (
    <div className="group flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-raised p-3 transition-colors duration-200 hover:border-accent/30">
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-line", tones[tone])}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-black leading-tight tabular-nums text-content" title={value} dir="ltr">
          {value}
        </span>
        <span className="block truncate text-[8px] font-black uppercase tracking-[0.16em] text-content-tertiary">
          {label}
        </span>
      </span>
    </div>
  );
}

export default PayrollHero;
