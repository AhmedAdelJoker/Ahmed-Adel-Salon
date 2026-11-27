import { BarChart3 } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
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
import { formatCurrency, formatNumber } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";

interface SalesChartRow {
  employee_id: number;
  employee_name: string;
  sales: number;
  commission?: number;
  service_count?: number;
  invoice_count?: number;
  avg_ticket?: number;
  top_service_name?: string | null;
}

const BAR_COLORS = ["var(--primary)", "var(--warning)", "var(--success)", "var(--accent-200)", "var(--info)", "var(--danger)"];

function shortName(name: string, max = 14) {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

/** Horizontal bar comparison of top employees by sales — full tooltip
 *  carries the employee's whole snapshot on hover. Mirrored for RTL. */
export function SalesChart({ rows }: { rows: SalesChartRow[] }) {
  const { t } = useTranslation("owner");
  const data = rows.slice(0, 8).map((r) => ({
    name: shortName(r.employee_name),
    fullName: r.employee_name,
    sales: Number(r.sales) || 0,
  }));

  if (!data.length) {
    return (
      <div className="h-[280px] sm:h-[320px]">
        <EmptyState variant="section" icon={BarChart3} title={t("empReports.noDataTitle")} message={t("empReports.noDataSub")} />
      </div>
    );
  }

  const max = Math.max(...data.map((d) => d.sales), 1);
  return (
    <div className="h-[280px] sm:h-[320px] min-h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 5, right: 14, left: 12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" opacity={0.4} />
          <XAxis
            type="number"
            reversed
            domain={[0, max]}
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--text-content-secondary)", fontSize: 11, fontWeight: 600 }}
            tickFormatter={(v) => formatCurrency(v)}
          />
          <YAxis dataKey="name" type="category" orientation="right" axisLine={false} tickLine={false} tick={{ fill: "var(--text-content-secondary)", fontSize: 12, fontWeight: 700 }} width={110} />
          <ReTooltip
            cursor={{ stroke: "var(--primary)" }}
            contentStyle={{ borderRadius: "12px", border: "1px solid var(--border)", backgroundColor: "var(--bg-raised)", boxShadow: "var(--shadow-premium)", fontWeight: 800, padding: 0 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0]?.payload as { fullName: string } & Record<string, any>;
              if (!d) return null;
              return (
                <div className="min-w-[230px] p-3 sm:p-4">
                  <div className="text-[11px] font-black text-content-secondary uppercase tracking-widest">{d.fullName}</div>
                  <div className="mt-1 space-y-0.5">
                    <Row label={t("empReports.totalSales")} value={formatCurrency(Number(d.sales) || 0)} color="text-success" />
                    {d.top_service_name ? (
                      <Row label={t("empReports.topService")} value={String(d.top_service_name)} color="text-primary" />
                    ) : null}
                    <Row label={t("empReports.thAvgInvoice")} value={formatCurrency(Number(d.avg_ticket) || 0)} />
                    <Row label={t("empReports.csvServices")} value={formatNumber(Number(d.service_count) || 0)} />
                    <Row label={t("empReports.csvInvoices")} value={formatNumber(Number(d.invoice_count) || 0)} />
                  </div>
                </div>
              );
            }}
          />
          <Bar dataKey="sales" name="المبيعات" radius={[8, 0, 0, 8]} maxBarSize={34}>
            {data.map((_, i) => (
              <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} fillOpacity={i < 3 ? 1 : 0.8} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function Row({ label, value, color = "" }: { label: string; value: string; color?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[11px] font-bold">
      <span className="text-content-secondary">{label}</span>
      <span className={`text-right font-black tabular-nums ${color}`}>{value}</span>
    </div>
  );
}

export default SalesChart;
