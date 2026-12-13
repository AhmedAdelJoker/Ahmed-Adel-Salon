import { TrendingUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ChartCard } from "@/components/shared/DisplayComponents";
import { cn, formatCurrency } from "@/lib/core/utils";
import { weekdayLabel } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxTrendPoint } from "@/types/cashbox";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

interface CashboxChartsProps {
  trend: CashboxTrendPoint[];
}

const TOOLTIP_STYLE = {
  borderRadius: 12,
  border: "1px solid var(--line-default)",
  background: "var(--surface-overlay)",
  fontWeight: 700,
  fontSize: 12,
  boxShadow: "var(--elevation-2)",
} as const;

export function CashboxCharts({ trend }: CashboxChartsProps) {
  const { t, i18n } = useTranslation("owner");
  const hasTrend = trend.some((point) => point.in !== 0 || point.out !== 0);
  const localizedTrend = trend.map((point) => ({ ...point, label: weekdayLabel(point.date, i18n.language) }));
  const trendIn = trend.reduce((total, point) => total + point.in, 0);
  const trendOut = trend.reduce((total, point) => total + point.out, 0);
  const trendNet = trend.reduce((total, point) => total + point.net, 0);

  return (
    <ChartCard
      title={t("cashbox.flow7d")}
      subtitle={t("cashbox.flow7dSubtitle")}
      badge={
        <div className="hidden items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-sunken px-2.5 py-1 text-body-xs font-bold md:flex">
          <TrendingUp size={12} aria-hidden />
          {t("cashbox.net7d")}:&nbsp;
          <span className={cn("font-mono font-bold tabular-nums", trendNet >= 0 ? "text-success-content" : "text-danger-content")} dir="ltr">
            {formatCurrency(trendNet)}
          </span>
        </div>
      }
      data={hasTrend ? trend : []}
      height={280}
      emptyTitle={t("cashbox.emptyTrendTitle")}
      emptyHint={t("cashbox.emptyTrendHint")}
    >
      <ResponsiveContainer width="100%" height={280}>
        <AreaChart data={localizedTrend} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
          <defs>
            <linearGradient id="cbGradIn" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-3)" stopOpacity={0.22} />
              <stop offset="100%" stopColor="var(--chart-3)" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="cbGradOut" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-7)" stopOpacity={0.18} />
              <stop offset="100%" stopColor="var(--chart-7)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="opacity-10" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 12, fontWeight: 700 }} axisLine={false} tickLine={false} interval={0} />
          <YAxis tick={{ fontSize: 11, fontWeight: 700 }} tickFormatter={(value: number) => (value >= 1000 ? `${(value / 1000).toFixed(0)}k` : String(Math.round(value)))} width={44} axisLine={false} tickLine={false} />
          <Tooltip formatter={(value: unknown, name: unknown) => [formatCurrency(value), String(name)]} contentStyle={TOOLTIP_STYLE} />
          <Area type="monotone" dataKey="in" name={t("cashbox.tabIn")} stroke="var(--chart-3)" fill="url(#cbGradIn)" strokeWidth={2} dot={{ r: 3, strokeWidth: 2, fill: "var(--surface-raised)" }} activeDot={{ r: 4 }} />
          <Area type="monotone" dataKey="out" name={t("cashbox.tabOut")} stroke="var(--chart-7)" fill="url(#cbGradOut)" strokeWidth={2} dot={{ r: 3, strokeWidth: 2, fill: "var(--surface-raised)" }} activeDot={{ r: 4 }} />
          <Area type="monotone" dataKey="net" name={t("cashbox.tooltipNet")} stroke="var(--chart-2)" strokeDasharray="6 3" fill="none" strokeWidth={1.75} dot={false} />
        </AreaChart>
      </ResponsiveContainer>
      <div className="mt-3 grid gap-2 border-t border-line pt-3 min-[460px]:grid-cols-3">
        <Readout label={t("cashbox.totalIn7d")} value={trendIn} tone="success" />
        <Readout label={t("cashbox.totalOut7d")} value={trendOut} tone="danger" />
        <Readout label={t("cashbox.net7d")} value={trendNet} tone="accent" />
      </div>
      {hasTrend ? (
        <details className="group mt-3 rounded-lg border border-line bg-sunken/30">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-body-xs font-black text-content-secondary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/50">
            {t("cashbox.trendDataTable")}
            <span aria-hidden className="text-content-tertiary transition-transform group-open:rotate-180">⌄</span>
          </summary>
          <div className="custom-scrollbar overflow-x-auto border-t border-line">
            <table className="w-full min-w-[28rem] text-start text-[11px] tabular-nums">
              <thead className="text-content-tertiary">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.date")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.tabIn")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.tabOut")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-black">{t("cashbox.tooltipNet")}</th>
                </tr>
              </thead>
              <tbody>
                {localizedTrend.map((point) => (
                  <tr key={point.date || point.label} className="border-t border-line/70">
                    <th scope="row" className="whitespace-nowrap px-3 py-2 text-start font-bold text-content-secondary">{point.label}</th>
                    <td className="cb-money px-3 py-2 text-success-content" dir="ltr">{formatCurrency(point.in)}</td>
                    <td className="cb-money px-3 py-2 text-danger-content" dir="ltr">{formatCurrency(point.out)}</td>
                    <td className={cn("cb-money px-3 py-2 font-bold", point.net < 0 ? "text-danger-content" : "text-content")} dir="ltr">{formatCurrency(point.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </ChartCard>
  );
}

function Readout({ label, value, tone }: { label: string; value: number; tone: "success" | "danger" | "accent" }) {
  const color = tone === "success" ? "text-success-content" : tone === "danger" ? "text-danger-content" : "text-content-accent";
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg bg-sunken/35 px-3 py-2 min-[460px]:block min-[460px]:text-center">
      <p className="text-[10px] font-black uppercase tracking-[0.1em] text-content-tertiary">{label}</p>
      <p className={cn("cb-money min-w-0 font-mono text-sm font-black tabular-nums", color)} dir="ltr">{formatCurrency(value)}</p>
    </div>
  );
}

export default CashboxCharts;
