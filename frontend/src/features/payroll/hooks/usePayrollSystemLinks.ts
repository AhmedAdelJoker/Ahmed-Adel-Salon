import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Clock, TrendingDown, Users, Wallet } from "lucide-react";

import { formatCurrency } from "@/lib/core/utils";
import type { AdvanceRecord, PayrollSummary } from "@/types/payroll";
import { toNumber } from "./payrollMath";

export function usePayrollSystemLinks({
  employeesCount,
  advances,
  summary,
}: {
  employeesCount: number;
  advances: AdvanceRecord[];
  summary: PayrollSummary | null;
}) {
  const { t } = useTranslation("owner");
  return useMemo(() => {
    const advanceCount = advances.length;
    const unpaid = toNumber(summary?.unpaid_total);
    const paid = toNumber(summary?.paid_total);
    return [
      {
        label: t("payroll.sysHR"),
        icon: Users,
        desc: t("payroll.sysHRDesc", { count: employeesCount }),
        color: "bg-accent",
        href: "/manager/hr",
        badge: `${employeesCount}`,
      },
      {
        label: t("payroll.sysAttendance"),
        icon: Clock,
        desc: t("payroll.sysAttendanceDesc"),
        color: "bg-success",
        href: "/attendance",
        badge: t("payroll.recordsBadge", {
          count: toNumber(summary?.employees_count) || employeesCount,
        }),
      },
      {
        label: t("payroll.sysAdvances"),
        icon: TrendingDown,
        desc: advanceCount
          ? t("payroll.sysAdvancesPending", { count: advanceCount })
          : t("payroll.sysAdvancesNone"),
        color: "bg-danger",
        href: "/owner/payroll#advances",
        badge: `${advanceCount}`,
      },
      {
        label: t("payroll.sysCashbox"),
        icon: Wallet,
        desc:
          unpaid > 0
            ? t("payroll.sysCashboxUnpaid", { amount: formatCurrency(unpaid) })
            : t("payroll.sysCashboxPaid", { amount: formatCurrency(paid) }),
        color: "bg-warning",
        href: "/owner/cashbox",
        badge: unpaid > 0 ? t("payroll.remainingBadge") : t("payroll.completeBadge"),
      },
    ];
  }, [employeesCount, advances, summary, t]);
}
