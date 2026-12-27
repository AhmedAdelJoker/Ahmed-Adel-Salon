import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import { Ban, History, Printer, RefreshCw, RotateCcw } from "lucide-react";

import api from "@/services/api";
import { adaptList } from "@/services/apiAdapter";
import { useSalon } from "@/context/SalonContext";
import { useIntlLocale } from "@/hooks/useAppLocale";
import { formatCurrency, cn } from "@/lib/core/utils";
import { printThermalReceipt } from "@/lib/print/receipt";
import type { InvoiceItemRecord, InvoiceRecord } from "@/features/pos/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface RecentInvoicesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const RECENT_KEY = ["pos", "recent-invoices"] as const;

/**
 * Today's invoices from the till: reprint the thermal receipt without
 * leaving the POS, or request a void (reason required) — approval stays
 * with a manager via the existing adjustment-request workflow, which
 * reverses cash, stock and loyalty server-side.
 */
const RecentInvoicesDialog = ({ open, onOpenChange }: RecentInvoicesDialogProps) => {
  const { t } = useTranslation("pos");
  const locale = useIntlLocale();
  const { settings } = useSalon();
  const queryClient = useQueryClient();
  const [voidForId, setVoidForId] = useState<number | string | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [submittingVoid, setSubmittingVoid] = useState(false);
  const [returnForId, setReturnForId] = useState<number | string | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<string, string>>({});
  const [returnReason, setReturnReason] = useState("");
  const [submittingReturn, setSubmittingReturn] = useState(false);

  const invoicesQuery = useQuery({
    queryKey: RECENT_KEY,
    queryFn: async (): Promise<InvoiceRecord[]> => {
      const response = await api.get("/invoices/today");
      return adaptList(response);
    },
    enabled: open,
    staleTime: 0,
    retry: false,
  });
  const invoices = invoicesQuery.data ?? [];

  const handleReprint = async (invoice: InvoiceRecord) => {
    try {
      await printThermalReceipt(invoice, settings);
      toast.success(t("print_toasts.opened_window"));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast.error(t("print_toasts.failed", { msg: message }));
    }
  };

  const submitVoid = async (invoice: InvoiceRecord) => {
    const reason = voidReason.trim();
    if (reason.length < 3) {
      toast.error(t("recent.void_reason_ph"));
      return;
    }
    try {
      setSubmittingVoid(true);
      await api.post(`/invoices/${invoice.id}/adjustment-requests`, {
        request_type: "void",
        reason,
      });
      toast.success(t("recent.void_sent"));
      setVoidForId(null);
      setVoidReason("");
      void queryClient.invalidateQueries({ queryKey: RECENT_KEY });
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data
        ?.detail;
      toast.error(
        typeof detail === "string" && detail.trim()
          ? detail
          : t("recent.void_failed"),
      );
    } finally {
      setSubmittingVoid(false);
    }
  };

  const submitPartialReturn = async (invoice: InvoiceRecord) => {
    const items = Array.isArray(invoice.items) ? (invoice.items as InvoiceItemRecord[]) : [];
    const lines = items
      .map((item) => ({
        invoice_item_id: item.id,
        quantity: Number.parseInt(returnQtys[String(item.id)] || "0", 10),
      }))
      .filter((line) => Number.isFinite(line.quantity) && line.quantity > 0);
    if (lines.length === 0) {
      toast.error(t("recent.return_pick_item"));
      return;
    }
    const reason = returnReason.trim();
    if (reason.length < 3) {
      toast.error(t("recent.void_reason_ph"));
      return;
    }
    try {
      setSubmittingReturn(true);
      await api.post(`/invoices/${invoice.id}/adjustment-requests`, {
        request_type: "partial_return",
        reason,
        requested_values: { lines },
      });
      toast.success(t("recent.return_sent"));
      setReturnForId(null);
      setReturnQtys({});
      setReturnReason("");
      void queryClient.invalidateQueries({ queryKey: RECENT_KEY });
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data
        ?.detail;
      toast.error(
        typeof detail === "string" && detail.trim()
          ? detail
          : t("recent.return_failed"),
      );
    } finally {
      setSubmittingReturn(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,30rem)] rounded-3xl border-line/60 bg-raised p-0 text-content">
        <DialogHeader className="border-b border-line/60 bg-transparent px-5 pt-5 text-start">
          <DialogTitle className="flex items-center gap-2">
            <History size={18} className="text-accent" aria-hidden="true" />
            {t("recent.title")}
          </DialogTitle>
          <DialogDescription>
            {invoices.length > 0
              ? t("recent.description", { count: invoices.length })
              : t("recent.empty")}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[58vh] space-y-2 overflow-y-auto p-5 pt-4">
          {invoicesQuery.isFetching && invoices.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-content-secondary">
              <RefreshCw size={20} className="animate-spin" aria-hidden="true" />
            </div>
          ) : invoices.length === 0 ? (
            <p className="py-8 text-center text-sm font-black text-content-secondary">
              {t("recent.empty")}
            </p>
          ) : (
            invoices.map((invoice) => {
              const isVoided = Boolean(invoice.is_voided);
              const isVoiding = voidForId === invoice.id;
              return (
                <div
                  key={String(invoice.id)}
                  className="rounded-2xl border border-line/60 bg-sunken/50 p-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-black tabular-nums text-content">
                          {String(invoice.invoice_no || invoice.id)}
                        </span>
                        {isVoided && (
                          <Badge variant="danger" size="sm">
                            {t("recent.voided_badge")}
                          </Badge>
                        )}
                      </p>
                      <p className="mt-0.5 truncate text-xs font-bold text-content-secondary">
                        {String(invoice.customer_name || "—")} •{" "}
                        {invoice.created_at
                          ? new Date(String(invoice.created_at)).toLocaleTimeString(locale, {
                              hour: "2-digit",
                              minute: "2-digit",
                              hour12: true,
                            })
                          : "--:--"}
                      </p>
                    </div>
                    <p className="shrink-0 font-mono text-base font-black tabular-nums text-accent">
                      {formatCurrency(invoice.total_amount)}
                    </p>
                  </div>

                  <div className="mt-2.5 flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="touch-target h-9 rounded-lg font-black"
                      onClick={() => void handleReprint(invoice)}
                    >
                      <Printer size={14} aria-hidden="true" />
                      {t("recent.reprint")}
                    </Button>
                    {!isVoided && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="touch-target h-9 rounded-lg font-black text-danger hover:bg-danger/10"
                        aria-expanded={isVoiding}
                        onClick={() => {
                          setVoidForId(isVoiding ? null : invoice.id);
                          setVoidReason("");
                        }}
                      >
                        <Ban size={14} aria-hidden="true" />
                        {t("recent.request_void")}
                      </Button>
                    )}
                    {!isVoided && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="touch-target h-9 rounded-lg font-black text-warning hover:bg-warning/10"
                        aria-expanded={returnForId === invoice.id}
                        onClick={() => {
                          setReturnForId(returnForId === invoice.id ? null : invoice.id);
                          setReturnQtys({});
                          setReturnReason("");
                          setVoidForId(null);
                        }}
                      >
                        <RotateCcw size={14} aria-hidden="true" />
                        {t("recent.partial_return")}
                      </Button>
                    )}
                  </div>

                  {isVoiding && (
                    <div className={cn("mt-2.5 flex gap-1.5 border-t border-line/60 pt-2.5")}>
                      <Input
                        value={voidReason}
                        onChange={(event) => setVoidReason(event.target.value)}
                        placeholder={t("recent.void_reason_ph")}
                        aria-label={t("recent.void_reason_ph")}
                        className="h-10 flex-1 text-xs font-bold"
                        autoFocus
                      />
                      <Button
                        size="sm"
                        variant="danger"
                        className="touch-target h-10 shrink-0 rounded-lg font-black"
                        disabled={submittingVoid}
                        onClick={() => void submitVoid(invoice)}
                      >
                        {t("recent.void_submit")}
                      </Button>
                    </div>
                  )}

                  {returnForId === invoice.id && (
                    <div className="mt-2.5 space-y-2 border-t border-line/60 pt-2.5">
                      {(Array.isArray(invoice.items) ? invoice.items : []).map(
                        (item: InvoiceItemRecord) => (
                          <div
                            key={String(item.id)}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="min-w-0 truncate text-xs font-bold text-content">
                              {String(item.service_name || item.name || "—")}
                              <span className="ms-1.5 tabular-nums text-content-secondary">
                                ×{Number(item.quantity || 1)}
                              </span>
                            </span>
                            <Input
                              type="number"
                              min={0}
                              max={Number(item.quantity || 1)}
                              inputMode="numeric"
                              aria-label={String(item.service_name || item.name || "")}
                              value={returnQtys[String(item.id)] ?? ""}
                              onChange={(event) =>
                                setReturnQtys((prev) => ({
                                  ...prev,
                                  [String(item.id)]: event.target.value,
                                }))
                              }
                              className="h-9 w-20 shrink-0 text-center text-xs font-black tabular-nums"
                            />
                          </div>
                        ),
                      )}
                      <div className="flex gap-1.5">
                        <Input
                          value={returnReason}
                          onChange={(event) => setReturnReason(event.target.value)}
                          placeholder={t("recent.void_reason_ph")}
                          aria-label={t("recent.void_reason_ph")}
                          className="h-10 flex-1 text-xs font-bold"
                        />
                        <Button
                          size="sm"
                          variant="danger"
                          className="touch-target h-10 shrink-0 rounded-lg font-black"
                          disabled={submittingReturn}
                          onClick={() => void submitPartialReturn(invoice)}
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                          {t("recent.return_submit")}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default RecentInvoicesDialog;
