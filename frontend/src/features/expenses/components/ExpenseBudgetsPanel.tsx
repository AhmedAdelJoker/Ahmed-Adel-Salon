import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, Trash2 } from "lucide-react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import api from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, formatCurrency, getApiErrorMessage } from "@/lib/core/utils";
import { CATEGORY_CODES, categoryLabel } from "@/features/expenses";
import type { ExpenseBudgetsSummary } from "@/types/expenses";

interface ExpenseBudgetsPanelProps {
  /** Analytics month (YYYY-MM) the budgets are judged against. */
  month: string;
  canManage: boolean;
  /** Categories actually present in the database (raw value + label). */
  categoryOptions?: Array<{ value: string; labelAr?: string }>;
}

const STATUS_TONE = {
  ok: "bg-success",
  warn: "bg-warning",
  over: "bg-danger",
  unbudgeted: "bg-line-strong",
} as const;

/**
 * Phase 3 budget-vs-actual per category for the analytics month.
 * Actuals are server-side approved totals; the bar colour follows the
 * same thresholds the API reports (warn >= 80%, over >= 100%).
 */
export function ExpenseBudgetsPanel({ month, canManage, categoryOptions }: ExpenseBudgetsPanelProps) {
  const { t } = useTranslation("owner");
  const queryClient = useQueryClient();
  const options = categoryOptions?.length
    ? categoryOptions.map((c) => ({ value: c.value, labelAr: c.labelAr }))
    : CATEGORY_CODES.map((c) => ({ value: c, labelAr: undefined as string | undefined }));
  const [category, setCategory] = useState<string>(options[0]?.value ?? "");
  useEffect(() => {
    if (options.length > 0 && !options.some((option) => option.value === category)) {
      setCategory(options[0].value);
    }
  }, [options, category]);
  const [amount, setAmount] = useState("");

  const { data, isLoading, isError } = useQuery<ExpenseBudgetsSummary>({
    queryKey: ["expense-budgets", month],
    queryFn: async () =>
      (await api.get("/expenses/budgets/summary", { params: { month } })).data,
    staleTime: 60_000,
  });

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ["expense-budgets"] });

  const saveMutation = useMutation({
    mutationFn: () =>
      api.put("/expenses/budgets", {
        category,
        monthly_amount: Number(amount),
      }),
    onSuccess: () => {
      toast.success(t("expenses.budgetSaved"));
      setAmount("");
      invalidate();
    },
    onError: (error) => toast.error(getApiErrorMessage(error, t("expenses.saveFailed"))),
  });

  const deleteMutation = useMutation({
    mutationFn: (target: string) =>
      api.delete("/expenses/budgets", { params: { category: target } }),
    onSuccess: invalidate,
    onError: (error) => toast.error(getApiErrorMessage(error, t("expenses.saveFailed"))),
  });

  const rows = data?.categories ?? [];

  return (
    <section aria-label={t("expenses.budgetTitle")} className="space-y-4 rounded-2xl border border-line bg-raised p-4 shadow-soft sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-black text-content">
          <Link2 size={15} aria-hidden className="text-content-accent" />
          {t("expenses.budgetTitle")}
        </h3>
        {data ? (
          <p className="text-[11px] font-bold text-content-secondary">
            {formatCurrency(data.total_actual)} / {formatCurrency(data.total_budget)}
          </p>
        ) : null}
      </div>

      {isLoading ? (
        <div role="status" aria-busy="true" className="space-y-2">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="h-12 animate-pulse rounded-xl bg-sunken" />
          ))}
        </div>
      ) : isError ? (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-bg px-4 py-3 text-sm font-bold text-danger">
          {t("expenses.loadFailed")}
        </p>
      ) : rows.length === 0 ? (
        <p className="py-2 text-sm font-bold text-content-secondary">{t("expenses.budgetEmpty")}</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((row) => {
            const pct = row.pct ?? 0;
            return (
              <li key={row.category} className="rounded-xl border border-line/70 bg-sunken/30 px-3.5 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-xs font-black text-content">
                    {categoryLabel(t, row.category, row.label_ar)}
                  </span>
                  {row.status === "over" ? (
                    <span className="rounded-full bg-danger-bg px-2 py-0.5 text-[12px] font-black text-danger">{t("expenses.budgetOver")}</span>
                  ) : row.status === "warn" ? (
                    <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[12px] font-black text-warning-content">{t("expenses.budgetWarn")}</span>
                  ) : row.status === "unbudgeted" ? (
                    <span className="rounded-full bg-sunken px-2 py-0.5 text-[12px] font-black text-content-tertiary">{t("expenses.budgetUnbudgeted")}</span>
                  ) : null}
                  <span className="ms-auto flex items-center gap-2 text-[11px] font-bold text-content-secondary">
                    <span dir="ltr" className="tabular-nums text-content">{formatCurrency(row.actual)}</span>
                    {row.budget != null ? (
                      <>
                        <span aria-hidden>/</span>
                        <span dir="ltr" className="tabular-nums">{formatCurrency(row.budget)}</span>
                        <span dir="ltr" className="tabular-nums text-content-tertiary">{row.pct?.toFixed(0)}%</span>
                      </>
                    ) : null}
                    {canManage && row.budget != null ? (
                      <button
                        type="button"
                        aria-label={`${t("expenses.budgetRemove")}: ${categoryLabel(t, row.category, row.label_ar)}`}
                        title={t("expenses.budgetRemove")}
                        onClick={() => deleteMutation.mutate(row.category)}
                        disabled={deleteMutation.isPending}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-content-tertiary transition-colors hover:bg-danger-bg hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/40"
                      >
                        <Trash2 size={13} aria-hidden />
                      </button>
                    ) : null}
                  </span>
                </div>
                <div
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken"
                  role="img"
                  aria-label={`${t("expenses.budgetActual")} ${formatCurrency(row.actual)}`}
                >
                  <div
                    className={cn("h-full rounded-full transition-all duration-500", STATUS_TONE[row.status])}
                    style={{ width: `${row.budget != null ? Math.min(100, Math.max(pct > 0 ? 2 : 0, pct)) : 100}%` }}
                  />
                </div>
                {row.remaining != null ? (
                  <p className={cn("mt-1.5 text-[12px] font-bold", row.remaining < 0 ? "text-danger" : "text-content-tertiary")}>
                    {t("expenses.budgetRemaining")}: <span dir="ltr" className="tabular-nums">{formatCurrency(row.remaining)}</span>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {canManage ? (
        <form
          className="flex flex-wrap items-end gap-2 border-t border-line/60 pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!category || !Number.isFinite(Number(amount)) || Number(amount) <= 0) return;
            saveMutation.mutate();
          }}
        >
          <div className="min-w-40 flex-1 space-y-1.5">
            <Label htmlFor="expense-budget-category" className="text-[12px] font-black text-content-secondary">
              {t("expenses.fieldCategory")}
            </Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger id="expense-budget-category" className="h-11 rounded-xl bg-sunken border-line font-bold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                {options.map((c) => (
                  <SelectItem key={c.value} value={c.value} className="font-bold">
                    {categoryLabel(t, c.value, c.labelAr)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-32 flex-1 space-y-1.5">
            <Label htmlFor="expense-budget-amount" className="text-[12px] font-black text-content-secondary">
              {t("expenses.budgetLimit")}
            </Label>
            <Input
              id="expense-budget-amount"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder={t("expenses.budgetAmountPh")}
              className="h-11 rounded-xl bg-sunken border-line font-bold"
            />
          </div>
          <Button type="submit" disabled={saveMutation.isPending || !amount} className="h-11 rounded-xl px-4 text-xs font-black">
            {t("expenses.budgetSave")}
          </Button>
        </form>
      ) : null}
    </section>
  );
}

export default ExpenseBudgetsPanel;
