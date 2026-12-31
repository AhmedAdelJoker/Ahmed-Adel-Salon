import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { ChartCard } from "@/components/shared/DisplayComponents";
import { cn, formatCurrency } from "@/lib/core/utils";
import { CHART_COLORS } from "@/features/financial-reports/constants";
import type { ExpenseSlice } from "@/types/reports";

export interface ExpensesChartPanelProps {
  expenseCategories: ExpenseSlice[];
  expenses: number;
  topExpense: ExpenseSlice | undefined;
  selectedExpenseCategory: ExpenseSlice | null;
  onSelectCategory: (slice: ExpenseSlice | null) => void;
}

/**
 * The expenses tab: a bar chart of expense categories over the top-6 tiles,
 * each toggling that category's drill-down. Presentational - the page owns the
 * selection state and passes a single onSelectCategory that clears the other
 * selections and toggles the category (CBX-wave financial-reports split).
 */
export function ExpensesChartPanel({
  expenseCategories,
  expenses,
  topExpense,
  selectedExpenseCategory,
  onSelectCategory,
}: ExpensesChartPanelProps) {
  const { t } = useTranslation("owner");
  return (
    <ChartCard
      title={t("finRep.expensesTab.title")}
      subtitle={t("finRep.expensesTab.subtitle")}
      data={expenseCategories}
      height={280}
      emptyTitle={t("finRep.expensesTab.emptyTitle")}
      emptyHint={t("finRep.expensesTab.emptyHint")}
      className="overflow-hidden"
      badge={topExpense ? <Badge className="shrink-0">{formatCurrency(topExpense.value)}</Badge> : undefined}
    >
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {expenseCategories.slice(0, 6).map((c, i) => {
          const pct = expenses > 0 ? (c.value / expenses) * 100 : 0;
          const active = selectedExpenseCategory?.name === c.name;
          return (
            <button
              key={`${c.name}-${i}`}
              type="button"
              onClick={() => onSelectCategory(active ? null : c)}
              aria-pressed={active}
              className={cn(
                "focus-ring space-y-1.5 rounded-xl border p-3 text-start transition-colors duration-base",
                active ? "border-accent bg-accent/5" : "border-line hover:border-line-strong hover:bg-sunken/50",
              )}
            >
              <span className="flex items-center justify-between gap-3">
                <span className="truncate text-xs font-semibold text-content">{c.name}</span>
                <span className="shrink-0 text-xs font-semibold tabular-nums text-content">{formatCurrency(c.value)} • {pct.toFixed(0)}%</span>
              </span>
              <span className="block h-2 overflow-hidden rounded-full bg-sunken">
                <span
                  className="block h-full rounded-full transition-all duration-base"
                  style={{ width: `${Math.max(4, Math.min(100, pct))}%`, backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                />
              </span>
            </button>
          );
        })}
      </div>
    </ChartCard>
  );
}

export default ExpensesChartPanel;