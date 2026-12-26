import type { ReactNode } from "react";
import { AlertTriangle, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";

/**
 * DashboardKit — the shared vocabulary of the five role dashboards
 * (owner cockpit × cashier desk × barber workstation × manager centre ×
 * accountant centre), so a number reads the same way on every surface:
 * a raised surface, hairline dividers, tabular figures, one accent for the
 * active state, and status colours only where they carry meaning.
 */

export interface DashboardErrorBannerProps {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

/** Inline load-failure strip: the numbers behind it may be stale, and this
 *  is what says so (instead of a toast that disappears or silent zeros). */
export function DashboardErrorBanner({
  message,
  onRetry,
  retryLabel,
  className,
}: DashboardErrorBannerProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-xl border border-danger/20 bg-danger-soft px-4 py-3 text-danger",
        className,
      )}
    >
      <AlertTriangle size={16} className="shrink-0" aria-hidden="true" />
      <p className="min-w-[200px] flex-1 text-xs font-bold">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="shrink-0">
          {retryLabel}
        </Button>
      )}
    </div>
  );
}

export interface KpiStripItem {
  key: string;
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  hint?: ReactNode;
  tone?: "default" | "accent" | "success" | "warning" | "danger" | "info";
  /** When set, the cell becomes a real button (drill-down to its detail surface). */
  onClick?: () => void;
}

const TONE_CLASSES: Record<NonNullable<KpiStripItem["tone"]>, string> = {
  default: "text-content-secondary",
  accent: "text-accent",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  info: "text-info",
};

export interface KpiStripProps {
  items: KpiStripItem[];
  /** Grid classes for the strip; defaults to 2-up on phones, 4-up on desktop. */
  gridClassName?: string;
  className?: string;
}

/**
 * One raised bar of KPI cells separated by hairlines — the strip that
 * replaces the row of shadowed stat cards on every dashboard. Values are
 * tabular; a missing figure is passed as "—" by the caller, never invented.
 */
export function KpiStrip({ items, gridClassName, className }: KpiStripProps) {
  return (
    <section
      className={cn(
        "grid overflow-hidden rounded-2xl border border-line bg-raised shadow-soft",
        gridClassName ?? "grid-cols-2 lg:grid-cols-4",
        className,
      )}
    >
      {items.map((item, index) => {
        const Icon = item.icon;
        const cellClassName = cn(
          "min-w-0 px-4 py-3.5",
          index > 0 && "border-s border-line",
        );
        const content = (
          <>
            <div className="flex items-center gap-1.5">
              {Icon && (
                <Icon
                  size={13}
                  className={cn("shrink-0", TONE_CLASSES[item.tone ?? "default"])}
                  aria-hidden="true"
                />
              )}
              <span className="truncate text-[11px] font-bold text-content-secondary">
                {item.label}
              </span>
            </div>
            <div className="mt-1 truncate text-lg font-black tabular-nums tracking-tight text-content xl:text-xl">
              {item.value}
            </div>
            {item.hint != null && (
              <div className="mt-0.5 truncate text-[11px] font-bold text-content-secondary">
                {item.hint}
              </div>
            )}
          </>
        );
        return item.onClick ? (
          <button
            key={item.key}
            type="button"
            onClick={item.onClick}
            className={cn(cellClassName, "w-full text-start transition-colors hover:bg-sunken/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50")}
          >
            {content}
          </button>
        ) : (
          <div key={item.key} className={cellClassName}>
            {content}
          </div>
        );
      })}
    </section>
  );
}

export interface DashboardSectionProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Drop the header/body padding for table-hosting sections. */
  noPadding?: boolean;
}

/** A titled cockpit panel: hairline header, quiet raised surface. */
export function DashboardSection({
  title,
  subtitle,
  icon: Icon,
  actions,
  children,
  className,
  noPadding = false,
}: DashboardSectionProps) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-2xl border border-line bg-raised shadow-soft",
        className,
      )}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="min-w-0">
            {title && (
              <h2 className="flex items-center gap-2 text-sm font-black text-content">
                {Icon && <Icon size={15} className="shrink-0 text-accent" aria-hidden="true" />}
                <span className="truncate">{title}</span>
              </h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-[11px] font-bold text-content-secondary">{subtitle}</p>
            )}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={noPadding ? undefined : "p-4"}>{children}</div>
    </section>
  );
}

/**
 * Download a dashboard snapshot as CSV (client-side, no server round trip).
 * A UTF-8 BOM keeps Arabic headers readable when the file opens in Excel.
 * Values are exported as plain numbers/strings — formatting (currency
 * symbols, locale digits) is a presentation concern and stays out of data.
 */
export function downloadDashboardCsv(
  filename: string,
  rows: Array<Array<string | number | null | undefined>>,
): void {
  const escapeCell = (value: string | number | null | undefined) => {
    const text = value == null ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = "﻿" + rows.map((row) => row.map(escapeCell).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
