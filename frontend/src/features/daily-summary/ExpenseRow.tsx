import { CheckCircle2, CircleDashed, Receipt, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency } from "@/lib/core/utils";
import type { DailySummaryExpense } from "./types";
import type { DailySummaryLabels } from "./labels";
import {
  expenseStatusLabel,
  expenseStatusLabels,
  expenseStatusTone,
  type ExpenseStatusTone,
} from "./utils";
import { useTranslation } from "react-i18next";

export interface ExpenseRowProps {
  expense: DailySummaryExpense;
  labels: DailySummaryLabels;
}

/** The status colour tokens — one pair per lifecycle state. */
const TONES: Record<ExpenseStatusTone, string> = {
  success: "border-success-line bg-success-bg text-success-content",
  warning: "border-warning-line bg-warning-bg text-warning-content",
  danger: "border-danger-line bg-danger-bg text-danger-content",
  neutral: "border-line bg-inset text-content-secondary",
};

const ICONS: Record<ExpenseStatusTone, typeof CheckCircle2> = {
  success: CheckCircle2,
  warning: CircleDashed,
  danger: XCircle,
  neutral: Receipt,
};

/**
 * Expense row inside the expenses panel: receipt icon, title/description,
 * category + payment + status badges, note line, amount in the danger register.
 *
 * Rendered as a plain list row — NOT a nested card. The status badge is not
 * decoration: the day total counts approved expenses only, so a pending or
 * rejected row carries an amount deliberately not in the figure above.
 */
export function ExpenseRow({ expense, labels }: ExpenseRowProps) {
  const { t } = useTranslation("owner");
  const category = (expense.category || "").trim();
  const method = (expense.payment_method || "").trim();
  const note = (expense.internal_notes || "").trim();
  const creator = expense.created_by_user ?? expense.created_by ?? null;
  const creatorName = creator?.full_name || creator?.username || null;

  const statusLabels = expenseStatusLabels(t);
  const tone = expenseStatusTone(expense.status);
  const StatusIcon = ICONS[tone];

  return (
    <li className="group flex min-w-0 flex-col gap-2.5 border-t border-line-subtle pt-3 first:border-t-0 first:pt-0 print:break-inside-avoid">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-danger-line bg-danger-bg text-danger-content transition-transform duration-base group-hover:scale-105"
        >
          <Receipt size={17} strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold leading-tight text-content">
            {expense.description || t("daily.expenseFallback")}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge
              variant="outline"
              className={cn(
                "rounded-md px-1.5 py-0.5 text-label-sm font-bold",
                TONES[tone],
              )}
            >
              <StatusIcon size={11} strokeWidth={2.4} aria-hidden="true" />
              {expenseStatusLabel(expense.status, statusLabels)}
            </Badge>
            {category ? (
              <span className="max-w-[10rem] truncate rounded-md border border-line bg-raised px-1.5 py-0.5 text-label-sm font-bold uppercase tracking-wider text-content-secondary">
                {category}
              </span>
            ) : null}
            {method ? (
              <span className="rounded-md border border-line bg-inset px-1.5 py-0.5 text-label-sm font-bold text-content-secondary">
                {method}
              </span>
            ) : null}
            {creatorName ? (
              <span className="max-w-[10rem] truncate text-label-sm font-semibold text-content-tertiary">
                {labels.by} {creatorName}
              </span>
            ) : null}
          </div>
          {note ? (
            <p className="mt-2.5 line-clamp-2 text-label-sm font-semibold leading-relaxed text-content-tertiary">
              {note}
            </p>
          ) : null}
        </div>
        <p className="shrink-0 font-display text-lg font-bold tabular-nums text-danger-content sm:text-base">
          <span dir="ltr">{formatCurrency(Number(expense.amount || 0))}</span>
        </p>
      </div>
    </li>
  );
}

export default ExpenseRow;
