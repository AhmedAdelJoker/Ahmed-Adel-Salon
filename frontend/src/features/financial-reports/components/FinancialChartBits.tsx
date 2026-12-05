import { formatCurrency } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";

export interface TooltipEntry {
  name?: string;
  value?: number | string | null;
  color?: string;
  payload?: { name?: string; fill?: string };
}

export function FinanceTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
}) {
  const { t } = useTranslation("owner");
  if (!active || !payload || payload.length === 0) return null;
  const title = label || payload[0]?.name || payload[0]?.payload?.name || t("finFeat.tooltip.fallbackTitle");
  const available = payload.filter((entry) => entry.value != null);
  if (available.length === 0) {
    return (
      <div className="min-w-[180px] rounded-2xl border border-line bg-raised/95 p-4 text-label-sm font-bold text-content-secondary shadow-premium backdrop-blur-md">
        <p>{title}</p>
        <p className="mt-1 text-content-tertiary">{t("finRep.forecast.monthlyUnavailable")}</p>
      </div>
    );
  }
  return (
    <div className="min-w-[180px] rounded-2xl border border-line bg-raised/95 p-4 shadow-premium backdrop-blur-md">
      <p className="mb-2 text-label-sm font-bold text-content-secondary">{title}</p>
      <div className="space-y-1.5">
        {available.map((entry, index) => (
          <div key={index} className="flex items-center justify-between gap-6">
            <div className="flex min-w-0 items-center gap-2">
              <div
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color || entry.payload?.fill || "var(--chart-2)" }}
              />
              <span className="truncate text-xs font-bold text-content-secondary">{entry.name}</span>
            </div>
            <span className="shrink-0 text-sm font-bold tabular-nums text-content">
              {formatCurrency(entry.value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
