import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/core/utils";

/**
 * Slim hairline stat strip — the shared replacement for rows of oversized
 * KPI cards on operational pages (Shade direction: one raised surface,
 * hairline dividers, tabular figures, no per-card color blocks).
 */
export interface StatStripItem {
  label: string;
  value: React.ReactNode;
  icon?: LucideIcon;
  tone?: "default" | "success" | "warning" | "danger" | "info";
  onClick?: () => void;
  ariaPressed?: boolean;
}

const TONE_CLASSES: Record<NonNullable<StatStripItem["tone"]>, string> = {
  default: "text-accent",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  info: "text-info",
};

export function StatStrip({ items }: { items: StatStripItem[] }) {
  return (
    <div className="flex flex-wrap rounded-2xl border border-line bg-raised shadow-sm">
      {items.map((item, index) => {
        const Icon = item.icon;
        const inner = (
          <>
            <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-content-secondary">
              {Icon && (
                <Icon
                  size={13}
                  aria-hidden="true"
                  className={cn("shrink-0", TONE_CLASSES[item.tone ?? "default"])}
                />
              )}
              <span className="truncate">{item.label}</span>
            </span>
            <span className="mt-0.5 block truncate text-lg font-black leading-tight tabular-nums text-content">
              {item.value}
            </span>
          </>
        );
        const className = cn(
          "min-w-[7.5rem] flex-1 px-3.5 py-2.5 first:rounded-s-2xl last:rounded-e-2xl",
          index > 0 && "border-s border-line/60",
        );
        return item.onClick ? (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            aria-pressed={item.ariaPressed}
            className={cn(
              className,
              "text-start transition-colors hover:bg-sunken/60 aria-pressed:bg-sunken/70 aria-pressed:shadow-inner-top focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50",
            )}
          >
            {inner}
          </button>
        ) : (
          <div key={item.label} className={className}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}

export default StatStrip;
