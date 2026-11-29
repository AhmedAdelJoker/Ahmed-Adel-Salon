import type { CSSProperties, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { TrendChip, type TrendDirection } from "@/features/cashbox/components/TrendChip";
import { cn } from "@/lib/core/utils";

export type KpiTone = "accent" | "success" | "danger" | "net" | "info" | "neutral";

interface KpiCardProps {
  label: string;
  value: ReactNode;
  icon: LucideIcon;
  tone?: KpiTone;
  /** Secondary line under the value — usually a cash / non-cash split. */
  hint?: ReactNode;
  /** Stagger for the entrance animation, in milliseconds. */
  delay?: number;
  /** Directional arrow chip next to the label. */
  trend?: TrendDirection;
}

/**
 * Premium stat tile — mockup version.
 *
 * A coloured gradient rule across the top, a small tinted icon chip, a strong
 * tabular figure and a cash / non-cash footnote. Every colour resolves through
 * the semantic tokens so the tile follows the swappable accent and theme.
 */
export function KpiCard({ label, value, icon: Icon, tone = "accent", hint, delay = 0, trend }: KpiCardProps) {
  const style: CSSProperties = { animationDelay: `${delay}ms` };
  return (
    <div
      style={style}
      className={cn("cb-anim cb-card cb-card-interactive relative min-w-0 overflow-hidden rounded-2xl p-5")}
    >
      <div aria-hidden className={cn("absolute inset-x-0 top-0 h-0.5 rounded-full", TOP_RULE[tone])} />
      <div className="flex min-w-0 items-center gap-2 text-[var(--content-tertiary)]">
        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", ICON_CHIP[tone])}>
          <Icon size={14} strokeWidth={2.2} aria-hidden />
        </span>
        <span className="truncate text-[12px] font-bold">{label}</span>
        {trend ? <TrendChip direction={trend} className="ms-auto" /> : null}
      </div>
      <p className="cb-number mt-3 truncate text-xl font-bold text-[var(--content-primary)]" dir="ltr" title={typeof value === "string" ? value : undefined}>
        {value}
      </p>
      {hint ? (
        <p className="mt-1.5 truncate text-[12px] font-semibold text-[var(--content-tertiary)]">{hint}</p>
      ) : null}
    </div>
  );
}

const TOP_RULE: Record<KpiTone, string> = {
  accent: "cb-top-accent",
  success: "cb-top-success",
  danger: "cb-top-danger",
  net: "cb-top-net",
  info: "cb-top-accent",
  neutral: "cb-top-accent",
};

const ICON_CHIP: Record<KpiTone, string> = {
  accent: "cb-tint-accent",
  success: "cb-tint-success",
  danger: "cb-tint-danger",
  net: "cb-tint-net",
  info: "cb-tint-info",
  neutral: "bg-[var(--surface-sunken)] text-[var(--content-secondary)]",
};

export default KpiCard;
