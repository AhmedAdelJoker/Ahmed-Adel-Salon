import type { ReactNode } from "react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/core/utils";

export type TrendDirection = "up" | "down" | "flat";

interface TrendChipProps {
  /** Direction of the counter being summarised. */
  direction: TrendDirection;
  /** Optional short label, when the surface has room. */
  label?: ReactNode;
  className?: string;
}

/**
 * Decorative directional arrow for trend-bearing surfaces — the KPI strip
 * and the hero flow strip. Honest by construction: "up" is a positive
 * counter, "down" a negative one, "flat" the zero state.
 */
export function TrendChip({ direction, label, className }: TrendChipProps) {
  const tone =
    direction === "up"
      ? "bg-success-bg border-success-line text-success-content"
      : direction === "down"
        ? "bg-danger-bg border-danger-line text-danger-content"
        : "bg-sunken border-line text-content-tertiary";
  const Icon = direction === "up" ? TrendingUp : direction === "down" ? TrendingDown : Minus;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-black",
        tone,
        className,
      )}
    >
      <Icon size={10} strokeWidth={2.2} />
      {label}
    </span>
  );
}

export default TrendChip;
