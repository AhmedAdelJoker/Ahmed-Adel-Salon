import { useTranslation } from "react-i18next";
import { Wallet } from "lucide-react";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { EmptyState } from "@/components/shared/EmptyState";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/core/utils";
import { toNumber } from "@/features/payroll/hooks/usePayroll";
import { monthDays, monthEndPassed, usePayrollDischarge } from "@/features/payroll/hooks/usePayrollDischarge";
import { DischargeSheetCard } from "@/features/payroll/components/DischargeSheetCard";
import { PAYROLL_CARD_SURFACE } from "@/features/payroll/payrollSurface";

/**
 * Everything `DischargePanel` renders — the hook result the page passes down.
 */
type DischargeHook = ReturnType<typeof usePayrollDischarge>;

interface DischargePanelProps {
  /**
   * Owner of the discharge data.
   *
   * The panel never fetches on its own: the page owns the hook, and the hook
   * owns the period, so the sheets shown are the sheets of the period the
   * owner picked.
   */
  data: DischargeHook;
  /** The years the period picker offers — the same list the hero offers. */
  years: number[];
}

export function DischargePanel({ data, years }: DischargePanelProps) {
  return <DischargePanelView data={data} years={years} />;
}

function DischargePanelView({ data, years }: { data: DischargeHook; years: number[] }) {
  const {
    period,
    setPeriod,
    monthSheets,
    loading,
    building,
    approvingId,
    payingId,
    cancellingId,
    buildSheet,
    approveSheet,
    paySheet,
    cancelSheet,
  } = data;
  const { t } = useTranslation("owner");

  const totalMonthly = monthSheets.reduce((sum, sheet) => sum + toNumber(sheet.total_net_salary), 0);
  const monthFinished = monthEndPassed(period.year, period.month);

  const sheetsSorted = [...monthSheets]
    .slice()
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));

  return (
    <section aria-label={t("payroll.dischargeSectionTitle")} className="space-y-4">
      <PremiumCard
        noPadding
        className={`${PAYROLL_CARD_SURFACE} overflow-hidden`}
        animate={false}
      >
        <div className="relative p-5 sm:p-6">
          <div
            aria-hidden
            className="pointer-events-none absolute -end-16 -top-16 h-44 w-44 rounded-full bg-[image:var(--gradient-accent)] opacity-10 blur-3xl"
          />
          <div className="relative flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-line bg-primary-soft text-content-accent">
                  <Wallet size={18} aria-hidden />
                </span>
                <div>
                  <h2 className="font-display text-lg font-black text-content">{t("payroll.dischargeSectionTitle")}</h2>
                  <p className="text-[11px] font-bold text-content-tertiary">{t("payroll.dischargeSectionDesc")}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge variant="secondary" className="rounded-full border border-line bg-raised text-[10px] font-black tabular-nums text-content-secondary">
                  {t("payroll.dischargeSheetBadge", { days: monthDays(period.year, period.month) })}
                </Badge>
                <Badge variant={monthFinished ? "success" : "warning"} className="rounded-full text-[10px] font-black">
                  {monthFinished ? t("payroll.dischargeApprovable") : t("payroll.dischargeNotFinished")}
                </Badge>
                <Badge
                  variant="outline"
                  className="rounded-full border border-line bg-transparent text-[10px] font-black text-content-tertiary"
                  title={monthFinished ? t("payroll.dischargeApproveHint") : undefined}
                >
                  {monthFinished ? t("payroll.dischargeApproveNow") : t("payroll.dischargeApproveLater")}
                </Badge>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:gap-3">
              <Select value={String(period.month)} onValueChange={(v) => setPeriod({ ...period, month: Number(v) })}>
                <SelectTrigger
                  aria-label={t("payroll.monthField")}
                  className="h-9 w-[7rem] rounded-xl border-line bg-raised font-black text-[11px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
                    <SelectItem key={m} value={String(m)}>
                      {t(`payroll.months.m${m}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={String(period.year)} onValueChange={(v) => setPeriod({ ...period, year: Number(v) })}>
                <SelectTrigger
                  aria-label={t("payroll.yearField")}
                  className="h-9 w-[4.5rem] rounded-xl border-line bg-raised font-black tabular-nums text-[11px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y) => (
                    <SelectItem key={y} value={String(y)}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="sm"
                onClick={() => void buildSheet()}
                disabled={building}
                className="h-9 rounded-xl bg-primary font-black text-[11px] text-white hover:bg-primary-strong focus-visible:ring-2 focus-visible:ring-accent-500/60"
              >
                {building ? t("payroll.dischargeBuilding") : t("payroll.dischargeBuildButton")}
              </Button>
            </div>
          </div>
        </div>

        <div className="border-t border-line-subtle bg-sunken/30 px-5 py-3 sm:px-6">
          <p className="text-[10px] font-bold text-content-tertiary">{t("payroll.dischargeMonthlyDesc")}</p>
          <p className="mt-1 text-[10px] font-black tabular-nums text-content-accent">
            {t("payroll.dischargeTotal", {
              amount: formatCurrency(totalMonthly),
              sheets: monthSheets.length,
              // Employees, not sheets: every line of the sheet is one employee.
              employees: monthSheets.reduce((sum, sheet) => sum + (sheet.items?.length || 0), 0),
            })}
          </p>
        </div>
      </PremiumCard>

      <div className="grid gap-4">
        {loading && monthSheets.length === 0 ? (
          <div className="grid gap-2" aria-busy="true">
            <div className="h-40 motion-safe:animate-pulse rounded-3xl bg-sunken" />
            <div className="h-40 motion-safe:animate-pulse rounded-3xl bg-sunken" />
          </div>
        ) : monthSheets.length === 0 ? (
          <EmptyState
            variant="section"
            icon={Wallet}
            title={t("payroll.dischargeEmptyTitle")}
            message={t("payroll.dischargeEmptyDesc")}
          />
        ) : (
          sheetsSorted.map((sheet) => (
            <DischargeSheetCard
              key={sheet.id}
              discharge={sheet}
              onApprove={approveSheet}
              onPay={paySheet}
              onCancel={cancelSheet}
              approvingId={approvingId}
              payingId={payingId}
              cancellingId={cancellingId}
            />
          ))
        )}
      </div>
    </section>
  );
}

export default DischargePanel;
