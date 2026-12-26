/**
 * ReportShell — the standard frame for owner report surfaces.
 *
 * Every report page used to hand-roll its own header block (a gradient
 * "command header" on payroll/archive, a PageHeader on financial rules, a
 * bespoke sticky toolbar on daily summary) with different paddings,
 * weights and print behaviour. This owns the shared mechanics:
 *
 *   <ReportShell
 *     title={t("…title")}
 *     subtitle={t("…subtitle")}
 *     icon={Archive}
 *     actions={<>…export/print buttons…</>}
 *     toolbar={<>…period presets…</>}
 *   >
 *     …KPI strip, charts, tables…
 *   </ReportShell>
 *
 * - Header: one calm raised bar — icon chip, title (+ optional badge),
 *   subtitle, actions at the end. No gradient decoration, no eyebrow
 *   labels; the title carries the hierarchy.
 * - Toolbar: optional sticky control strip (period presets, view modes)
 *   that stays reachable while the report scrolls; hidden when printing.
 * - Print: actions never print; the header hides in print only when the
 *   page renders its own print title (`printHideHeader`).
 * - Layout comes from PageShell (`.erp-page-container`), so spacing rhythm
 *   matches every other route.
 */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/core/utils";
import { PageShell } from "@/components/shared/PageShell";

export interface ReportShellProps {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: LucideIcon;
  /** Small chip rendered next to the title (record counts, context…). */
  badge?: ReactNode;
  /** Header actions (export, print, refresh…). Never printed. */
  actions?: ReactNode;
  /** Optional sticky control strip under the header (period, views…). */
  toolbar?: ReactNode;
  /** Hide the header bar in print (pages with their own print title). */
  printHideHeader?: boolean;
  /** Constrain to the readable column (see PageShell). */
  contained?: boolean;
  className?: string;
  children: ReactNode;
}

export function ReportShell({
  title,
  subtitle,
  icon: Icon,
  badge,
  actions,
  toolbar,
  printHideHeader = false,
  contained = false,
  className,
  children,
}: ReportShellProps) {
  return (
    <PageShell contained={contained} className={className}>
      <header
        className={cn(
          "flex flex-col gap-3 rounded-2xl border border-line bg-raised p-4 shadow-soft sm:p-5",
          printHideHeader && "print:hidden",
        )}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            {Icon && (
              <span
                aria-hidden="true"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line-accent bg-accent-soft text-content-accent"
              >
                <Icon size={19} strokeWidth={2} />
              </span>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-xl font-bold leading-tight tracking-tight text-content sm:text-2xl">
                  {title}
                </h1>
                {badge}
              </div>
              {subtitle ? (
                <p className="mt-1 max-w-2xl text-sm font-medium leading-relaxed text-content-secondary">
                  {subtitle}
                </p>
              ) : null}
            </div>
          </div>

          {actions ? (
            <div className="flex flex-wrap items-center gap-2 print:hidden sm:justify-end">
              {actions}
            </div>
          ) : null}
        </div>
      </header>

      {toolbar ? (
        <div className="sticky top-2 z-10 rounded-2xl border border-line bg-raised/90 p-2 shadow-soft backdrop-blur print:hidden">
          {toolbar}
        </div>
      ) : null}

      {children}
    </PageShell>
  );
}

export default ReportShell;
