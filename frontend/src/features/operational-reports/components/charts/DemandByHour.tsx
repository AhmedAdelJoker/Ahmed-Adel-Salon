import { useTranslation } from "react-i18next";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatNumber } from "@/lib/core/utils";

import { OpEmpty } from "@/features/operational-reports/components/OpPrimitives";
import { CountTooltip } from "./ChartTooltips";

/** Demand by hour — from real booking times, not invoice creation times. */
export function DemandByHour({
  data,
  peakHour,
  unavailable,
  ariaLabel,
}: {
  data: Array<{ hour: string; count: number }>;
  peakHour?: string | null;
  unavailable?: boolean;
  ariaLabel?: string;
}) {
  const { t } = useTranslation("owner");

  if (unavailable) return <OpEmpty title={t("opRep.panel.unavailable")} />;
  if (!data.length || data.every((row) => row.count === 0)) {
    return <OpEmpty title={t("opRep.hourly.emptyTitle")} hint={t("opRep.hourly.emptyHint")} />;
  }

  const description = ariaLabel ?? t("opRep.charts.demandAria");

  return (
    <div>
      <div role="img" aria-label={description} className="h-[300px] w-full" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: 12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="8 8" vertical={false} stroke="var(--border)" opacity={0.5} />
            <XAxis
              dataKey="hour"
              axisLine={false}
              tickLine={false}
              interval={1}
              tick={{ fontSize: 10, fontWeight: 800, fill: "var(--text-content-secondary)" }}
              dy={8}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={34}
              allowDecimals={false}
              tick={{ fontSize: 10, fontWeight: 800, fill: "var(--text-content-secondary)" }}
            />
            <ReTooltip
              content={<CountTooltip valueLabel={t("opRep.hourly.appointments")} />}
              cursor={{ fill: "var(--border)", opacity: 0.25 }}
            />
            <Bar dataKey="count" name={t("opRep.hourly.appointments")} radius={[5, 5, 0, 0]} maxBarSize={20}>
              {data.map((row) => (
                <Cell
                  key={row.hour}
                  fill={peakHour && row.hour === peakHour ? "var(--chart-4)" : "var(--chart-1)"}
                  fillOpacity={peakHour && row.hour === peakHour ? 1 : 0.6}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>{description}</caption>
        <thead>
          <tr>
            <th scope="col">{t("opRep.charts.hour")}</th>
            <th scope="col">{t("opRep.hourly.appointments")}</th>
          </tr>
        </thead>
        <tbody>
          {data.filter((row) => row.count > 0).map((row) => (
            <tr key={row.hour}>
              <th scope="row">{row.hour}</th>
              <td>{formatNumber(row.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
