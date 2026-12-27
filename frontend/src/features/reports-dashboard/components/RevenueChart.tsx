import { Activity } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTranslation } from "react-i18next";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { formatCurrency } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import type { WeeklyRow } from "@/features/reports-dashboard/constants";
import { weeklyDayLabel } from "@/features/reports-dashboard/utils";

export interface RevenueChartProps {
  chartRows: WeeklyRow[];
  chartType: string;
  onChartTypeChange: (value: string) => void;
}

// `chartRows` is the backend's last-7-days series (`weekly_data`); it does
// not follow the KPI period selector, and the subtitle says so. The
// component used to accept `period`/`onPeriodChange` and ignore both,
// which made the chart look period-scoped when it was not.
export function RevenueChart({ chartRows, chartType, onChartTypeChange }: RevenueChartProps) {
  const { t, i18n } = useTranslation("owner");
  const revenueLabel = t("revenueChart.revenue");
  const appointmentsLabel = t("revenueChart.appointments");
  // The backend sends the ISO `date` beside the legacy Arabic `name`; the
  // axis and the accessible table must follow the active language.
  const locale = getIntlLocale(i18n.language);
  const rows = chartRows.map((row) => ({ ...row, label: weeklyDayLabel(row, locale) }));
  return (
    <ContentPanel className="xl:col-span-2 shadow-none rounded-xl" title={undefined} subtitle={undefined} actions={undefined}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-accent/10 text-accent">
            <Activity size={20} />
          </div>
          <div className="min-w-0">
            <h3 className="text-xl font-black tracking-tight text-content truncate">
              {t("revenueChart.title")}
            </h3>
            <p className="text-xs font-bold text-content-secondary truncate">
              {t("revenueChart.subtitle")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Select value={chartType} onValueChange={onChartTypeChange}>
            <SelectTrigger
              className="h-9 rounded-xl text-sm"
              aria-label={t("revenueChart.chartTypeLabel")}
            >
              <SelectValue placeholder={t("revenueChart.chartTypePlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="area">{t("revenueChart.area")}</SelectItem>
              <SelectItem value="bar">{t("revenueChart.bar")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="flex h-[360px] sm:h-[420px] min-h-[320px] items-center justify-center rounded-xl border border-dashed border-line text-[11px] font-bold text-content-secondary">
          {t("revenueChart.noData")}
        </div>
      ) : (
      <div className="h-[360px] sm:h-[420px] min-h-[320px]" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          {chartType === "area" ? (
            <AreaChart
              data={rows}
              margin={{ top: 10, right: 20, left: 0, bottom: 0 }}
              accessibilityLayer
            >
              <defs>
                <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--action-primary)" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="var(--action-primary)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorAppointments" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--info)" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="var(--info)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--line-subtle)" opacity={0.4} />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "var(--content-secondary)", fontSize: 12, fontWeight: 700 }}
                dy={10}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: "var(--content-secondary)", fontSize: 12, fontWeight: 600 }}
                tickFormatter={(value) => new Intl.NumberFormat(getIntlLocale(i18n.language), {
                  notation: "compact",
                  maximumFractionDigits: 0,
                }).format(Number(value) || 0)}
                orientation="left"
                width={50}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: "var(--radius-md)",
                  border: "1px solid var(--line-default)",
                  backgroundColor: "var(--surface-raised)",
                  boxShadow: "var(--elevation-2)",
                }}
                formatter={(value, name) => [
                  name === revenueLabel || name === "revenue" ? formatCurrency(value) : value,
                  name === revenueLabel || name === "revenue" ? revenueLabel : appointmentsLabel,
                ]}
                labelFormatter={(label) => label}
              />
              <Legend
                wrapperStyle={{ paddingTop: 20 }}
              />
              <Area
                type="monotone"
                dataKey="revenue"
                name={revenueLabel}
                stroke="var(--action-primary)"
                strokeWidth={3}
                fillOpacity={1}
                fill="url(#colorRevenue)"
                dot={false}
                activeDot={{ r: 6, strokeWidth: 2 }}
              />
              {rows.some((r) => r.appointments) && (
                <Area
                  type="monotone"
                  dataKey="appointments"
                  name={appointmentsLabel}
                  stroke="var(--info)"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  fillOpacity={0.4}
                  fill="url(#colorAppointments)"
                  dot={false}
                />
              )}
            </AreaChart>
          ) : (
            <BarChart
              data={rows}
              margin={{ top: 10, right: 20, left: 0, bottom: 0 }}
              layout="vertical"
              accessibilityLayer
            >
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--line-subtle)" opacity={0.4} />
              <XAxis
                type="number"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "var(--content-secondary)", fontSize: 12, fontWeight: 600 }}
                tickFormatter={(value) => new Intl.NumberFormat(getIntlLocale(i18n.language), {
                  notation: "compact",
                  maximumFractionDigits: 0,
                }).format(Number(value) || 0)}
              />
              <YAxis
                dataKey="label"
                type="category"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "var(--content-secondary)", fontSize: 12, fontWeight: 700 }}
                width={90}
                orientation="left"
                padding={{ top: 10, bottom: 10 }}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: "var(--radius-md)",
                  border: "1px solid var(--line-default)",
                  backgroundColor: "var(--surface-raised)",
                  boxShadow: "var(--elevation-2)",
                }}
                formatter={(value, name) => [
                  name === revenueLabel || name === "revenue" ? formatCurrency(value) : value,
                  name === revenueLabel || name === "revenue" ? revenueLabel : appointmentsLabel,
                ]}
              />
              <Legend wrapperStyle={{ paddingTop: 20 }} />
              <Bar dataKey="revenue" name={revenueLabel} fill="var(--action-primary)" radius={[0, 8, 8, 0]} maxBarSize={40} />
              {rows.some((r) => r.appointments) && (
                <Bar dataKey="appointments" name={appointmentsLabel} fill="var(--info)" radius={[0, 8, 8, 0]} maxBarSize={40} />
              )}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
      )}

      {/* Screen-reader and keyboard users get the same numbers as the chart:
          recharts draws paths, not data, so the values are repeated here as a
          real table (visually hidden, still in the accessibility tree). */}
      {rows.length > 0 && (
        <table className="sr-only">
          <caption>
            {t("revenueChart.title")} — {t("revenueChart.subtitle")}
          </caption>
          <thead>
            <tr>
              <th scope="col">{t("revenueChart.day")}</th>
              <th scope="col">{revenueLabel}</th>
              <th scope="col">{appointmentsLabel}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.date ?? row.name}>
                <th scope="row">{row.label}</th>
                <td>{formatCurrency(row.revenue)}</td>
                <td>{row.appointments.toLocaleString(getIntlLocale(i18n.language))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ContentPanel>
  );
}
