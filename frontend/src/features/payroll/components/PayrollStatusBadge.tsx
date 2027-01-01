import { AlertCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/core/utils";

import { PAYROLL_STATUS } from "@/features/payroll/payrollStatus";

/**
 * The one payroll status badge — table, staff cards, insights, discharge
 * sheets and the archive (it used to be copy-pasted in three components and
 * the copies had drifted: colours, wording and even the draft label).
 *
 * Every badge carries an icon next to its tinted label, so the status never
 * depends on colour alone. `label` lets a surface keep its own wording
 * (the archive page) without re-implementing the badge; `light` renders the
 * badge on the accent-gradient header of the payslip dialog.
 */
export function PayrollStatusBadge({
  status,
  className,
  label,
  light = false,
}: {
  status?: string | null;
  className?: string;
  label?: string;
  light?: boolean;
}) {
  const { t } = useTranslation("owner");
  const normalized = String(status || "draft").toLowerCase();
  const config = PAYROLL_STATUS[normalized];
  const text = label ?? (config ? t(`payroll.${config.labelKey}`) : status || t("payroll.unknownStatus"));
  const Icon = config?.icon ?? AlertCircle;

  if (light) {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-black text-white backdrop-blur-sm",
          className,
        )}
      >
        <Icon size={11} aria-hidden />
        {text}
      </span>
    );
  }

  if (!config) {
    return (
      <Badge variant="secondary" className={cn("h-6 rounded-full px-2.5 text-[10px] font-black", className)}>
        <Icon size={11} aria-hidden />
        {text}
      </Badge>
    );
  }

  return (
    <Badge
      variant={config.variant}
      className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-black", className)}
    >
      <Icon size={11} aria-hidden />
      <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", config.dot)} />
      {text}
    </Badge>
  );
}

export default PayrollStatusBadge;
