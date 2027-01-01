import {
  BadgeCheck,
  Clock3,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";




import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  settlementApprovalLabel,
  settlementApprovalTone,
  settlementStatusLabel,
  settlementStatusTone,
  type SettlementApprovalStatus,
  type SettlementStatus,
} from "@/features/daily-summary/settlement";




import { cn, formatMoneyExact } from "@/lib/core/utils";


export function Money({
  value,
  className,
  exact: _exact = false,
}: {
  value: unknown;
  className?: string;
  exact?: boolean;
}) {
  // Settlement money is always cent-exact; `exact` stays accepted for
  // call-site compatibility and no longer changes formatting.
  return (
    <span dir="ltr" className={cn("tabular-nums", className)}>
      {formatMoneyExact(value)}
    </span>
  );
}

export function StatusBadge({
  status,
  labels,
}: {
  status: SettlementStatus;
  labels: ReturnType<typeof getDailySummaryLabels>;
}) {
  return (
    <Badge variant={settlementStatusTone(status)}>
      {settlementStatusLabel(status, labels)}
    </Badge>
  );
}

export function ApprovalBadge({
  status,
  labels,
}: {
  status: SettlementApprovalStatus;
  labels: ReturnType<typeof getDailySummaryLabels>;
}) {
  return (
    <Badge variant={settlementApprovalTone(status)}>
      {status === "approved" ? <BadgeCheck size={12} aria-hidden="true" /> : <Clock3 size={12} aria-hidden="true" />}
      {settlementApprovalLabel(status, labels)}
    </Badge>
  );
}
