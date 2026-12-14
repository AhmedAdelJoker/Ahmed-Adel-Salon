import { useMemo } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTranslation } from "react-i18next";

import { CHART_COLORS } from "@/lib/core/chart";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";

import type { CashDay, NamedAmount, ServiceRank } from "@/features/operational-reports/types";
import { OpEmpty, OpStatBar } from "@/features/operational-reports/components/OpPrimitives";

/**
 * The operational charts.
 *
 * Every series is a token (`var(--chart-N)`), so the palette follows the
 * theme and the accent without a single literal in this file. Chart frames
 * keep `dir="ltr"`: a time axis that runs right-to-left reads backwards on a
 * cash-flow curve, even on an Arabic page.
 */

/** The shared money tooltip. */
function MoneyTooltip({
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
function CountTooltip({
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

/**
 * Cash in versus cash out, with the preceding window drawn behind it.
 *
 * The comparison is the point of the panel: one curve tells you where the
 * money went, two tell you whether that was better or worse than the period
 * before — which is the only question a report page can answer on its own.
 */
export function CashflowChart({
  current,
  previous,
  unavailable,
  previousUnavailable = false,
  showExpenses = true,
  incomeLabel,
  expensesLabel,
  previousLabel,
  ariaLabel,
  onDayClick,
}: {
  current: CashDay[];
  previous: CashDay[];
  unavailable?: boolean;
  previousUnavailable?: boolean;
  showExpenses?: boolean;
  incomeLabel?: string;
  expensesLabel?: string;
  previousLabel?: string;
  ariaLabel?: string;
  /** Clicking a day drills into that single day. */
  onDayClick?: (date: string) => void;
}) {
  const { t } = useTranslation("owner");
  const incomeName = incomeLabel ?? t("opRep.cashflow.income");
  const expenseName = expensesLabel ?? t("opRep.cashflow.expenses");
  const previousName = previousLabel ?? t("opRep.cashflow.previousIncome");
  const description = ariaLabel ?? t("opRep.charts.cashflowAria");

  const data = useMemo(
    () =>
      current.map((day, index) => ({
        label: day.label,
        date: day.date,
        income: day.income,
        expenses: day.expenses,
        net: day.net,
        prevIncome: previousUnavailable ? null : (previous[index]?.income ?? null),
      })),
    [current, previous, previousUnavailable],
  );

  if (unavailable) {
    return <OpEmpty title={t("opRep.cashflow.unavailableTitle")} />;
  }

  const hasData = data.some((row) => row.income > 0 || (showExpenses && row.expenses > 0));
  if (!hasData) {
    return <OpEmpty title={t("opRep.cashflow.emptyTitle")} hint={t("opRep.cashflow.emptyHint")} />;
  }

  return (
    <div>
      <div
        role="img"
        aria-label={description}
        className={`h-[360px] w-full ${onDayClick ? "cursor-pointer" : ""}`}
        dir="ltr"
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data}
            margin={{ top: 8, right: 8, left: 12, bottom: 0 }}
            onClick={
              onDayClick
                ? (_state, event) => {
                    const payload = (
                      event as unknown as {
                        activePayload?: Array<{ payload?: { date?: string } }>;
                      }
                    )?.activePayload?.[0]?.payload;
                    if (payload?.date) onDayClick(payload.date);
                  }
                : undefined
            }
          >
            <defs>
              <linearGradient id="opIncomeFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--chart-3)" stopOpacity={0.3} />
                <stop offset="95%" stopColor="var(--chart-3)" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="opExpenseFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--chart-7)" stopOpacity={0.24} />
                <stop offset="95%" stopColor="var(--chart-7)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="8 8" vertical={false} stroke="var(--border)" opacity={0.5} />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              minTickGap={22}
              tick={{ fontSize: 10, fontWeight: 800, fill: "var(--text-content-secondary)" }}
              dy={8}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={58}
              tickFormatter={(value: number) =>
                value >= 1000 ? `${Math.round(value / 1000)}k` : String(Math.round(value))
              }
              tick={{ fontSize: 10, fontWeight: 800, fill: "var(--text-content-secondary)" }}
            />
            <ReTooltip content={<MoneyTooltip />} cursor={{ stroke: "var(--border)" }} />
            <Area
              type="monotone"
              dataKey="prevIncome"
              name={previousName}
              stroke="var(--chart-6)"
              strokeWidth={1.5}
              strokeDasharray="4 4"
              fill="none"
              dot={false}
              connectNulls
              hide={previousUnavailable}
            />
            <Area
              type="monotone"
              dataKey="income"
              name={incomeName}
              stroke="var(--chart-3)"
              strokeWidth={2.5}
              fill="url(#opIncomeFill)"
              dot={false}
              activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--chart-3)", fill: "var(--bg-raised)" }}
            />
            {showExpenses && (
              <Area
                type="monotone"
                dataKey="expenses"
                name={expenseName}
                stroke="var(--chart-7)"
                strokeWidth={2.5}
                fill="url(#opExpenseFill)"
                dot={false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--chart-7)", fill: "var(--bg-raised)" }}
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>{description}</caption>
        <thead>
          <tr>
            <th scope="col">{t("opRep.history.thDate")}</th>
            <th scope="col">{incomeName}</th>
            {!previousUnavailable && <th scope="col">{previousName}</th>}
            {showExpenses && <th scope="col">{expenseName}</th>}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.date}>
              <th scope="row">
                {onDayClick ? (
                  // Keyboard/screen-reader equivalent of clicking the chart:
                  // the canvas itself is role="img" and cannot be focused per day.
                  <button type="button" onClick={() => onDayClick(row.date)}>
                    {row.date}
                  </button>
                ) : (
                  row.date
                )}
              </th>
              <td>{formatCurrency(row.income)}</td>
              {!previousUnavailable && <td>{formatCurrency(row.prevIncome ?? 0)}</td>}
              {showExpenses && <td>{formatCurrency(row.expenses)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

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

/**
 * Service ranking.
 *
 * Revenue first, count second — the old panel sorted by execution count and
 * reported a revenue of zero for every service, because it asked the invoice
 * item for a field that does not exist.
 */
export function ServiceRanking({
  rows,
  unavailable,
  emptyTitle,
  metric = "revenue",
}: {
  rows: ServiceRank[];
  unavailable?: boolean;
  emptyTitle: string;
  /** `count` for "most executed", `revenue` for "highest earning". */
  metric?: "count" | "revenue";
}) {
  const { t } = useTranslation("owner");

  if (unavailable) return <OpEmpty title={t("opRep.panel.unavailable")} />;
  if (!rows.length) return <OpEmpty title={emptyTitle} hint={t("opRep.services.emptyHint")} />;

  const max = Math.max(...rows.map((row) => (metric === "count" ? row.count : row.revenue)), 1);

  return (
    <div className="space-y-3">
      {rows.map((row, index) => (
        <OpStatBar
          key={`${row.id ?? row.name}-${index}`}
          label={row.name}
          value={metric === "count" ? row.count : row.revenue}
          max={max}
          color={CHART_COLORS[index % CHART_COLORS.length]}
          trailing={`${formatCurrency(row.revenue)} • ${formatNumber(row.count)} ${t("opRep.services.times")}`}
        />
      ))}
    </div>
  );
}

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
              interval="preserveStartEnd"
              minTickGap={24}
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

/** A compact ranked list used where a full chart would be too heavy. */
export function RankList({
  rows,
  unavailable,
  emptyTitle,
}: {
  rows: Array<{ name: string; value: number; trailing?: string }>;
  unavailable?: boolean;
  emptyTitle: string;
}) {
  const { t } = useTranslation("owner");
  if (unavailable) return <OpEmpty title={t("opRep.panel.unavailable")} />;
  if (!rows.length) return <OpEmpty title={emptyTitle} />;

  const max = rows[0]?.value || 1;

  return (
    <div className="space-y-3">
      {rows.map((row, index) => (
        <OpStatBar
          key={`${row.name}-${index}`}
          label={row.name}
          value={row.value}
          max={max}
          color={CHART_COLORS[index % CHART_COLORS.length]}
          trailing={row.trailing}
        />
      ))}
    </div>
  );
}

/** A mini trend line for the KPI strip. */
export function MiniTrend({
  values,
  tone = "accent",
  className,
}: {
  values: number[];
  tone?: "accent" | "success" | "danger";
  className?: string;
}) {
  const color =
    tone === "success" ? "var(--chart-3)" : tone === "danger" ? "var(--chart-7)" : "var(--chart-1)";
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;

  return (
    <div className={cn("flex h-6 items-end gap-[2px]", className)} aria-hidden="true">
      {values.map((value, index) => (
        <span
          key={index}
          className="flex-1 rounded-t-[2px]"
          style={{
            height: `${Math.max(8, ((value - min) / span) * 100)}%`,
            backgroundColor: color,
            opacity: 0.35 + (index / Math.max(1, values.length - 1)) * 0.65,
          }}
        />
      ))}
    </div>
  );
}
