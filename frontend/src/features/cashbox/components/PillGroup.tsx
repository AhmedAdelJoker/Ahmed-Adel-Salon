import type { ReactNode } from "react";
import { cn } from "@/lib/core/utils";

export interface PillGroupItem {
  id: string;
  label: ReactNode;
  /** Optional counter rendered after the label, e.g. row totals. */
  count?: number;
  /** Renders a thin divider before this item (used to detach "Custom"). */
  dividerBefore?: boolean;
}

interface PillGroupProps {
  items: PillGroupItem[];
  value: string;
  onChange: (id: string) => void;
  /** Accessible name for the group, e.g. the filter section title. */
  ariaLabel?: string;
  className?: string;
}

/**
 * Segmented pill group — mockup version.
 *
 * A sunken track with accent-filled active pill and a small count badge on the
 * selected tab. Native `<button>` semantics with `aria-pressed` keep every
 * control keyboard operable and state-announcing.
 */
export function PillGroup({ items, value, onChange, ariaLabel, className }: PillGroupProps) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn("flex max-w-full flex-wrap items-center gap-1 rounded-xl bg-[var(--surface-inset)] p-1", className)}
    >
      {items.map((item) => {
        const active = value === item.id;
        return (
          <span key={item.id} className="flex items-center gap-1">
            {item.dividerBefore ? <span aria-hidden className="mx-0.5 h-5 w-px bg-[var(--line-default)]" /> : null}
            <button
              type="button"
              aria-pressed={active}
              onClick={() => onChange(item.id)}
              className={cn(
                "cb-pill inline-flex h-auto items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-500)]/60",
                active
                  ? "cb-pill-active font-bold"
                  : "font-semibold text-[var(--content-secondary)]",
              )}
            >
              {item.label}
              {item.count !== undefined ? (
                <span className="rounded-md bg-white/20 px-1.5 py-0.5 text-[12px] font-bold tabular-nums text-white">
                  {item.count}
                </span>
              ) : null}
            </button>
          </span>
        );
      })}
    </div>
  );
}

export default PillGroup;
