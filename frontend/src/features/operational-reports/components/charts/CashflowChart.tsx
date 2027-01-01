import { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTranslation } from "react-i18next";

import { formatCurrency } from "@/lib/core/utils";

import type { CashDay } from "@/features/operational-reports/types";
import { OpEmpty } from "@/features/operational-reports/components/OpPrimitives";
import { MoneyTooltip } from "./ChartTooltips";

/**
 * Cash in versus cash out, with the preceding window drawn behind it.
 *
 * The comparison is the point of the panel: one curve tells you where the
 * money went, two tell you whether that was better or worse than the period
 * before — which is the only question a report page can answer on its own.
 *
 * Every series is a token (`var(--chart-N)`), and the frame keeps
 * `dir="ltr"`: a time axis that runs right-to-left reads backwards on a
 * cash-flow curve, even on an Arabic page.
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
