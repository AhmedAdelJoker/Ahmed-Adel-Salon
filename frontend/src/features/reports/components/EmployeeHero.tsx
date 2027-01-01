import {
  Calculator,
  CalendarDays,
  Crown,
  Download,
  Printer,
  Receipt,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { motion, useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { formatCurrency, formatNumber } from "@/lib/core/utils";

interface TopPerformerSummary {
  name: string;
  sales: number;
}

interface EmployeeHeroProps {
  totalSales: number;
  totalInvoices: number;
  previousSales?: number;
  employeesCount: number;
  isFetching: boolean;
  exporting: boolean;
  hasRows: boolean;
  onExport: () => void;
  onPrint: () => void;
  onRefresh: () => void;
  /** Pre-formatted, localized report period, e.g. "from 01/11/2026 to 19/11/2026". */
  rangeLabel?: string;
  avgPerEmployee?: number;
  topPerformer?: TopPerformerSummary | null;
  /** Slim raised band for the unified reports hub (no gradient, no KPI grid). */
  compact?: boolean;
}

/** One inset KPI cell inside the hero's glass panel. Kept local — the hero
 *  is the only consumer and its figures share one visual language.
 *  Numbers sit in full `text-white` on the glass for WCAG AA legibility;
 *  secondary labels use `text-white/65` (decorative, has `title`). */
function HeroStat({
  icon: Icon,
  label,
  delay,
  children,
}: {
  icon: typeof Wallet;
  label: string;
  delay: number;
  children: React.ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay, ease: "easeOut" }}
      className="flex min-w-0 flex-col justify-center gap-1.5 rounded-2xl bg-white/10 p-3.5 shadow-sm backdrop-blur-md sm:p-4"
    >
      <span
        className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/65"
        title={label}
      >
        <Icon size={12} aria-hidden="true" className="shrink-0" />
        <span className="truncate">{label}</span>
      </span>
      {children}
    </motion.div>
  );
}

/** Signature command band for the employee report. Anchored on the selected
 *  period: report identity + actions on one side, the four headline figures
 *  (team revenue, top performer, average per employee, invoices) on the
 *  other. Always rendered on the deep accent gradient, so figures use fixed
 *  light-on-dark foregrounds rather than theme-flipping content tokens. */
export function EmployeeHero({
  totalSales,
  totalInvoices,
  previousSales,
  employeesCount,
  isFetching,
  exporting,
  hasRows,
  onExport,
  onPrint,
  onRefresh,
  rangeLabel,
  avgPerEmployee,
  topPerformer,
  compact = false,
}: EmployeeHeroProps) {
  const { t } = useTranslation("owner");
  const reducedMotion = useReducedMotion();
  const topPerformerLabel = t("empReports.topPerformer");
  // A change of zero is "0%" and not "+0%": there is no direction to sign.
  const delta =
    previousSales && previousSales > 0
      ? Math.round(((totalSales - previousSales) / previousSales) * 100)
      : null;

  if (compact) {
    return (
      <section
        aria-label={t("empReports.employeeReportsTitle")}
        className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-raised p-3 shadow-soft print:break-inside-avoid"
      >
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[13px] font-black text-content">
            <Wallet size={15} className="shrink-0 text-accent" aria-hidden="true" />
            <span className="tabular-nums" dir="ltr">
              {formatCurrency(totalSales)}
            </span>
            {delta !== null && (
              <span
                dir="ltr"
                className="inline-flex items-center gap-1 rounded-full bg-sunken px-2 py-0.5 text-[9px] font-black tabular-nums text-content-secondary"
              >
                {delta >= 0 ? <TrendingUp size={11} aria-hidden="true" className="text-success" /> : <TrendingDown size={11} aria-hidden="true" className="text-danger" />}
                {delta > 0 ? "+" : ""}
                {delta}%
              </span>
            )}
            <span className="text-[11px] font-bold text-content-tertiary">
              {formatNumber(employeesCount)} {t("empReports.employeesCount")}
            </span>
          </p>
          {rangeLabel && (
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] font-bold text-content-secondary">
              <CalendarDays size={12} aria-hidden="true" className="shrink-0" />
              <span className="truncate tabular-nums">{rangeLabel}</span>
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 print:hidden">
          <Button
            onClick={onExport}
            disabled={!hasRows || exporting}
            variant="outline"
            className="h-9 gap-1.5 rounded-xl border-line px-3 text-[11px] font-black"
          >
            {exporting ? (
              <RefreshCw size={14} aria-hidden="true" className="animate-spin" />
            ) : (
              <Download size={14} aria-hidden="true" />
            )}
            {t("empReports.exportCsv")}
          </Button>
          <Button
            variant="outline"
            onClick={onPrint}
            className="h-9 gap-1.5 rounded-xl border-line px-3 text-[11px] font-black"
            title={t("reportsHub.printReport")}
          >
            <Printer size={14} aria-hidden="true" /> {t("reportsHub.printReport")}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={onRefresh}
            aria-label={t("empReports.refresh")}
            className="h-9 w-9 rounded-xl border border-line"
          >
            <RefreshCw size={15} aria-hidden="true" className={isFetching ? "animate-spin" : undefined} />
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label={t("empReports.employeeReportsTitle")}
      className="relative overflow-hidden rounded-3xl border border-white/15 bg-gradient-to-br from-accent-800 via-accent-900 to-accent-950 p-5 text-white shadow-premium sm:p-6 lg:p-7 print:break-inside-avoid"
    >
      {/* Ambient glows — decorative */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-32 start-[-10%] h-96 w-96 rounded-full bg-white/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-44 end-[-8%] h-[26rem] w-[26rem] rounded-full bg-black/25 blur-3xl" />
      {/* Dot mesh */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          // `currentColor` is the band's white text, so the mesh stays white
          // in both themes without a literal colour in the source.
          backgroundImage:
            "radial-gradient(circle at 1px 1px, color-mix(in srgb, currentColor 50%, transparent) 1px, transparent 0)",
          backgroundSize: "20px 20px",
        }}
      />
      {/* Restrained watermark — celebrates the leader without shouting */}
      <Crown
        aria-hidden="true"
        strokeWidth={1.25}
        className="pointer-events-none absolute -bottom-10 end-2 hidden size-44 rotate-[-12deg] text-white/[0.05] xl:block"
      />

      <div className="relative flex flex-col gap-6 xl:flex-row xl:items-center xl:justify-between xl:gap-10">
        {/* Identity + actions */}
        <div className="flex max-w-xl flex-col justify-center gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.22em] text-white/85 backdrop-blur-sm">
                <Users size={11} aria-hidden="true" /> {t("empReports.operationalReports")}
              </span>
              {employeesCount > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/20 px-3 py-1.5 text-[10px] font-black tabular-nums text-white/85">
                  {formatNumber(employeesCount)} {t("empReports.employeesCount")}
                </span>
              )}
            </div>
            {/* The app shell already prints the route title as the page <h1>,
                so the band must not repeat the name — it carries the context
                (scope, staff size, period) instead. */}
            <p className="mt-3 max-w-md text-body-sm font-semibold leading-relaxed text-white/70">
              {t("empReports.subtitle")}
            </p>
            {rangeLabel && (
              <p className="mt-3 inline-flex max-w-full items-center gap-2 rounded-full border border-white/15 bg-black/25 px-3 py-1.5 text-[10px] font-bold text-white/80">
                <CalendarDays size={12} aria-hidden="true" className="shrink-0 text-white/60" />
                <span className="truncate tabular-nums">{rangeLabel}</span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              onClick={onExport}
              disabled={!hasRows || exporting}
              className="group h-11 gap-2 rounded-2xl border border-white/40 bg-white px-5 text-[11px] font-black text-accent-900 shadow-lg shadow-black/15 transition-all duration-base ease-smooth hover:bg-white/90 focus-visible:ring-2 focus-visible:ring-white/70"
            >
              {exporting ? (
                <RefreshCw size={15} aria-hidden="true" className="animate-spin" />
              ) : (
                <Download size={15} aria-hidden="true" className="transition-transform duration-base ease-smooth group-hover:translate-y-0.5" />
              )}
              {t("empReports.exportCsv")}
            </Button>
            <Button
              variant="outline"
              onClick={onPrint}
              className="h-11 gap-2 rounded-2xl border-white/25 bg-white/10 px-4 text-[11px] font-black text-white backdrop-blur transition-all duration-base ease-smooth hover:bg-white/20 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
              title={t("reportsHub.printReport")}
            >
              <Printer size={15} aria-hidden="true" /> {t("reportsHub.printReport")}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={onRefresh}
              aria-label={t("empReports.refresh")}
              className="h-11 w-11 rounded-2xl border border-white/15 bg-white/10 text-white/85 backdrop-blur transition-all duration-base ease-smooth hover:bg-white/20 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <RefreshCw size={15} aria-hidden="true" className={isFetching ? "animate-spin" : undefined} />
            </Button>
          </div>
        </div>

        {/* Headline figures — inset glass panel, 2×2 */}
        <div className="grid shrink-0 grid-cols-2 gap-px self-stretch overflow-hidden rounded-2xl border border-white/15 bg-white/15 shadow-inner sm:min-w-[24rem] xl:w-[26rem]">
          <HeroStat icon={Wallet} label={t("empReports.totalSales")} delay={reducedMotion ? 0 : 0.05}>
            <span
              dir="ltr"
              className="block min-w-0 break-words text-base font-black tabular-nums tracking-tight text-white sm:text-2xl"
            >
              {formatCurrency(totalSales)}
            </span>
            {delta !== null && (
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/12 px-2 py-0.5 text-[9px] font-black tabular-nums text-white">
                {delta >= 0 ? <TrendingUp size={11} aria-hidden="true" className="text-success" /> : <TrendingDown size={11} aria-hidden="true" className="text-danger" />}
                <span dir="ltr" className="whitespace-nowrap">{delta > 0 ? "+" : ""}{delta}%</span>
                <span className="font-bold text-white/65">{t("empReports.vsPrev")}</span>
              </span>
            )}
          </HeroStat>

          <HeroStat icon={Crown} label={topPerformerLabel} delay={reducedMotion ? 0 : 0.12}>
            {topPerformer && topPerformer.name ? (
              <>
                <span
                  className="truncate text-sm font-black tracking-tight text-white sm:text-base"
                  title={topPerformer.name}
                >
                  {topPerformer.name}
                </span>
                <span dir="ltr" className="whitespace-nowrap text-[11px] font-black tabular-nums text-white sm:text-xs">
                  {formatCurrency(topPerformer.sales)}
                </span>
              </>
            ) : (
              <span className="text-base font-black text-white/45">—</span>
            )}
          </HeroStat>

          <HeroStat icon={Calculator} label={t("empReports.avgSales")} delay={reducedMotion ? 0 : 0.19}>
            <span
              dir="ltr"
              className="block min-w-0 break-words text-base font-black tabular-nums tracking-tight text-white sm:text-2xl"
            >
              {formatCurrency(Number(avgPerEmployee) || 0)}
            </span>
            <span className="text-[9px] font-bold text-white/65">
              {t("empReports.employeesCount")}: <span dir="ltr" className="tabular-nums">{formatNumber(employeesCount)}</span>
            </span>
          </HeroStat>

          <HeroStat icon={Receipt} label={t("empReports.invoicesCount")} delay={reducedMotion ? 0 : 0.26}>
            <span
              dir="ltr"
              className="block min-w-0 break-words text-base font-black tabular-nums tracking-tight text-white sm:text-2xl"
            >
              {formatNumber(totalInvoices)}
            </span>
          </HeroStat>
        </div>
      </div>

      <div aria-hidden="true" className="relative mt-6 h-px w-full bg-gradient-to-r from-transparent via-white/35 to-transparent" />
    </section>
  );
}
export default EmployeeHero;
