import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";

import { PAYROLL_STATUS } from "@/features/payroll/payrollStatus";

/**
 * One status badge for the table, the staff cards and the insights panel.
 * It used to be copy-pasted in two components; the copies had already drifted
 * (one showed "draft" as "unknown").
 */
export function PayrollStatusBadge({ status, className }: { status?: string | null; className?: string }) {
  const { t } = useTranslation("owner");
  const normalized = String(status || "draft").toLowerCase();
  const config = PAYROLL_STATUS[normalized];

  if (!config) {
    return (
      <Badge variant="secondary" className={cn("h-6 rounded-full px-2.5 text-[10px] font-black", className)}>
        {status || t("payroll.unknownStatus")}
      </Badge>
    );
  }

  return (
    <Badge
      variant={config.variant}
      className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-black", className)}
    >
      <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", config.dot)} />
      {t(`payroll.${config.labelKey}`)}
    </Badge>
  );
}

export default PayrollStatusBadge;
