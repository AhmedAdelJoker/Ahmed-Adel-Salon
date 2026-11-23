import { TrendingUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn, formatCurrency } from "@/lib/core/utils";
import { weekdayLabel } from "@/features/cashbox/utils/cashboxHelpers";
import type {
  CashboxTrendPoint,
  CashboxTypeBreakdown,
  PaymentMethodBreakdown,
} from "@/types/cashbox";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

interface Props {
  trend: CashboxTrendPoint[];
  /** Type split of the inflows — "where the money comes in". */
  breakdown?: CashboxTypeBreakdown[];
  /** Type split of the outflows — "where the money went". */
  breakdownOut?: CashboxTypeBreakdown[];
  /** Payment methods. */
  byMethod?: PaymentMethodBreakdown[];
  /** Net of the selected period (not today's net). */
  netValue: number;
  /** Label for that net, e.g. "Period net". */
  netLabel: string;
}

const TOOLTIP_STYLE = {
  borderRadius: 12,
  border: "1px solid var(--line-default)",
  background: "var(--surface-overlay)",
  fontWeight: 800,
  fontSize: 12,
  boxShadow: "var(--elevation-2)",
} as const;

/**
 * Seven-day cash-flow area chart — mockup version.
 *
 * Inflow and outflow are filled emerald / rose areas, net is a dashed accent
 * line, and a three-cell readout closes the card. Colours resolve through the
 * chart tokens so the card follows the active theme.
 */
export function CashboxCharts({ trend, netValue, netLabel }: Props) {
  const { t, i18n } = useTranslation("owner");
  const hasTrend = trend.some((p) => p.in !== 0 || p.out !== 0);
  const localizedTrend = trend.map((point) => ({
    ...point,
    label: weekdayLabel(point.date, i18n.language),
  }));

  const trendIn = trend.reduce((a, b) => a + b.in, 0);
  const trendOut = trend.reduce((a, b) => a + b.out, 0);
  const trendNet = trend.reduce((a, b) => a + b.net, 0);

  return (
    <div className="cb-anim cb-delay-4 cb-card cb-card-interactive rounded-3xl p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-bold text-[var(--content-primary)]">{t("cashbox.mockFlowTitle")}</h3>
          <p className="mt-0.5 text-[12px] font-semibold text-[var(--content-tertiary)]">{t("cashbox.mockFlowSubtitle")}</p>
        </div>
        <div className="hidden shrink-0 items-center gap-1.5 rounded-full border border-[var(--line-subtle)] bg-[var(--surface-inset)] px-3 py-1.5 text-[12px] font-bold md:flex">
          <TrendingUp size={12} aria-hidden className="text-[var(--emerald-500)]" />
          {t("cashbox.mockNetShort")}:&nbsp;
          <span className={cn("cb-number", netValue >= 0 ? "text-[var(--emerald-400)]" : "text-[var(--rose-400)]")} dir="ltr">
            {netValue >= 0 ? "+" : ""}{formatCurrency(netValue)}
          </span>
        </div>
      </div>

      <div className="relative h-[220px]" aria-label={t("cashbox.mockFlowTitle")}>
        {hasTrend ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={localizedTrend} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
              <defs>
                <linearGradient id="cbGradIn" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--emerald-500)" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="var(--emerald-500)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="cbGradOut" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--rose-500)" stopOpacity={0.2} />
                  <stop offset="100%" stopColor="var(--rose-500)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 12, fontWeight: 800 }} axisLine={false} tickLine={false} interval={0} />
              <YAxis hide domain={[0, "dataMax"]} />
              <Tooltip
                formatter={(value: unknown, name: unknown) => [formatCurrency(value), String(name)]}
                contentStyle={TOOLTIP_STYLE}
              />
              <Area type="monotone" dataKey="in" name={t("cashbox.tabIn")} stroke="var(--emerald-500)" fill="url(#cbGradIn)" strokeWidth={2.5} dot={{ r: 4, strokeWidth: 2, fill: "var(--surface-raised)", stroke: "var(--emerald-500)" }} activeDot={{ r: 5 }} />
              <Area type="monotone" dataKey="out" name={t("cashbox.tabOut")} stroke="var(--rose-500)" fill="url(#cbGradOut)" strokeWidth={2.5} dot={false} activeDot={{ r: 5 }} />
              <Area type="monotone" dataKey="net" name={t("cashbox.tooltipNet")} stroke="var(--accent-500)" strokeDasharray="6 3" fill="none" strokeWidth={2} dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center text-sm font-bold text-[var(--content-secondary)]">
            {t("cashbox.emptyTrendTitle")}
          </div>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 border-t border-[var(--line-subtle)] pt-3">
        <Readout label={t("cashbox.mockTotalIn")} value={trendIn} tone="var(--emerald-400)" />
        <Readout label={t("cashbox.mockTotalOut")} value={trendOut} tone="var(--rose-400)" />
        <Readout label={t("cashbox.mockNetShort")} value={trendNet} tone="var(--accent-400)" />
      </div>
    </div>
  );
}

function Readout({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="min-w-0 border-e border-[var(--line-subtle)] px-3 text-center last:border-e-0">
      <p className="truncate text-[12px] font-bold uppercase tracking-wider text-[var(--content-tertiary)]">{label}</p>
      <p className="cb-number mt-1 truncate text-sm font-bold" style={{ color: tone }} dir="ltr">{formatCurrency(value)}</p>
    </div>
  );
}

export default CashboxCharts;
