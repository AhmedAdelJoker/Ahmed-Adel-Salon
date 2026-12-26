import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import { cn } from "@/lib/core/utils";
import { formatCount } from "@/features/inventory";
import type { CategoryAggregate } from "@/features/inventory";

interface CategoryChipsProps {
  /**
   * The category census of the rows the list shows.
   *
   * Counted from the same rows the table lists (the searched set), so a chip
   * can never promise more rows than the list delivers -- the "All" chip and
   * the category chips used to come from two different endpoints and
   * disagreed about the size of the shelf.
   */
  options: CategoryAggregate[];
  /** The selected category; "" means "all". */
  active: string;
  onChange: (category: string) => void;
  /** The size of the searched set, for the "All" chip. */
  totalCount: number;
}

/**
 * Category quick filters for the shelf view.
 *
 * The chips double as a census of the catalogue: the count next to each one
 * is how many active lines carry that category. Anonymous rows ("—") are
 * skipped -- a filter you cannot name is not a filter.
 */
export function CategoryChips({
  options,
  active,
  onChange,
  totalCount,
}: CategoryChipsProps) {
  const { t } = useTranslation("owner");
  const named = options.filter(
    (option) => option.category && option.category !== "—",
  );

  if (named.length === 0 && totalCount === 0) return null;

  const chip = (
    label: string,
    count: number,
    value: string,
    isActive: boolean,
  ) => (
    <button
      key={value || "__all__"}
      type="button"
      aria-pressed={isActive}
      onClick={() => onChange(isActive && value ? "" : value)}
      className={cn(
        "inline-flex h-10 items-center gap-1.5 rounded-2xl border px-3.5 text-[11px] font-bold transition-all duration-fast ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 motion-reduce:transition-none",
        isActive
          ? "border-line-accent bg-accent text-white shadow-elev1"
          : "border-line bg-raised text-content-secondary hover:border-line-accent hover:text-content-accent",
      )}
    >
      {isActive && <Check size={11} strokeWidth={3.5} aria-hidden />}
      <span className="max-w-[10rem] truncate">{label}</span>
      <span
        className={cn(
          "rounded-full border px-1.5 py-0.5 text-label-sm font-black tabular-nums leading-none",
          isActive
            ? "border-white/20 bg-white/10 text-white"
            : "border-line bg-inset text-content-tertiary",
        )}
      >
        {formatCount(count, 0)}
      </span>
    </button>
  );

  return (
    <div
      role="group"
      aria-label={t("inventory.categoryFilters")}
      className="flex flex-wrap items-center gap-2"
    >
      {chip(t("inventory.categoryAll"), totalCount, "", active === "")}
      {named.slice(0, 6).map((option) =>
        chip(option.category, option.count, option.category, active === option.category),
      )}
    </div>
  );
}

export default CategoryChips;
