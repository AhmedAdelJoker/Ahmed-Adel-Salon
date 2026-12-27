import { AlertTriangle, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn, formatCurrency, formatMoneyExact, formatNumber } from "@/lib/core/utils";
import { MetricCard } from "@/components/shared/MetricCard";

/**
 * The small, reusable pieces every operational panel is built from.
 *
 * Two rules they all follow:
 *  - a figure the server could not produce renders as an em dash with the
 *    reason under it, never as a confident zero;
 *  - a section that failed says so in place, instead of disappearing and
 *    leaving a hole in the layout.
 */

/** A section frame: title, optional subtitle, optional actions, and a body. */
export function OpPanel({
  title,
  subtitle,
  actions,
  icon: Icon,
  unavailable = false,
  className,
  bodyClassName,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  icon?: LucideIcon;
  unavailable?: boolean;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation("owner");

  return (
    <section
      className={cn(
        "group relative overflow-hidden rounded-2xl border border-line bg-raised shadow-soft",
        className,
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-5 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {Icon && <Icon size={16} className="shrink-0 text-content-secondary" aria-hidden="true" />}
          <div className="min-w-0">
            <h3 className="truncate text-[13px] font-black text-content" title={title}>{title}</h3>
            {subtitle && !unavailable && (
              <p className="mt-0.5 truncate text-[11px] font-bold text-content-secondary" title={subtitle}>{subtitle}</p>
            )}
          </div>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </header>

      {unavailable ? (
        <div className="flex flex-col items-center gap-2.5 px-5 py-12 text-center">
          <AlertTriangle size={26} className="text-warning" aria-hidden="true" />
          <p className="text-[13px] font-black text-content">{t("opRep.panel.unavailable")}</p>
          <p className="max-w-sm text-[11px] font-bold leading-relaxed text-content-secondary">{t("opRep.panel.unavailableHint")}</p>
        </div>
      ) : (
        <div className={cn("space-y-3 p-5", bodyClassName)}>{children}</div>
      )}
    </section>
  );
}

/**
 * One headline figure.
 *
 * `value` may be `null`, which means "the server could not compute it" — that
 * renders as an em dash, not as a zero. `definition` is the human explanation
 * of the measure, kept next to the number so nobody has to guess what it means.
 *
 * Rendered through the shared MetricCard (one KPI tile system-wide); this
 * wrapper only owns the operational formatting rules (money/percent,
 * inverted deltas for expense-like measures, the expandable definition).
 */
export function OpKpiCell({
  label,
  value,
  delta,
  icon: Icon,
  money = false,
  percent = false,
  hint,
  definition,
  invertDelta = false,
  accent = "muted",
  series,
  size = "md",
  onClick,
}: {
  label: string;
  value: number | null | undefined;
  delta?: number | null;
  icon?: LucideIcon;
  money?: boolean;
  percent?: boolean;
  hint?: string;
  definition?: string;
  invertDelta?: boolean;
  accent?: "muted" | "accent" | "success" | "danger" | "warning";
  series?: number[];
  size?: "sm" | "md" | "lg";
  /** When set, the tile is a keyboard-focusable drill-down target. */
  onClick?: () => void;
}) {
  const { t } = useTranslation("owner");
  const unknown = value === null || value === undefined;
  const positive = delta !== null && delta !== undefined ? (invertDelta ? delta <= 0 : delta >= 0) : null;

  const formatted = unknown
    ? null
    : money
      ? formatCurrency(value)
      : percent
        ? `${Number(value).toFixed(1)}%`
        : formatNumber(value);

  const deltaPill = positive !== null ? (
    // `dir="ltr"` on the chip: in an RTL paragraph the minus sign of
    // "-32.7%" would otherwise render on the far side of the number and
    // read as "32.7%-".
    <span
      dir="ltr"
      className={cn(
        "shrink-0 text-[11px] font-black tabular-nums",
        positive ? "text-success" : "text-danger",
      )}
      aria-label={t("opRep.definitions.delta", { value: `${delta?.toFixed(1)}%` })}
    >
      {delta !== undefined && delta !== null ? `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%` : ""}
    </span>
  ) : undefined;

  return (
    <MetricCard
      label={label}
      value={formatted}
      icon={Icon}
      tone={accent === "muted" ? "neutral" : accent}
      hint={hint}
      delta={deltaPill}
      size={size}
      onClick={onClick}
      sparkline={series}
      footer={
        definition ? (
          <details className="mt-1 text-[11px] font-bold text-content-secondary">
            <summary className="w-fit cursor-pointer list-none underline-offset-2 hover:text-content hover:underline">
              {t("opRep.definitions.open")}
            </summary>
            <p className="mt-1 max-w-xs leading-relaxed text-content-secondary">{definition}</p>
          </details>
        ) : undefined
      }
    />
  );
}

/** A labelled horizontal bar — the workhorse of the ranking panels. */
export function OpStatBar({
  label,
  value,
  max,
  color,
  trailing,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
  trailing?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(2, (value / max) * 100)) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-xs font-black text-content">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
          <span className="truncate-1">{label}</span>
        </span>
        <span className="shrink-0 text-xs font-black tabular-nums text-content">{trailing}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-sunken">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

/** The empty state for a panel that loaded fine but has nothing to show. */
export function OpEmpty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <p className="text-[12px] font-black text-content">{title}</p>
      {hint && <p className="max-w-sm text-[11px] font-bold text-content-secondary">{hint}</p>}
    </div>
  );
}

/**
 * A notice that the range holds more data than the page fetched.
 *
 * The old report capped its own reads without saying so, so a busy month
 * looked like a quiet one. This says it out loud.
 */
export function OpTruncationNotice({ rows, total }: { rows: number; total: number }) {
  const { t } = useTranslation("owner");
  if (!total || rows >= total) return null;
  return (
    <p className="mt-2 flex items-start gap-1.5 text-[11px] font-bold text-warning">
      <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
      {t("opRep.truncated", { rows, total })}
    </p>
  );
}

/**
 * The revenue bridge.
 *
 * Shows why "sum of the team" and "net sales" are not the same when a period
 * contains products, free lines or invoices without a named performer — and
 * states the reconciliation instead of leaving the reader to guess.
 */
/**
 * A professional data table: rounded frame, divide lines, hover row on the
 * light palette, transparent divider on dark. The same shell is used by the
 * ledger and the staff table so both tabs look like pages of a system.
 */
export function OpTable({
  className,
  children,
  stickyHeader = true,
}: {
  className?: string;
  children: React.ReactNode;
  stickyHeader?: boolean;
}) {
  const tableClass =
    "w-full table-auto border-collapse rounded-3xl bg-raised shadow-soft overflow-hidden divide-y divide-border";
  const wrapperClass = cn(
    "relative -my-2",
    "overflow-hidden rounded-3xl",
  );
  void stickyHeader;
  return (
    <div className={wrapperClass}>
      <div className={className}>
        <table className={tableClass}>
          {children}
        </table>
      </div>
    </div>
  );
}

export function RevenueBridge({
  gross,
  discount,
  tax,
  net,
  products,
  staff,
  unattributed,
  difference,
  unavailable,
}: {
  gross: number;
  discount: number;
  tax: number;
  net: number;
  products: number;
  staff: number;
  unattributed: number;
  difference: number;
  unavailable?: boolean;
}) {
  const { t } = useTranslation("owner");
  if (unavailable) return <OpEmpty title={t("opRep.panel.unavailable")} />;

  const reconciled = Math.abs(unattributed - products) < 0.02 && Math.abs(difference) < 0.02;

  const cells = [
    { label: t("opRep.bridge.gross"), value: gross },
    { label: t("opRep.bridge.discount"), value: discount },
    { label: t("opRep.bridge.tax"), value: tax },
    { label: t("opRep.bridge.net"), value: net },
    { label: t("opRep.bridge.products"), value: products },
    { label: t("opRep.bridge.unattributed"), value: unattributed },
  ];

  return (
    <div className="space-y-3 rounded-xl border border-line bg-sunken/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[11px] font-black text-content">{t("opRep.bridge.title")}</h4>
        <span
          className={cn(
            "rounded-full px-3 py-1 text-[11px] font-black",
            reconciled ? "bg-success-bg text-success-content" : "bg-warning-bg text-warning-content",
          )}
        >
          {reconciled ? t("opRep.bridge.reconciles") : t("opRep.bridge.difference", { amount: formatMoneyExact(difference) })}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {cells.map((cell) => (
          <div key={cell.label} className="rounded-lg border border-line bg-raised px-3 py-2">
            <dt className="truncate text-[11px] font-bold text-content-secondary">{cell.label}</dt>
            <dd className="mt-0.5 text-xs font-black tabular-nums text-content">{formatMoneyExact(cell.value)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[11px] font-bold leading-relaxed text-content-secondary">
        {t("opRep.bridge.note", { staff: formatMoneyExact(staff), net: formatMoneyExact(net) })}
      </p>
    </div>
  );
}
