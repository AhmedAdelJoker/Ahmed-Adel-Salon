import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/core/utils";

export type KpiTint = "success" | "danger" | "info" | "warning" | "neutral";

const TINTS: Record<KpiTint, string> = {
  success: "border-success-line bg-success-bg text-success-content",
  danger: "border-danger-line bg-danger-bg text-danger-content",
  info: "border-info-line bg-info-bg text-info-content",
  warning: "border-warning-line bg-warning-bg text-warning-content",
  neutral: "border-line bg-inset text-content-secondary",
};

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
 * Premium KPI tile for the daily close report.
 * Fixed minimum height keeps the row of tiles optically aligned in both
 * directions and in light/dark themes. Icon chips and the value are sized
 * for premium scan-ability, and the context line carries the data-derived
 * chips (counts, open/closed splits).
 *
 * The tile never forces the page wider than the viewport: the value is
 * clipped rather than pushing a horizontal scrollbar onto a phone.
 */
export function KpiTile({
  label,
  value,
  icon: Icon,
  tint = "neutral",
  context,
}: KpiTileProps) {
  return (
    <div className="flex min-h-[7.25rem] min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-2xl border border-line bg-raised p-4 shadow-soft transition-shadow duration-base hover:border-line-strong hover:shadow-elev2 print:break-inside-avoid">
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
            TINTS[tint],
          )}
        >
          <Icon size={17} strokeWidth={2} />
        </span>
        <span className="min-w-0 text-[10px] font-black uppercase leading-snug tracking-widest text-content-tertiary">
          {label}
        </span>
      </div>
      <div className="min-w-0">
        <div
          className="truncate font-display text-lg font-bold leading-none tracking-tight text-content tabular-nums sm:text-xl"
          title={value}
        >
          {/* The amount is read left-to-right: in an RTL paragraph a leading
              minus sign lands on the wrong side of the number. */}
          <span dir="ltr">{value}</span>
        </div>
        {context ? (
          <div className="mt-1.5 truncate text-[10px] font-bold text-content-tertiary tabular-nums">
            {context}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default KpiTile;
