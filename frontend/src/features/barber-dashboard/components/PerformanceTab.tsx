import { TrendingUp, BarChart3 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { KpiStrip } from "@/components/shared/DashboardKit";
import { formatCurrency } from "@/lib/core/utils";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from "recharts";
import { useAppLocale } from "@/hooks/useAppLocale";

interface PerformanceDatum {
  date: string;
  revenue: number;
  services: number;
  [key: string]: unknown;
}

interface PerformanceTabProps {
  performanceData: PerformanceDatum[];
  totalRevenue: number;
  totalServices: number;
}

export const PerformanceTab = ({ performanceData, totalRevenue, totalServices }: PerformanceTabProps) => {
  const { t } = useTranslation("dashboards");
  const { locale } = useAppLocale();
  return (
    <div className="space-y-4">
      {/* Performance Summary */}
      <KpiStrip
        gridClassName="grid-cols-3"
        items={[
          {
            key: "weekRevenue",
            label: t("barber.performance.weekRevenue"),
            value: formatCurrency(totalRevenue),
            icon: TrendingUp,
            tone: "accent",
          },
          {
            key: "weekServices",
            label: t("barber.performance.weekServices"),
            value: totalServices,
            tone: "success",
          },
          {
            key: "avgService",
            label: t("barber.performance.avgService"),
            value:
              totalServices > 0
                ? formatCurrency(totalRevenue / totalServices)
                : formatCurrency(0),
            tone: "info",
          },
        ]}
      />

      {/* Performance Chart */}
      <div className="rounded-2xl border border-line bg-raised p-5 shadow-soft">
        <h3 className="text-sm font-black text-content mb-4 flex items-center gap-2">
          <TrendingUp size={16} className="text-accent" /> {t("barber.performance.weekPerformance")}
        </h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={performanceData}>
              <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="opacity-10" />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10 }}
                tickFormatter={(v: string) =>
                  new Date(v).toLocaleDateString(locale, {
                    weekday: "short",
                  })
                }
              />
              <YAxis
                tick={{ fontSize: 10 }}
                tickFormatter={(value: number) => String(Math.round(Number(value) || 0))}
              />
              <Tooltip
                formatter={(value: number | string, name: string) =>
                  name === "revenue"
                    ? [formatCurrency(value), t("barber.performance.revenue")]
                    : [value, t("barber.performance.services")]
                }
                labelFormatter={(v: string) => new Date(v).toLocaleDateString(locale)}
              />
              <Area
                type="monotone"
                dataKey="revenue"
                stroke="var(--chart-2)"
                fill="var(--chart-2)"
                fillOpacity={0.15}
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="services"
                stroke="var(--chart-3)"
                fill="var(--chart-3)"
                fillOpacity={0.15}
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Services Bar Chart */}
      <div className="rounded-2xl border border-line bg-raised p-5 shadow-soft">
        <h3 className="text-sm font-black text-content mb-4 flex items-center gap-2">
          <BarChart3 size={16} className="text-success" /> {t("barber.performance.dailyServices")}
        </h3>
        <div className="h-48">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={performanceData}>
              <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="opacity-10" />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10 }}
                tickFormatter={(v: string) =>
                  new Date(v).toLocaleDateString(locale, {
                    weekday: "short",
                  })
                }
              />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip formatter={(value: number | string) => [value, t("barber.performance.serviceUnit")]} />
              <Bar dataKey="services" fill="var(--chart-3)" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
