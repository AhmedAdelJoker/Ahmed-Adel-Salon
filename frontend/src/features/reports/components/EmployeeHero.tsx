import { Briefcase, Receipt, TrendingDown, TrendingUp, Wallet, Download, RefreshCw, Printer, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { formatCurrency, formatNumber } from "@/lib/core/utils";

interface EmployeeHeroProps {
  totalSales: number;
  totalCommissions: number;
  totalInvoices: number;
  previousSales?: number;
  employeesCount: number;
  isFetching: boolean;
  exporting: boolean;
  hasRows: boolean;
  onExport: () => void;
  onPrint: () => void;
  onRefresh: () => void;
}

/** Command-band hero: who sells, how much, who leads — everything on one
 *  gold-on-deep-slate panel, RTL/LTR safe and pure Tailwind/token classes. */
export function EmployeeHero({
  totalSales,
  totalCommissions,
  totalInvoices,
  previousSales,
  employeesCount,
  isFetching,
  exporting,
  hasRows,
  onExport,
  onPrint,
  onRefresh,
}: EmployeeHeroProps) {
  const { t } = useTranslation("owner");
  const delta =
    previousSales && previousSales > 0
      ? Math.round(((totalSales - previousSales) / previousSales) * 100)
      : null;

  return (
    <section className="relative overflow-hidden rounded-3xl border border-primary/25 bg-gradient-to-l from-primary-strong via-primary to-primary-strong p-5 text-primary-foreground shadow-premium sm:p-6 lg:p-7">
      {/* Ambient glows */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-32 start-[-10%] h-96 w-96 rounded-full bg-white/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 end-[-8%] h-[26rem] w-[26rem] rounded-full bg-black/15 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.4) 1px, transparent 0)", backgroundSize: "24px 24px" }} />

      <div className="relative flex flex-col gap-6 xl:flex-row xl:items-stretch xl:justify-between xl:gap-8">
        {/* Identity + actions */}
        <div className="flex max-w-xl flex-col justify-between gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.22em] text-white/90">
                <Users size={11} /> {t("empReports.operationalReports")}
              </span>
              {employeesCount > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[10px] font-black tabular-nums text-white/90">
                  {formatNumber(employeesCount)} {t("empReports.employeesCount")}
                </span>
              )}
            </div>
            <h1 className="mt-3 text-2xl font-black leading-[1.15] tracking-tight text-white sm:text-4xl">
              {t("empReports.employeeReportsTitle")}
            </h1>
            <p className="mt-1.5 max-w-md text-[12px] font-bold leading-relaxed text-white/80">
              {t("empReports.subtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={onExport}
              disabled={!hasRows || exporting}
              className="group h-11 rounded-2xl border border-white/30 bg-white px-5 text-[11px] font-black text-primary shadow-lg transition-all hover:bg-white/90"
            >
              {exporting ? (
                <RefreshCw size={15} className="ms-1.5 animate-spin" />
              ) : (
                <Download size={15} className="ms-1.5 transition-transform group-hover:translate-y-0.5" />
              )}
              {t("empReports.exportCsv")}
            </Button>
            <Button
              variant="outline"
              onClick={onPrint}
              className="h-11 rounded-2xl border-white/25 bg-white/10 px-4 text-[11px] font-black text-white backdrop-blur hover:bg-white/20 hover:text-white"
              title={t("reportsHub.printReport")}
            >
              <Printer size={15} className="me-1.5" /> {t("reportsHub.printReport")}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={onRefresh}
              aria-label={t("empReports.filters.refresh") || "Refresh"}
              className="h-11 w-11 rounded-2xl border border-white/15 bg-white/10 text-white/80 backdrop-blur hover:bg-white/20 hover:text-white"
            >
              <RefreshCw size={15} className={isFetching ? "animate-spin" : ""} />
            </Button>
          </div>
        </div>

        {/* Headline figures */}
        <div className="flex shrink-0 items-stretch self-stretch gap-0 max-xl:w-full max-xl:justify-between xl:flex-col xl:justify-center xl:gap-0 xl:ps-7 xl:border-s xl:border-white/15">
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 border-white/15 px-4 py-2 max-xl:border-s first:max-xl:border-s-0 xl:border-t xl:px-0 xl:py-4 xl:first:border-t-0">
            <span className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/60">
              <Wallet size={11} /> {t("empReports.totalSales")}
            </span>
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="whitespace-nowrap text-lg font-black tabular-nums tracking-tight text-white sm:text-2xl"
            >
              {formatCurrency(totalSales)}
            </motion.div>
            {delta !== null && (
              <span className={`flex items-center gap-1 text-[9px] font-black tabular-nums ${delta >= 0 ? "text-emerald-100" : "text-rose-100"}`}>
                {delta >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                {delta >= 0 ? "+" : ""}{delta}% {t("empReports.vsPrev")}
              </span>
            )}
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 border-white/15 px-4 py-2 max-xl:border-s xl:border-t xl:px-0 xl:py-4">
            <span className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/60">
              <Briefcase size={11} /> {t("empReports.totalCommissions")}
            </span>
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08, duration: 0.35 }}
              className="whitespace-nowrap text-lg font-black tabular-nums tracking-tight text-white sm:text-2xl"
            >
              {formatCurrency(totalCommissions)}
            </motion.div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 border-white/15 px-4 py-2 max-xl:border-s xl:border-t xl:px-0 xl:py-4">
            <span className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/60">
              <Receipt size={11} /> {t("empReports.invoicesCount")}
            </span>
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.16, duration: 0.35 }}
              className="whitespace-nowrap text-lg font-black tabular-nums tracking-tight text-white sm:text-2xl"
            >
              {formatNumber(totalInvoices)}
            </motion.div>
          </div>
        </div>
      </div>

      <div aria-hidden="true" className="mt-5 h-0.5 w-full bg-gradient-to-r from-transparent via-white/40 to-transparent" />
    </section>
  );
}
export default EmployeeHero;
