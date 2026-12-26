import { useId } from "react";
import { useTranslation } from "react-i18next";

import { DENSITIES, useAppearance, type Density } from "@/context/AppearanceContext";
import { cn } from "@/lib/core/utils";

/**
 * In-context density switch for the payroll screens.
 *
 * Density is a global, persisted preference (`AppearanceContext` writes
 * `[data-density]` on <html>); this control is the same preference surfaced
 * where the tables are, so the owner can tighten the payroll grid without
 * leaving the page for the appearance settings. It writes nothing itself —
 * every button just calls `setDensity`, and the token layer repaints.
 *
 * ARIA radiogroup with roving tabindex: only the selected option is in the
 * tab order, arrow keys move (and select), Home/End jump to the ends.
 */
export function PayrollDensityControl({ className }: { className?: string }) {
  const { t } = useTranslation("appearance");
  const { density, setDensity } = useAppearance();
  const groupId = useId();

  const focusOption = (option: Density) => {
    document.getElementById(`${groupId}-${option}`)?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent, active: Density) => {
    const index = DENSITIES.indexOf(active);
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = index + 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = index - 1;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = DENSITIES.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = DENSITIES[((nextIndex % DENSITIES.length) + DENSITIES.length) % DENSITIES.length];
    setDensity(next);
    requestAnimationFrame(() => focusOption(next));
  };

  return (
    <div
      role="radiogroup"
      aria-labelledby={groupId}
      className={cn(
        "inline-flex items-center gap-1 rounded-xl border border-line bg-sunken p-1 print:hidden",
        className,
      )}
    >
      <span id={groupId} className="sr-only">
        {t("sections.density.title")}
      </span>
      {DENSITIES.map((option) => {
        const selected = option === density;
        return (
          <button
            key={option}
            id={`${groupId}-${option}`}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            title={t(`densityOptions.${option}Hint`)}
            onClick={() => setDensity(option)}
            onKeyDown={(event) => handleKeyDown(event, option)}
            className={cn(
              "h-7 rounded-lg px-2.5 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
              selected
                ? "bg-raised text-content-accent shadow-soft"
                : "text-content-tertiary hover:text-content",
            )}
          >
            {t(`densityOptions.${option}`)}
          </button>
        );
      })}
    </div>
  );
}

export default PayrollDensityControl;
