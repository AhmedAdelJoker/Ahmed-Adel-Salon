import { Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { Button } from "@/components/ui/button";
import { PAYROLL_CARD_SURFACE } from "@/features/payroll/payrollSurface";

export interface EmployeeFilterBannerProps {
  employeeIdFilter: string;
  employeeNameFilter: string;
  navigate: (to: string) => void;
}

/**
 * The employee-filter banner shown when the ledger is filtered to one employee
 * (deep-link from HR). Presentational - the page owns the filter state and
 * passes navigate (PYR-005 split; payroll convention: internal useTranslation).
 * The page keeps the `employeeIdFilter ? <Banner/> : null` ternary.
 */
export function EmployeeFilterBanner({ employeeIdFilter, employeeNameFilter, navigate }: EmployeeFilterBannerProps) {
  const { t } = useTranslation("owner");
  return (
    <PremiumCard
      className={`${PAYROLL_CARD_SURFACE} flex flex-col justify-between gap-3 border-line-accent bg-accent-soft/30 p-4 sm:flex-row sm:items-center`}
      animate={false}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-raised text-content-accent shadow-soft ring-1 ring-line-accent/40">
          <Users size={16} aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block text-[11px] font-black uppercase tracking-[0.16em] text-content-accent">{t("payroll.filterEmployeeTitle")}</span>
          <span className="mt-0.5 block truncate text-sm font-black text-content">
            {employeeNameFilter || t("payroll.employeeWithId", { id: employeeIdFilter })}
          </span>
        </span>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate(`/manager/hr?employeeId=${employeeIdFilter}`)}
          className="h-9 rounded-xl font-black"
        >
          {t("payroll.viewEmployee")}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => navigate("/owner/payroll")} className="h-9 rounded-xl font-black text-content-secondary hover:text-content">
          {t("payroll.clearFilter")}
        </Button>
      </div>
    </PremiumCard>
  );
}

export default EmployeeFilterBanner;