import { BarChart3, MousePointer2 } from "lucide-react";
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
import { useTranslation } from "react-i18next";
import { formatCurrency, formatNumber } from "@/lib/core/utils";
import { getIntlLocale, isRTL } from "@/lib/format/locale";
import { moneyValue } from "@/features/reports";

interface SalesChartRow {
  employee_id: number;
  employee_name: string;
  sales?: number | null;
  commission?: number | null;
  service_count?: number;
  invoice_count?: number;
  avg_ticket?: number | null;
  top_service_name?: string | null;
}

function shortName(name: string, max = 14) {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

/** Horizontal bar comparison of the top employees by sales. RTL-aware axis
 *  orientation, accent-led bars with the top 3 emphasized, a rich hover
 *  tooltip carrying the employee's full snapshot, and a subtle legend
 *  stripe. Exposed to AT as a single labelled image.
 *
 *  A figure the API never sent stays `null` — "no data" — instead of being
 *  coerced to 0, which would read as "this barber earned nothing". */
export function SalesChart({ rows }: { rows: SalesChartRow[] }) {
  const { t, i18n } = useTranslation("owner");
  const resolved = i18n.resolvedLanguage || i18n.language || "ar";
  const isRtl = isRTL(resolved);
  // The axis reads in the interface language, so a compact figure is written
  // the way the owner writes it instead of always in English.
  const compactNumber = new Intl.NumberFormat(getIntlLocale(resolved), {
    notation: "compact",
    maximumFractionDigits: 0,
  });

  const data = rows.slice(0, 8).map((r) => ({
    name: shortName(String(r.employee_name || "")),
    fullName: String(r.employee_name || ""),
    sales: moneyValue(r.sales),
    commission: moneyValue(r.commission),
    service_count: Number(r.service_count) || 0,
    invoice_count: Number(r.invoice_count) || 0,
    avg_ticket: moneyValue(r.avg_ticket),
    top_service_name: r.top_service_name || null,
  }));

  if (!data.length) {
    return (
      <div className="flex h-[280px] items-center justify-center sm:h-[320px]">
        <EmptyState
          variant="section"
          icon={BarChart3}
          title={t("empReports.noDataTitle")}
          message={t("empReports.noDataSub")}
        />
      </div>
    );
  }

  const max = Math.max(...data.map((d) => d.sales ?? 0), 1);
  const winnerName = data[0]?.fullName || "—";
  const ariaLabel = `${t("empReports.salesCompare")} — ${t("empReports.chartTopLabel")}: ${winnerName} (${formatCurrency(max)})`;

  return (
    <div className="w-full">
      <div
        className="h-[240px] min-h-[220px] w-full sm:h-[272px]"
        role="img"
        aria-label={ariaLabel}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 4, right: 4, left: 4, bottom: 0 }}
            barCategoryGap="28%"
          >
            {/* Subtle vertical grid — almost a watermark so numbers read */}
            <CartesianGrid
              horizontal={false}
              stroke="var(--chart-grid)"
              strokeOpacity={0.7}
              strokeDasharray="3 3"
            />
            <XAxis
              type="number"
              reversed={isRtl}
              domain={[0, max]}
              axisLine={false}
              tickLine={false}
              tick={{ fill: "var(--chart-axis)", fontSize: 11, fontWeight: 600 }}
              tickFormatter={(v) => compactNumber.format(Number(v) || 0)}
            />
            <YAxis
              dataKey="name"
              type="category"
              orientation={isRtl ? "right" : "left"}
              axisLine={false}
              tickLine={false}
              width={96}
              tick={{ fill: "var(--content-secondary)", fontSize: 12, fontWeight: 700 }}
            />
            <ReTooltip
              cursor={{ fill: "var(--surface-hover)" }}
              contentStyle={{
                borderRadius: "var(--radius-lg)",
                border: "1px solid var(--line-default)",
                backgroundColor: "var(--surface-overlay)",
                boxShadow: "var(--elevation-3)",
                padding: 0,
              }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0]?.payload as (typeof data)[number] | undefined;
                if (!d) return null;
                return (
                  <div className="min-w-[220px] p-3">
                    <p className="truncate text-[11px] font-black text-content-secondary" title={d.fullName}>
                      {d.fullName}
                    </p>
                    <div className="mt-1.5 space-y-1">
                      <Row
                        label={t("empReports.totalSales")}
                        value={d.sales === null ? null : formatCurrency(d.sales)}
                        color="text-success-content"
                      />
                      <Row
                        label={t("empReports.thCommission")}
                        value={d.commission === null ? null : formatCurrency(d.commission)}
                        color="text-warning-content"
                      />
                      {d.top_service_name ? (
                        <Row label={t("empReports.topService")} value={String(d.top_service_name)} color="text-content-accent" />
                      ) : null}
                      <Row
                        label={t("empReports.thAvgInvoice")}
                        value={d.avg_ticket === null ? null : formatCurrency(d.avg_ticket)}
                      />
                      <Row label={t("empReports.thServices")} value={formatNumber(d.service_count)} />
                      <Row label={t("empReports.thInvoices")} value={formatNumber(d.invoice_count)} />
                    </div>
                  </div>
                );
              }}
            />
            <Bar
              dataKey="sales"
              name={t("empReports.thSales")}
              fill="var(--chart-1)"
              radius={isRtl ? [10, 2, 2, 10] : [2, 10, 10, 2]}
              maxBarSize={30}
              cursor="pointer"
              isAnimationActive={true}
            >
              {data.map((entry, i) =>
                entry.sales === null ? null : (
                  <Cell
                    key={entry.fullName + i}
                    fill="var(--chart-1)"
                    fillOpacity={i === 0 ? 1 : i < 3 ? 0.85 : 0.5}
                  />
                ),
              )}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Legend stripe + hover affordance — theme-aware tokens */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <span className="inline-flex items-center gap-2 text-[10px] font-bold text-content-tertiary">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[4px] bg-chart-1" />
          <span aria-hidden="true" className="text-line-strong">·</span>
          <span className="tabular-nums">{t("empReports.chartTop3Legend")}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-content-tertiary">
          <MousePointer2 size={11} aria-hidden="true" />
          {t("empReports.chartHoverHint")}
        </span>
      </div>
    </div>
  );
}

/**
 * One tooltip line. A `null` value is "no data" and stays a dash — painting
 * it as 0 would tell the owner the barber earned nothing.
 */
function Row({
  label,
  value,
  color = "",
}: {
  label: string;
  value: string | null;
  color?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-[11px] font-bold">
      <span className="text-content-tertiary">{label}</span>
      <span dir="ltr" className={`text-end font-black tabular-nums ${color || "text-content"}`}>
        {value === null ? "—" : value}
      </span>
    </div>
  );
}

export default SalesChart;
