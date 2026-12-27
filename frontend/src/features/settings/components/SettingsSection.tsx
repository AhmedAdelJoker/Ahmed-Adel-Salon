import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/core/utils";

type SettingsSectionProps = {
  /** Stable heading id used by `aria-labelledby` on the section. */
  id?: string;
  icon: LucideIcon;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Optional node rendered at the end of the header row (badges, toggles…). */
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
};

/**
 * One titled block of a settings tab: icon tile, heading, subtitle and the
 * fields below, on the shared raised surface. Every tab groups its fields
 * through this component so section rhythm (header spacing, border, padding,
 * elevation) is defined once instead of per panel.
 */
export function SettingsSection({
  id,
  icon: Icon,
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
}: SettingsSectionProps) {
  const headingId = id ?? undefined;

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "overflow-hidden rounded-2xl border border-line bg-raised shadow-elev1",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/60 px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-accent"
            aria-hidden="true"
          >
            <Icon size={18} strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <h3
              id={headingId}
              // Focusable so search deep-links can move focus here; a plain
              // <h3> silently ignores .focus().
              tabIndex={headingId ? -1 : undefined}
              className="font-display text-[15px] font-bold leading-snug text-content"
            >
              {title}
            </h3>
            {subtitle ? (
              <p className="mt-0.5 text-[13px] leading-relaxed text-content-secondary">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
      <div className={cn("space-y-5 p-5 sm:p-6", bodyClassName)}>{children}</div>
    </section>
  );
}
