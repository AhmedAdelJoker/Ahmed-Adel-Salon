import { useTranslation } from "react-i18next";
import { ArrowUpRight, Users, Wallet } from "lucide-react";

import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { cn, formatCurrency } from "@/lib/core/utils";
import { PayrollStatusBadge } from "@/features/payroll/components/PayrollStatusBadge";
import { PAYROLL_CARD_SURFACE } from "@/features/payroll/payrollSurface";
import type { PayrollRecord } from "@/types/payroll";
import type { EmployeeRecord } from "@/types/employee";

type StaffSnapshotProps = {
  employees: EmployeeRecord[];
  /**
   * The period's payslips, keyed by employee id.
   *
   * This used to be the current page of the table, so every employee outside
   * that page was shown a 0.00 net although their payslip exists.
   */
  recordsByEmployee: Map<string, PayrollRecord>;
  /**
   * The pending advances of each employee.
   *
   * The cards used to sum the advances themselves; the map is built once, so
   * a card and the advance form cannot show two different totals.
   */
  advancesByEmployee: Map<string, number>;
  employeeIdFilter: string | null;
  showAllStaff: boolean;
  setShowAllStaff: React.Dispatch<React.SetStateAction<boolean>>;
  navigate: (to: string) => void;
};

/**
 * A per-person snapshot of the run. The table answers "what do I owe"; this
 * answers "how is each person doing" — their base, their computed net, their
 * pending advance and whether their slip has left the cashbox.
 */
export default function StaffSnapshot({
  employees,
  recordsByEmployee,
  advancesByEmployee,
  employeeIdFilter,
  showAllStaff,
  setShowAllStaff,
  navigate,
}: StaffSnapshotProps) {
  const { t } = useTranslation("owner");
  const visible = showAllStaff ? employees : employees.slice(0, 10);

  return (
    <section aria-label={t("payroll.staffTitle")} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-inset text-content-accent">
            <Users size={16} strokeWidth={2.2} aria-hidden />
          </span>
          <div>
            <h2 className="font-display text-sm font-black text-content">{t("payroll.staffTitle")}</h2>
            <p className="text-[10px] font-bold tabular-nums text-content-tertiary">
              {t("payroll.staffHint", { count: employees.length })}
            </p>
          </div>
        </div>
        {employees.length > 10 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowAllStaff((value) => !value)}
            className="h-8 rounded-xl text-[11px] font-black"
            aria-expanded={showAllStaff}
          >
            {showAllStaff ? t("payroll.showLess") : t("payroll.showAll", { count: employees.length - 10 })}
          </Button>
        ) : null}
      </div>

      {employees.length === 0 ? (
        <EmptyState
          variant="section"
          icon={Users}
          title={t("payroll.staffTitle")}
          message={t("payroll.noStaff")}
        />
      ) : (
        <div
          className={cn(
            "flex gap-3 overflow-x-auto pb-2 custom-scrollbar",
            showAllStaff
              ? "grid grid-cols-1 overflow-visible sm:grid-cols-2 xl:grid-cols-4"
              : "sm:grid sm:grid-cols-2 xl:grid-cols-4 xl:overflow-visible",
          )}
        >
          {visible.map((employee) => {
            const employeeId = String(employee.id ?? employee.employee_id ?? "");
            const row = recordsByEmployee.get(employeeId);
            const isFiltered = String(employeeIdFilter) === employeeId;
            const pendingAdvance = advancesByEmployee.get(employeeId) || 0;
            const name = String(employee.full_name || employee.fullName || employee.name || "—");

            return (
              <div
                key={employeeId}
                role="button"
                tabIndex={0}
                onClick={() =>
                  navigate(`/owner/payroll?employeeId=${employeeId}&employeeName=${encodeURIComponent(name)}`)
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    navigate(`/owner/payroll?employeeId=${employeeId}&employeeName=${encodeURIComponent(name)}`);
                  }
                }}
                aria-label={name}
                className={cn(
                  PAYROLL_CARD_SURFACE,
                  "group relative min-h-44 min-w-[220px] shrink-0 cursor-pointer p-4 transition-all duration-200 hover:border-line-accent hover:shadow-premium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60 motion-reduce:transition-none lg:min-w-0",
                  isFiltered && "border-line-accent bg-accent-soft/40 ring-2 ring-accent-500/40",
                )}
              >
                <ArrowUpRight
                  size={13}
                  aria-hidden
                  className="absolute end-3 top-3 text-content-tertiary opacity-0 transition-opacity duration-200 group-hover:opacity-100"
                />

                <div className="flex items-center gap-3">
                  <EmployeeAvatar
                    imageUrl={employee.profile_image_url || employee.profileImageUrl}
                    name={name}
                    size="lg"
                    shape="rounded"
                    status={employee.status || (employee.is_active ? "active" : null)}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-black text-content">{name}</div>
                    <div className="truncate text-[10px] font-bold uppercase tracking-wide text-content-tertiary">
                      {String(employee.job_title || employee.jobTitle || t("payroll.employeeShort"))}
                    </div>
                    <div className="mt-1">
                      <PayrollStatusBadge status={String(row?.status || "draft")} className="h-5 px-2 text-[9px]" />
                    </div>
                  </div>
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
                  <div>
                    <dt className="text-[9px] font-black text-content-tertiary">{t("payroll.baseLabel")}</dt>
                    <dd className="text-xs font-black tabular-nums text-content" dir="ltr">
                      {formatCurrency(employee.base_salary)}
                    </dd>
                  </div>
                  <div className="text-end">
                    <dt className="text-[9px] font-black text-content-tertiary">{t("payroll.netLabel")}</dt>
                    <dd className="text-xs font-black tabular-nums text-content-accent" dir="ltr">
                      {formatCurrency(row?.net_salary ?? 0)}
                    </dd>
                  </div>
                </dl>

                {pendingAdvance > 0 ? (
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-warning-line bg-warning-bg px-2 py-1 text-[9px] font-black tabular-nums text-warning-content">
                    <Wallet size={10} aria-hidden />
                    <span dir="ltr">{t("payroll.pendingAdvanceShort", { amount: formatCurrency(pendingAdvance) })}</span>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
