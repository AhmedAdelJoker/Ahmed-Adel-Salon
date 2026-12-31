import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Lock, Wallet } from "lucide-react";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/core/utils";
import { toNumber } from "@/features/payroll/hooks/usePayroll";
import { monthDays, monthEndPassed, usePayrollDischarge } from "@/features/payroll/hooks/usePayrollDischarge";
import payrollService from "@/services/payrollService";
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
  canEditPayroll?: boolean;
}

export function DischargePanel({ data, canEditPayroll = true }: DischargePanelProps) {
  return <DischargePanelView data={data} canEditPayroll={canEditPayroll} />;
}

function DischargePanelView({ data, canEditPayroll = true }: { data: DischargeHook; canEditPayroll?: boolean }) {
  const {
    period,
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

  // Compliance lock for this period: the server refuses build/approve/pay
  // while sealed; the badge makes that visible before the attempt.
  const lockQuery = useQuery({
    queryKey: ["payroll-period-lock", period.year, period.month],
    queryFn: () => payrollService.periodLock(period.year, period.month),
  });
  const periodLocked = Boolean(lockQuery.data?.locked);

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
          <div className="relative flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-line bg-accent-soft text-content-accent">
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
                {periodLocked ? (
                  <Badge variant="warning" className="rounded-full text-[10px] font-black" role="status">
                    <Lock size={10} className="me-1" aria-hidden />
                    {t("payroll.periodLocked")}
                  </Badge>
                ) : null}
                <Badge
                  variant="outline"
                  className="rounded-full border border-line bg-transparent text-[10px] font-black text-content-tertiary"
                  title={monthFinished ? t("payroll.dischargeApproveHint") : undefined}
                >
                  {monthFinished ? t("payroll.dischargeApproveNow") : t("payroll.dischargeApproveLater")}
                </Badge>
              </div>
            </div>

            {canEditPayroll ? (
              <div className="flex flex-wrap items-center gap-2 lg:gap-3">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void buildSheet()}
                  disabled={building || periodLocked}
                  title={periodLocked ? t("payroll.periodLocked") : undefined}
                  className="h-9 rounded-xl bg-accent font-black text-[11px] text-white hover:bg-accent-strong focus-visible:ring-2 focus-visible:ring-accent-500/60"
                >
                  {building ? t("payroll.dischargeBuilding") : t("payroll.dischargeBuildButton")}
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="border-t border-line bg-sunken/30 px-5 py-3 sm:px-6">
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
              canEditPayroll={canEditPayroll}
            />
          ))
        )}
      </div>
    </section>
  );
}

export default DischargePanel;
