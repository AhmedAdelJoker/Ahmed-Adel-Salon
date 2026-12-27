import { formatCurrency, formatNumber } from "@/lib/core/utils";

/** The shared money tooltip. */
export function MoneyTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ dataKey?: string; name?: string; value?: number; color?: string }>;
  label?: string | number;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-[190px] rounded-2xl border border-line bg-raised/95 p-3 shadow-premium backdrop-blur-md">
      <p className="mb-2 truncate text-[11px] font-black text-content-secondary">
        {label}
      </p>
      <div className="space-y-1.5">
        {payload.map((entry) => (
          <div key={entry.dataKey ?? entry.name} className="flex items-center justify-between gap-6">
            <span className="flex items-center gap-1.5 text-[11px] font-bold text-content-secondary">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color }}
                aria-hidden="true"
              />
              {entry.name}
            </span>
            <span className="text-[12px] font-black tabular-nums text-content">
              {formatCurrency(entry.value ?? 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A count tooltip — for the charts that count, not money. */
export function CountTooltip({
  active,
  payload,
  label,
  valueLabel,
}: {
  active?: boolean;
  payload?: Array<{ value?: number }>;
  label?: string | number;
  valueLabel: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-[150px] rounded-2xl border border-line bg-raised/95 p-3 shadow-premium backdrop-blur-md">
      <p className="mb-1 text-[11px] font-black text-content-secondary">{label}</p>
      <p className="text-[13px] font-black tabular-nums text-content">
        {valueLabel} {formatNumber(payload[0]?.value ?? 0)}
      </p>
    </div>
  );
}
