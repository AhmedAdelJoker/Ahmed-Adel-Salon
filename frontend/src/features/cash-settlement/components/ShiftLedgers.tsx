import { ChevronDown, FileText, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/EmptyState";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import type {
  CashSettlementExpense,
  CashSettlementInvoice,
  CashSettlementShiftRead,
} from "@/features/daily-summary/types";
import { formatMoneyExact } from "@/lib/core/utils";
import { salonTime } from "@/lib/format/salonTime";
import { Money } from "./SettlementBadges";

function SectionHead({ title, count }: { title: string; count?: number }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-sm font-bold text-content">{title}</h3>
      {count != null ? <Badge variant="secondary">{count}</Badge> : null}
    </div>
  );
}

function InvoiceRow({
  invoice,
  labels,
  paymentLabel,
}: {
  invoice: CashSettlementInvoice;
  labels: ReturnType<typeof getDailySummaryLabels>;
  paymentLabel: (method?: string | null) => string;
}) {
  const discount = Number(invoice.discount_amount || 0);
  return (
    <details className="group rounded-xl border border-line bg-sunken/40 open:bg-sunken/60">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block truncate text-xs font-bold text-content" dir="auto">
            {invoice.invoice_no}
          </span>
          <span
            className="mt-0.5 block text-[11px] font-bold tabular-nums text-content-secondary"
            dir="ltr"
          >
            {salonTime(invoice.created_at)}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="text-[11px] font-bold text-content-secondary">
            {paymentLabel(invoice.payment_method)}
          </span>
          <Money value={invoice.total_amount} className="text-xs font-bold text-content" />
          <ChevronDown
            size={14}
            aria-hidden="true"
            className="text-content-tertiary transition-transform group-open:rotate-180"
          />
        </span>
      </summary>
      <div className="space-y-1.5 border-t border-line px-3 py-2.5">
        {invoice.items.length > 0
          ? invoice.items.map((item, index) => (
              <div key={index} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="min-w-0 truncate font-bold text-content-secondary">
                  <span dir="auto">{item.name}</span>{" "}
                  <span className="tabular-nums">×{item.quantity}</span>
                  {item.employee_name ? (
                    <>
                      {" · "}
                      <span dir="auto">{item.employee_name}</span>
                    </>
                  ) : null}
                </span>
                <Money value={item.total_price} className="shrink-0 font-bold text-content-secondary" />
              </div>
            ))
          : null}
        {discount > 0 ? (
          <div className="flex items-center justify-between gap-2 border-t border-line pt-1.5 text-[11px] font-bold text-content-secondary">
            <span>{labels.discountTotal}</span>
            <span dir="ltr">{formatMoneyExact(-discount)}</span>
          </div>
        ) : null}
      </div>
    </details>
  );
}

export function InvoiceList({
  shift,
  labels,
  paymentLabel,
}: {
  shift: CashSettlementShiftRead;
  labels: ReturnType<typeof getDailySummaryLabels>;
  paymentLabel: (method?: string | null) => string;
}) {
  const invoices = shift.invoices ?? [];
  if (invoices.length === 0) {
    return (
      <EmptyState
        variant="inline"
        icon={FileText}
        title={labels.settlementNoInvoices}
      />
    );
  }
  return (
    <div>
      <SectionHead title={labels.settlementInvoices} count={invoices.length} />
      <div className="mt-2 space-y-2">
        {invoices.map((invoice) => (
          <InvoiceRow key={invoice.id} invoice={invoice} labels={labels} paymentLabel={paymentLabel} />
        ))}
      </div>
    </div>
  );
}

function ExpenseRow({ expense }: { expense: CashSettlementExpense }) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-xl border border-line bg-sunken/40 p-3">
      <div className="min-w-0">
        <p className="truncate text-xs font-bold text-content" dir="auto">
          {expense.title || expense.category}
        </p>
        <p className="mt-0.5 text-[11px] font-bold text-content-secondary">
          <span dir="auto">{expense.category}</span>
          {expense.recipient_name ? (
            <>
              {" · "}
              <span dir="auto">{expense.recipient_name}</span>
            </>
          ) : null}
        </p>
      </div>
      <div className="shrink-0 text-end">
        <Money value={expense.amount} className="block text-xs font-bold text-content" />
        <span
          className="text-[11px] font-bold tabular-nums text-content-secondary"
          dir="ltr"
        >
          {expense.status}
        </span>
      </div>
    </li>
  );
}

export function ExpenseList({
  shift,
  labels,
}: {
  shift: CashSettlementShiftRead;
  labels: ReturnType<typeof getDailySummaryLabels>;
}) {
  const settled = shift.expenses ?? [];
  const pending = shift.pending_expenses ?? [];
  if (settled.length === 0 && pending.length === 0) {
    return (
      <EmptyState
        variant="inline"
        icon={Wallet}
        title={labels.settlementNoExpenses}
      />
    );
  }
  return (
    <div className="space-y-4">
      {settled.length > 0 ? (
        <div>
          <SectionHead title={labels.settlementExpenses} count={settled.length} />
          <ul className="mt-2 space-y-2">
            {settled.map((expense) => (
              <ExpenseRow key={expense.id} expense={expense} />
            ))}
          </ul>
        </div>
      ) : null}
      {pending.length > 0 ? (
        <div className="rounded-xl border border-warning-line bg-warning-bg p-3">
          <p className="text-xs font-bold text-warning-content">
            {labels.pendingExpensesLine(pending.length, Number(shift.pending_expenses_total ?? 0))}
          </p>
          <ul className="mt-2 space-y-2">
            {pending.map((expense) => (
              <ExpenseRow key={expense.id} expense={expense} />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
