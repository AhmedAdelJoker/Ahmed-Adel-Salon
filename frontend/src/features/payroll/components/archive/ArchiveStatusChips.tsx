import { useTranslation } from "react-i18next";

import { cn } from "@/lib/core/utils";
import { statusIcon } from "@/features/payroll/payrollStatus";
import { archiveStatusLabel } from "@/features/payroll/archiveFormat";

/**
 * Status breakdown chips of the payroll archive (counts over the loaded set).
 *
 * Selection is reported through `onStatusChange` rather than the raw filters
 * setter, so the chips cannot mutate filters they do not own.
 */
export function ArchiveStatusChips({
  breakdown,
  activeStatus,
  onStatusChange,
}: {
  breakdown: Record<string, number>;
  activeStatus: string;
  onStatusChange: (status: string) => void;
}) {
  const { t } = useTranslation("owner");

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[11px] font-black uppercase tracking-[0.16em] text-content-tertiary">
        {t("payrollArch.status")}
      </span>
      {Object.entries(breakdown)
        .sort((a, b) => b[1] - a[1])
        .map(([s, count]) => {
          const ChipIcon = statusIcon(s);
          return (
            <button
              key={s}
              type="button"
              aria-pressed={activeStatus === s}
              onClick={() => onStatusChange(s)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                activeStatus === s
                  ? "border-line-accent bg-accent-soft text-content-accent"
                  : "border-line bg-raised text-content-secondary hover:border-line-strong hover:text-content",
              )}
            >
              {ChipIcon ? <ChipIcon size={11} aria-hidden /> : null}
              <span>{archiveStatusLabel(t, s)}</span>
              <span className="tabular-nums text-content-tertiary">{count}</span>
            </button>
          );
        })}
    </div>
  );
}
