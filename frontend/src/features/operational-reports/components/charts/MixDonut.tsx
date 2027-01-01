import { useTranslation } from "react-i18next";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
} from "recharts";

import { CHART_COLORS } from "@/lib/core/chart";
import { formatCurrency } from "@/lib/core/utils";

import type { NamedAmount } from "@/features/operational-reports/types";
import { OpEmpty, OpStatBar } from "@/features/operational-reports/components/OpPrimitives";
import { MoneyTooltip } from "./ChartTooltips";

/** A donut with its legend beside it — used for costs and payment methods. */
export function MixDonut({
  items,
  total,
  centerLabel,
  emptyTitle,
  unavailable,
  otherLabel,
  ariaLabel,
  onSliceClick,
}: {
  items: NamedAmount[];
  total: number;
  centerLabel: string;
  emptyTitle: string;
  unavailable?: boolean;
  otherLabel?: string;
  ariaLabel?: string;
  /** Clicking a slice drills into its ledger. */
  onSliceClick?: (item: NamedAmount) => void;
}) {
  const { t } = useTranslation("owner");

  if (unavailable) return <OpEmpty title={t("opRep.panel.unavailable")} />;
  const positive = items.filter((item) => item.value > 0);
  if (!positive.length || total <= 0) return <OpEmpty title={emptyTitle} />;

  // The old donut showed the top eight and dropped the rest, so its legend
  // never added up to 100%. The remainder now has its own "other" slice.
  const sorted = [...positive].sort((a, b) => b.value - a.value);
  const head = sorted.slice(0, 7);
  const tail = sorted.slice(7);
  const chartItems = head.map((item) => ({
    ...item,
    label: item.label ?? t(item.labelKey),
  }));
  if (tail.length) {
    chartItems.push({
      key: "__other",
      labelKey: "opRep.methods.other",
      label: otherLabel ?? t("opRep.methods.other"),
      value: tail.reduce((sum, item) => sum + item.value, 0),
    });
  }
  const sum = chartItems.reduce((value, item) => value + item.value, 0);
  const description = ariaLabel ?? centerLabel;

  return (
    <div>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div role="img" aria-label={description} className="relative h-[240px] w-full shrink-0 sm:w-[240px]" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={chartItems}
                innerRadius={72}
                outerRadius={104}
                paddingAngle={3}
                dataKey="value"
                nameKey="label"
                strokeWidth={0}
                cursor={onSliceClick ? "pointer" : undefined}
                onClick={
                  onSliceClick
                    ? (_data, index) => {
                        const item = chartItems[index];
                        if (item) onSliceClick(item);
                      }
                    : undefined
                }
              >
                {chartItems.map((item, index) => (
                  <Cell key={item.key} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                ))}
              </Pie>
              <ReTooltip content={<MoneyTooltip />} />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[11px] font-black text-content-secondary">{centerLabel}</span>
            <span className="max-w-[150px] truncate-1 text-base font-black tabular-nums text-content">
              {formatCurrency(total)}
            </span>
          </div>
        </div>

        <div className="w-full space-y-2">
          {chartItems.map((item, index) => (
            <OpStatBar
              key={item.key}
              label={item.label}
              value={item.value}
              max={chartItems[0]?.value ?? 1}
              color={CHART_COLORS[index % CHART_COLORS.length]}
              trailing={`${formatCurrency(item.value)} • ${Math.round((item.value / sum) * 100)}%`}
            />
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>{description}</caption>
        <thead>
          <tr>
            <th scope="col">{t("opRep.charts.category")}</th>
            <th scope="col">{t("opRep.history.thValue")}</th>
          </tr>
        </thead>
        <tbody>
          {chartItems.map((item) => (
            <tr key={item.key}>
              <th scope="row">{item.label}</th>
              <td>
                {formatCurrency(item.value)} ({Math.round((item.value / sum) * 100)}%)
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
