import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { MetricCard, type MetricTone } from "@/components/shared/MetricCard";

export type KpiTint = "success" | "danger" | "info" | "warning" | "neutral";

export interface KpiTileProps {
  label: string;
  value: string;
  icon: LucideIcon;
  tint?: KpiTint;
  /**
   * Small context line under the value (derivable facts only).
   *
   * A node, not a string: the line often carries an amount, and an amount
   * needs its own LTR run — `dir="ltr"` on the whole line would drag the
   * Arabic label into a left-to-right paragraph.
   */
  context?: ReactNode;
}

/**
 * Daily-close KPI tile — now a thin wrapper over the shared MetricCard so
 * the daily summary, employee reports, payroll archive and operational
 * cockpit all render one identical tile. API preserved from the original
 * tile (label/value/icon/tint/context).
 */
export function KpiTile({
  label,
  value,
  icon,
  tint = "neutral",
  context,
}: KpiTileProps) {
  return (
    <MetricCard
      label={label}
      value={value}
      icon={icon}
      tone={tint as MetricTone}
      hint={context}
    />
  );
}

export default KpiTile;
