import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/core/utils";

interface CashboxPageHeaderProps {
  title: string;
  subtitle?: ReactNode;
  badge?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  className?: string;
}

/**
 * Page band for the vault — mockup version.
 *
 * A 48px indigo→violet icon tile with an emerald "live" pip, the title at
 * display strength and the subtitle on the same axis. The shell owns the only
 * `<h1>` on the screen, so this stays a styled `<p>`. Actions align on the
 * same baseline. Everything is a semantic token so the band follows the
 * app's theme and swappable accent.
 */
export function CashboxPageHeader({
  title,
  subtitle,
  icon: Icon,
  actions,
  className,
}: CashboxPageHeaderProps) {
  return (
    <div className={cn("cb-anim flex flex-col gap-4 md:flex-row md:items-center md:justify-between", className)}>
      <div className="flex min-w-0 items-center gap-4">
        <div className="relative shrink-0">
          <div aria-hidden className="cb-icon-tile flex h-12 w-12 items-center justify-center rounded-2xl text-white">
            {Icon ? <Icon size={22} strokeWidth={2} /> : null}
          </div>
          <span aria-hidden className="absolute -bottom-0.5 -end-0.5 h-3.5 w-3.5 rounded-full border-2 border-[var(--surface-canvas)] bg-emerald-500" />
        </div>
        <div className="min-w-0">
          <p className="truncate font-display text-2xl font-bold tracking-tight text-[var(--content-primary)]">{title}</p>
          {subtitle ? (
            <p className="mt-0.5 truncate text-sm font-semibold text-[var(--content-secondary)]">{subtitle}</p>
          ) : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export default CashboxPageHeader;
