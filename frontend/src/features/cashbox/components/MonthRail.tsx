import { useEffect, useRef } from "react";
import { Check, CalendarDays } from "lucide-react";
import { cn } from "@/lib/core/utils";
import { formatMonthLabel, monthKey } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxMonthSummary } from "@/types/cashbox";

function compactMoney(value: number): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

interface MonthRailProps {
  months: CashboxMonthSummary[];
  selectedKey: string;
  onSelect: (year: number, month: number) => void;
  language: string;
  approvedLabel: string;
  emptyLabel: string;
  movementsLabel: (count: number) => string;
  groupLabel: string;
  currentMonth?: { year: number; month: number } | null;
  currentLabel?: string;
}

/**
 * Horizontal month chips for the vault ledger.
 *
 * Every chip carries its movement count, net flow and approval dot so the
 * owner can read the year at a glance instead of opening each month. Empty
 * months stay visible because the archive is continuous from the first
 * movement, but they are deliberately quieter.
 */
export function MonthRail({
  months,
  selectedKey,
  onSelect,
  language,
  approvedLabel,
  emptyLabel,
  movementsLabel,
  groupLabel,
  currentMonth = null,
  currentLabel,
}: MonthRailProps) {
  // Arrow navigation can select a chip outside the visible strip: bring it
  // back into view (`nearest` avoids any motion when it is already visible).
  const selectedRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedKey]);
  return (
    <div
      className="custom-scrollbar flex snap-x gap-2 overflow-x-auto pb-2"
      role="group"
      aria-label={groupLabel}
    >
      {months.map((row) => {
        const key = monthKey(row.year, row.month);
        const active = key === selectedKey;
        const empty = row.transaction_count === 0;
        const isCurrent =
          currentMonth != null &&
          currentMonth.year === row.year &&
          currentMonth.month === row.month;
        return (
          <button
            key={key}
            ref={active ? selectedRef : undefined}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(row.year, row.month)}
            className={cn(
              "min-w-[10.5rem] shrink-0 snap-start rounded-xl border px-3 py-2.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/40",
              active
                ? "border-accent-500/50 bg-accent-subtle text-content-accent"
                : "border-line bg-sunken/30 text-content-secondary hover:bg-sunken/60",
              empty && !active && "opacity-70",
            )}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-black">
                {formatMonthLabel(row.year, row.month, language)}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {isCurrent ? (
                  <span className="rounded-full border border-accent-500/30 bg-raised px-1.5 py-0.5 text-[9px] font-black text-content-accent">
                    {currentLabel ?? "•"}
                  </span>
                ) : null}
                {row.approved ? (
                  <span
                    role="img"
                    className="flex h-4 w-4 items-center justify-center rounded-full bg-success-bg text-success-content"
                    title={approvedLabel}
                    aria-label={approvedLabel}
                  >
                    <Check size={10} aria-hidden />
                  </span>
                ) : (
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-content-tertiary/40" />
                )}
              </span>
            </span>
            <span className="mt-1 block text-[10px] font-bold text-content-tertiary">
              {empty ? emptyLabel : movementsLabel(row.transaction_count)}
            </span>
            <span className="mt-0.5 flex items-center justify-between gap-2 text-[10px] font-bold">
              <span className="text-success-content" dir="ltr">{row.total_in > 0 ? `+${compactMoney(row.total_in)}` : compactMoney(row.total_in)}</span>
              <span className="text-danger-content" dir="ltr">{row.total_out > 0 ? `−${compactMoney(row.total_out)}` : compactMoney(row.total_out)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function MonthRailEmpty({ label }: { label: string }) {
  return (
    <div className="flex min-h-20 items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-sunken/20 text-[11px] font-bold text-content-tertiary">
      <CalendarDays size={14} aria-hidden />
      {label}
    </div>
  );
}

export default MonthRail;
