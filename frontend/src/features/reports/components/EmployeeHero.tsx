import { Briefcase, Receipt, TrendingDown, TrendingUp, Wallet, Users, Download, RefreshCw, Printer } from "lucide-react";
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

/** Signature command band for the employee report — glows, dot mesh,
 *  big figures. Uses the accent ramp so it follows the user's theme. */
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
  const AvgCircle = ({ icon: Icon, label, value }: { icon: typeof Wallet; label: string; value: string }) => (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 border-white/15 px-4 py-2 max-xl:border-s first:max-xl:border-s-0 xl:border-t xl:px-0 xl:py-4"
    >
      <span className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/60">
        <Icon size={11} /> {label}
      </span>
      <span className="mt-1 whitespace-nowrap text-lg font-black tabular-nums tracking-tight text-white sm:text-2xl xl:text-3xl">
        {value}
      </span>
      {label === t("empReports.totalSales") && delta !== null && (
        <span className={`flex items-center gap-1 text-[9px] font-black tabular-nums mt-1 ${delta >= 0 ? "text-emerald-100" : "text-rose-100"}`}>
          {delta >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
          {delta >= 0 ? "+" : ""}{delta}% {t("empReports.vsPrev")}
        </span>
      )}
    </motion.div>
  );

  return (
    <section className="relative overflow-hidden rounded-3xl border border-accent-800 bg-gradient-to-br from-accent-950 via-accent-900 to-accent-800 p-5 text-white shadow-premium sm:p-6 lg:p-7">
      {/* Ambient glow */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-32 start-[-10%] h-96 w-96 rounded-full bg-white/8 blur-3xl" />
      {/* Dot mesh */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.4) 1px, transparent 0)",
          backgroundSize: "18px 18px",
        }}
      />

      <div className="relative flex flex-col gap-6 xl:flex-row xl:items-stretch xl:justify-between xl:gap-8">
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
            <p className="mt-1.5 max-w-md text-[12px] font-bold leading-relaxed text-white/75">
              {t("empReports.subtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={onExport}
              disabled={!hasRows || exporting}
              className="group h-11 rounded-2xl border border-accent-700 bg-accent-100 px-5 text-[11px] font-black text-accent-800 shadow-lg transition-all hover:bg-accent-200"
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
              aria-label={t("empReports.refresh")}
              className="h-11 w-11 rounded-2xl border border-white/15 bg-white/10 text-white/80 backdrop-blur hover:bg-white/20 hover:text-white"
            >
              <RefreshCw size={15} className={isFetching ? "animate-spin" : ""} />
            </Button>
          </div>
        </div>

        <div className="flex shrink-0 items-stretch gap-0 max-xl:w-full max-xl:justify-between xl:flex-col xl:justify-center xl:gap-0 xl:ps-7 xl:border-s xl:border-white/15">
          <AvgCircle icon={Wallet} label={t("empReports.totalSales")} value={formatCurrency(totalSales)} />
          <AvgCircle icon={Briefcase} label={t("empReports.totalCommissions")} value={formatCurrency(totalCommissions)} />
          <AvgCircle icon={Receipt} label={t("empReports.invoicesCount")} value={formatNumber(totalInvoices)} />
        </div>
      </div>

      <div aria-hidden="true" className="mt-5 h-0.5 w-full bg-gradient-to-r from-transparent via-white/30 to-transparent" />
    </section>
  );
}
export default EmployeeHero;
