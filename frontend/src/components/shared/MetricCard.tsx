/**
 * MetricCard — the one KPI tile for every report surface.
 *
 * Before this, five pages each hand-rolled the same tile with slightly
 * different type sizes, tints and hover behaviour (DailySummary KpiTile,
 * EmployeeReports KpiTile, PayrollArchive KpiCard, the operational
 * OpKpiCell, FinancialRules' CurrencyStatCards). They now all delegate
 * here, so a tile looks — and behaves — the same everywhere:
 *
 *   [icon chip]  Label                      [delta pill]
 *   1,250.00
 *   hint line
 *   [sparkline]
 *
 * Semantics kept from the strictest of the old tiles:
 * - `value: null` is "could not be computed" and renders an em dash, never
 *   a fake zero (the operational cockpit's rule).
 * - Money/number values render in an isolated LTR run (`dir="ltr"`) so a
 *   leading minus never lands on the wrong side in RTL paragraphs.
 * - `definition` is exposed to assistive tech and as a tooltip; the number
 *   itself stays the accessible name.
 * - Sparkline is decorative (`aria-hidden`): the figure next to it carries
 *   the information.
 *
 * Styling: calm surface — one raised card, tint lives only on the icon
 * chip, no gradient blobs, no whole-card status washes. Semantic tokens
 * only; logical spacing throughout.
 */
import type { ReactNode } from "react";
import { Info, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/core/utils";
import { Skeleton } from "@/components/ui/skeleton";

export type MetricTone =
  | "neutral"
  | "accent"
  | "success"
  | "danger"
  | "warning"
  | "info";

const TONE_CHIP: Record<MetricTone, string> = {
  neutral: "border-line bg-inset text-content-secondary",
  accent: "border-line-accent bg-accent-soft text-content-accent",
  success: "border-success-line bg-success-bg text-success-content",
  danger: "border-danger-line bg-danger-bg text-danger-content",
  warning: "border-warning-line bg-warning-bg text-warning-content",
  info: "border-info-line bg-info-bg text-info-content",
};

export interface MetricCardProps {
  label: ReactNode;
  /** Pre-formatted figure, or null/undefined for "not computable" (—). */
  value?: ReactNode;
  icon?: LucideIcon;
  tone?: MetricTone;
  /** Small context line under the value (counts, basis notes…). */
  hint?: ReactNode;
  /** Ready-made delta pill node (callers own sign/format/i18n). */
  delta?: ReactNode;
  /** Human definition of the measure (tooltip + screen-reader text). */
  definition?: string;
  /** Decorative trend bars; silent with fewer than 2 finite points. */
  sparkline?: number[];
  /** Extra content under the hint (e.g. an expandable definition). */
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  className?: string;
  /** When set, the card is a keyboard-focusable drill-down target. */
  onClick?: () => void;
}

function MetricSparkline({ values }: { values: number[] }) {
  const vals = values.filter((value) => Number.isFinite(value));
  if (vals.length < 2) return null;
  const max = Math.max(...vals, 1);
  const min = Math.min(...vals, 0);
  const span = max - min || 1;
  return (
    <div className="mt-2 flex h-8 items-end gap-[1px]" aria-hidden="true">
      {vals.map((value, index) => (
        <span
          key={index}
          className="min-w-[1px] flex-1 rounded-t-[1px] bg-current opacity-70"
          style={{
            height: `${Math.max(8, ((value - min) / span) * 100)}%`,
            opacity: 0.4 + (index / Math.max(1, vals.length - 1)) * 0.4,
          }}
        />
      ))}
    </div>
  );
}

export function MetricCard({
  label,
  value,
  icon: Icon,
  tone = "neutral",
  hint,
  delta,
  definition,
  sparkline,
  footer,
  size = "md",
  loading = false,
  className,
  onClick,
}: MetricCardProps) {
  if (loading) {
    return (
      <div
        className={cn(
          "min-w-0 rounded-2xl border border-line bg-raised p-4 shadow-soft",
          className,
        )}
        aria-busy="true"
      >
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-9 rounded-xl" />
          <Skeleton className="h-3 w-24" />
        </div>
        <Skeleton className="mt-4 h-7 w-32" />
        <Skeleton className="mt-2 h-3 w-20" />
      </div>
    );
  }

  const unknown = value === null || value === undefined;
  const labelText = typeof label === "string" ? label : undefined;

  return (
    <div
      {...(onClick
        ? {
            role: "button",
            tabIndex: 0,
            onClick: (event: React.MouseEvent) => {
              // The definition <details> inside stays a plain disclosure.
              if ((event.target as HTMLElement).closest("details")) return;
              onClick();
            },
            onKeyDown: (event: React.KeyboardEvent) => {
              if ((event.target as HTMLElement).closest("details")) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onClick();
              }
            },
          }
        : {})}
      className={cn(
        "group min-w-0 overflow-hidden rounded-2xl border border-line bg-raised p-4 shadow-soft transition-colors hover:border-line-strong print:break-inside-avoid",
        onClick &&
          "cursor-pointer hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {Icon && (
            <span
              aria-hidden="true"
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                TONE_CHIP[tone],
              )}
            >
              <Icon size={16} strokeWidth={2} />
            </span>
          )}
          <span
            className="truncate text-[11px] font-semibold text-content-secondary"
            title={definition ?? labelText}
          >
            {label}
          </span>
          {definition && (
            <>
              <Info
                size={13}
                className="shrink-0 text-content-tertiary"
                aria-hidden="true"
              />
              <span className="sr-only">{definition}</span>
            </>
          )}
        </div>
        {delta}
      </div>

      <div
        className={cn(
          "mt-2.5 truncate font-display font-bold leading-tight tracking-tight tabular-nums text-content",
          size === "lg" ? "text-2xl" : size === "sm" ? "text-lg" : "text-xl",
          unknown && "text-content-tertiary",
        )}
        title={
          typeof value === "string" || typeof value === "number"
            ? String(value)
            : labelText
        }
      >
        {unknown ? (
          "—"
        ) : typeof value === "string" || typeof value === "number" ? (
          <span dir="ltr">{value}</span>
        ) : (
          value
        )}
      </div>

      {hint ? (
        <div className="mt-1 truncate text-[11px] font-medium tabular-nums text-content-tertiary">
          {hint}
        </div>
      ) : null}

      {footer}

      {sparkline && <MetricSparkline values={sparkline} />}
    </div>
  );
}

export default MetricCard;
