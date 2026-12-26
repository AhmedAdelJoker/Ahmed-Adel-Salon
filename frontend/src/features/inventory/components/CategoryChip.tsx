import { useTranslation } from "react-i18next";
import { cn } from "@/lib/core/utils";
import { getCategoryTone } from "@/features/inventory";

export interface CategoryChipProps {
  category?: string | null;
  className?: string;
}

/**
 * The category pill.
 *
 * One component for the card and the table. They used to be two different
 * products on one screen -- a coloured pill on the card, plain text in the
 * table -- so the same category read as two different things depending on the
 * view. The tone comes from the one surviving `getCategoryTone`.
 */
export function CategoryChip({ category, className }: CategoryChipProps) {
  const { t } = useTranslation("owner");
  const tone = getCategoryTone(category ?? "");
  const ToneIcon = tone.Icon;

  return (
    <span
      className={cn(
        "inline-flex max-w-[10rem] items-center gap-1 rounded-pill px-1.5 py-0.5 text-label-sm font-black",
        tone.iconClass,
        className,
      )}
    >
      <ToneIcon size={10} strokeWidth={2.5} aria-hidden />
      <span className="truncate">
        {category || t("inventory.categoryFallback")}
      </span>
    </span>
  );
}

export default CategoryChip;
