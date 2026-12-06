import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Pause, Play, RefreshCw } from "lucide-react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import api from "@/services/api";
import { Badge } from "@/components/ui/badge";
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
import { getIntlLocale } from "@/lib/format/locale";
import { CATEGORIES, PAYMENT_METHODS, categoryLabel, paymentMethodLabel } from "@/features/expenses";
import type { ExpenseRecurringTemplate } from "@/types/expenses";

interface RecurringExpensesPanelProps {
  canManage: boolean;
}

const WEEKDAY_OPTIONS = [0, 1, 2, 3, 4, 5, 6];

/**
 * Phase 3 recurring expense templates: rent/subscriptions declared
 * once, materialised by the daily scheduler (or the button below)
 * through the normal approval rules.
 */
export function RecurringExpensesPanel({ canManage }: RecurringExpensesPanelProps) {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const queryClient = useQueryClient();

  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<string>(CATEGORIES[0] ?? "");
  const [recipient, setRecipient] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [frequency, setFrequency] = useState<"weekly" | "monthly">("monthly");
  const [dayOfMonth, setDayOfMonth] = useState("1");
  const [weekday, setWeekday] = useState("0");
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));

  const weekdayLabel = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: "long" });
    // 2024-01-01 was a Monday — index 0..6 maps onto that week.
    return WEEKDAY_OPTIONS.map((day) => fmt.format(new Date(2024, 0, 1 + day)));
  }, [locale]);

  const { data: templates, isLoading, isError } = useQuery<ExpenseRecurringTemplate[]>({
    queryKey: ["expense-recurring"],
    queryFn: async () => (await api.get("/expenses/recurring")).data,
    staleTime: 60_000,
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["expense-recurring"] });

  const createMutation = useMutation({
    mutationFn: () =>
      api.post("/expenses/recurring", {
        title: title.trim(),
        amount: Number(amount),
        category,
        recipient_name: recipient.trim() || null,
        payment_method: paymentMethod,
        frequency,
        day_of_month: frequency === "monthly" ? Number(dayOfMonth) : null,
        weekday: frequency === "weekly" ? Number(weekday) : null,
        start_date: startDate,
      }),
    onSuccess: () => {
      toast.success(t("expenses.recurringCreated"));
      setTitle("");
      setAmount("");
      setRecipient("");
      invalidate();
    },
    onError: (error) => toast.error(getApiErrorMessage(error, t("expenses.saveFailed"))),
  });

  const toggleMutation = useMutation({
    mutationFn: (tpl: ExpenseRecurringTemplate) =>
      api.patch(`/expenses/recurring/${tpl.id}`, { is_active: !tpl.is_active }),
    onSuccess: invalidate,
    onError: (error) => toast.error(getApiErrorMessage(error, t("expenses.saveFailed"))),
  });

  const generateMutation = useMutation({
    mutationFn: (id: number) => api.post(`/expenses/recurring/${id}/generate`),
    onSuccess: (response) => {
      toast.success(t("expenses.recurringGenerated", { count: Number(response.data?.created ?? 0) }));
      invalidate();
      void queryClient.invalidateQueries({ queryKey: ["expenses"] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, t("expenses.saveFailed"))),
  });

  const receiptRequired = ["إيجار", "مشتريات"].includes(category);
  const formValid =
    title.trim().length >= 1 &&
    Number.isFinite(Number(amount)) &&
    Number(amount) > 0 &&
    (!receiptRequired || recipient.trim().length > 0) &&
    (frequency === "weekly" || (Number(dayOfMonth) >= 1 && Number(dayOfMonth) <= 28));

  return (
    <section aria-label={t("expenses.recurringTab")} className="space-y-4">
      {isLoading ? (
        <div role="status" aria-busy="true" className="space-y-2">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="h-16 animate-pulse rounded-2xl bg-sunken" />
          ))}
        </div>
      ) : isError ? (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-bg px-4 py-3 text-sm font-bold text-danger">
          {t("expenses.loadFailed")}
        </p>
      ) : !templates?.length ? (
        <p className="rounded-2xl border border-dashed border-line bg-sunken/40 px-4 py-8 text-center text-sm font-bold text-content-secondary">
          {t("expenses.recurringEmpty")}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {templates.map((tpl) => (
            <li
              key={tpl.id}
              className={cn(
                "flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-raised px-4 py-3 shadow-soft",
                !tpl.is_active && "opacity-70",
              )}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken/60 text-content-accent">
                <CalendarClock size={17} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-black text-content">{tpl.title}</p>
                <p className="mt-0.5 text-[11px] font-bold text-content-secondary">
                  {categoryLabel(t, tpl.category)} · {paymentMethodLabel(t, tpl.payment_method)} ·{" "}
                  {tpl.frequency === "monthly"
                    ? `${t("expenses.recurringMonthly")} ${tpl.day_of_month ?? "—"}`
                    : `${t("expenses.recurringWeekly")} ${tpl.weekday != null ? weekdayLabel[tpl.weekday] : "—"}`}
                </p>
                <p className="mt-0.5 text-[11px] font-bold text-content-tertiary">
                  {t("expenses.recurringNextDue")}:{" "}
                  <span dir="ltr" className="tabular-nums">{tpl.next_due_date ?? "—"}</span>
                  {" · "}
                  {t("expenses.recurringLastGenerated")}:{" "}
                  <span dir="ltr" className="tabular-nums">{tpl.last_generated_date ?? t("expenses.recurringNever")}</span>
                </p>
              </div>
              <span dir="ltr" className="font-mono text-sm font-black tabular-nums text-content">
                {formatCurrency(tpl.amount)}
              </span>
              <Badge variant={tpl.is_active ? "success" : "secondary"} className="rounded-full px-2.5 py-1 text-[10px] font-black">
                {tpl.is_active ? t("expenses.recurringActive") : t("expenses.recurringInactive")}
              </Badge>
              {canManage ? (
                <span className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => generateMutation.mutate(tpl.id)}
                    disabled={generateMutation.isPending || !tpl.is_active}
                    className="h-10 gap-1.5 rounded-xl text-[11px] font-black"
                  >
                    <Play size={12} aria-hidden /> {t("expenses.recurringGenerateNow")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => toggleMutation.mutate(tpl)}
                    disabled={toggleMutation.isPending}
                    className="h-10 gap-1.5 rounded-xl text-[11px] font-black"
                  >
                    <Pause size={12} aria-hidden />
                    {tpl.is_active ? t("expenses.recurringDeactivate") : t("expenses.recurringActivate")}
                  </Button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canManage ? (
        <form
          className="space-y-3 rounded-2xl border border-line bg-raised p-4 shadow-soft sm:p-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (formValid) createMutation.mutate();
          }}
        >
          <h3 className="text-sm font-black text-content">{t("expenses.recurringAdd")}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="recurring-title" className="text-[10px] font-black text-content-secondary">
                {t("expenses.fieldTitle")}
              </Label>
              <Input
                id="recurring-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className="h-11 rounded-xl bg-sunken border-line font-bold"
                placeholder={t("expenses.fieldTitlePlaceholder")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recurring-amount" className="text-[10px] font-black text-content-secondary">
                {t("expenses.fieldAmount")}
              </Label>
              <Input
                id="recurring-amount"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className="h-11 rounded-xl bg-sunken border-line font-black"
                placeholder="0.00"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recurring-category" className="text-[10px] font-black text-content-secondary">
                {t("expenses.fieldCategory")}
              </Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger id="recurring-category" className="h-11 rounded-xl bg-sunken border-line font-bold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c} className="font-bold">
                      {categoryLabel(t, c)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recurring-payment" className="text-[10px] font-black text-content-secondary">
                {t("expenses.fieldPayment")}
              </Label>
              <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                <SelectTrigger id="recurring-payment" className="h-11 rounded-xl bg-sunken border-line font-bold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m.value} value={m.value} className="font-bold">
                      {paymentMethodLabel(t, m.value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recurring-recipient" className="text-[10px] font-black text-content-secondary">
                {t("expenses.fieldRecipient")}
                {receiptRequired ? <span className="text-danger"> *</span> : null}
              </Label>
              <Input
                id="recurring-recipient"
                value={recipient}
                onChange={(event) => setRecipient(event.target.value)}
                className="h-11 rounded-xl bg-sunken border-line font-bold"
                placeholder={receiptRequired ? t("expenses.recipientPlaceholderRequired") : t("expenses.recipientPlaceholderOptional")}
                aria-invalid={receiptRequired && !recipient.trim()}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recurring-frequency" className="text-[10px] font-black text-content-secondary">
                {t("expenses.recurringFrequency")}
              </Label>
              <Select value={frequency} onValueChange={(value) => setFrequency(value as "weekly" | "monthly")}>
                <SelectTrigger id="recurring-frequency" className="h-11 rounded-xl bg-sunken border-line font-bold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="monthly" className="font-bold">{t("expenses.recurringMonthly")}</SelectItem>
                  <SelectItem value="weekly" className="font-bold">{t("expenses.recurringWeekly")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {frequency === "monthly" ? (
              <div className="space-y-1.5">
                <Label htmlFor="recurring-day" className="text-[10px] font-black text-content-secondary">
                  {t("expenses.recurringDayOfMonth")}
                </Label>
                <Input
                  id="recurring-day"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="28"
                  value={dayOfMonth}
                  onChange={(event) => setDayOfMonth(event.target.value)}
                  className="h-11 rounded-xl bg-sunken border-line font-bold"
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="recurring-weekday" className="text-[10px] font-black text-content-secondary">
                  {t("expenses.recurringWeekday")}
                </Label>
                <Select value={weekday} onValueChange={setWeekday}>
                  <SelectTrigger id="recurring-weekday" className="h-11 rounded-xl bg-sunken border-line font-bold">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    {WEEKDAY_OPTIONS.map((day) => (
                      <SelectItem key={day} value={String(day)} className="font-bold">
                        {weekdayLabel[day]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="recurring-start" className="text-[10px] font-black text-content-secondary">
                {t("expenses.recurringStart")}
              </Label>
              <Input
                id="recurring-start"
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
                className="h-11 rounded-xl bg-sunken border-line font-bold"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={createMutation.isPending || !formValid} className="h-11 gap-2 rounded-xl px-5 text-xs font-black">
              <RefreshCw size={13} aria-hidden className={cn(createMutation.isPending && "animate-spin")} />
              {t("expenses.recurringAdd")}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

export default RecurringExpensesPanel;
