import { useQuery } from "@tanstack/react-query";
import { CalendarDays } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Money } from "@/components/shared/Money";
import api from "@/services/api";
import { longDayLabel, salonTime } from "@/lib/format/salonTime";
import { moneyToNumber, type Money as MoneyValue } from "@/features/invoices/utils/invoice";

import { OpEmpty } from "@/features/operational-reports/components/OpPrimitives";
import { paymentMethodKey } from "@/features/operational-reports/utils";

interface DayInvoiceRow {
  id: number;
  invoice_no: string;
  customer_name: string;
  barber_name: string;
  payment_method: string;
  total_amount: MoneyValue;
  is_voided: boolean;
  created_at: string;
}

/**
 * One day's invoices, opened from a chart point (or the best-day insight).
 *
 * The chart click used to silently narrow the whole report to that day;
 * now it answers the question the click actually asked — "show me this
 * day" — and offers the range narrowing as an explicit footer action.
 * Rows open the invoice in the invoices page search, the same deep link
 * the command palette uses.
 */
export function DayInvoicesDialog({
  date,
  onClose,
  onOpenInvoice,
  onViewDay,
}: {
  date: string | null;
  onClose: () => void;
  onOpenInvoice: (invoiceNo: string) => void;
  onViewDay: (date: string) => void;
}) {
  const { t } = useTranslation("owner");

  const { data, isLoading, isError } = useQuery({
    queryKey: ["operational-day-invoices", date],
    queryFn: async () =>
      (
        await api.get("/invoices", {
          params: { from_date: date, to_date: date, page: 1, page_size: 50 },
        })
      ).data as { items?: DayInvoiceRow[]; total?: number },
    enabled: date !== null,
    staleTime: 30_000,
    retry: false,
  });

  const rows = data?.items ?? [];

  return (
    <Dialog
      open={date !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {date ? t("opRep.dayDrill.title", { date: longDayLabel(date) }) : ""}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {date ? t("opRep.dayDrill.title", { date: longDayLabel(date) }) : ""}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="h-48 animate-pulse rounded-xl bg-sunken/60" aria-hidden="true" />
        ) : isError ? (
          <OpEmpty title={t("opRep.panel.unavailable")} />
        ) : !rows.length ? (
          <OpEmpty title={t("opRep.dayDrill.emptyTitle")} hint={t("opRep.dayDrill.emptyHint")} />
        ) : (
          <div className="max-h-[55vh] space-y-1 overflow-y-auto pe-1">
            {rows.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => onOpenInvoice(row.invoice_no)}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-start transition-colors hover:bg-sunken/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <bdi dir="ltr" className="text-xs font-black tabular-nums text-content">
                      {row.invoice_no}
                    </bdi>
                    {row.is_voided && (
                      <Badge
                        variant="outline"
                        size="sm"
                        className="border-danger-line text-[11px] text-danger"
                      >
                        {t("opRep.history.voided")}
                      </Badge>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] font-bold text-content-secondary">
                    {row.customer_name}
                    {row.barber_name && row.barber_name !== "N/A" ? ` · ${row.barber_name}` : ""}
                    {" · "}
                    {salonTime(row.created_at)}
                  </span>
                </span>
                <span className="shrink-0 text-end">
                  <Money value={moneyToNumber(row.total_amount)} className="text-xs font-black" />
                  <span className="mt-0.5 block text-[11px] font-bold text-content-tertiary">
                    {t(paymentMethodKey(row.payment_method))}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}

        {date && (
          <div className="flex justify-end border-t border-line pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-2 rounded-xl px-3 text-[11px] font-black"
              onClick={() => onViewDay(date)}
            >
              <CalendarDays size={14} aria-hidden="true" />
              {t("opRep.dayDrill.viewDayRange")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
