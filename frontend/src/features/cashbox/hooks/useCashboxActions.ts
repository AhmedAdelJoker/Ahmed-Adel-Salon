import { useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import cashboxService from "@/services/cashboxService";
import { getApiErrorMessage } from "@/lib/core/utils";
import type { CreateCashTransactionPayload } from "@/types/cashbox";

/**
 * Cashbox write actions (extracted from useCashbox - CBX-005).
 *
 * Idempotent manual cash entry, voiding, and receipt download. Both mutations
 * invalidate the whole ["cashbox"] namespace, so a booked movement refreshes
 * the overview, the ledger and the month statement together. The idempotency
 * key lifecycle (lazy init, retain on failure, rotate on success) lives here;
 * the page also rotates it when the entry modal opens for a fresh intent.
 */
export function useCashboxActions() {
  const { t } = useTranslation("owner");
  const queryClient = useQueryClient();

  // Phase 0 idempotency: one key per manual-entry intent. A failed submit
  // keeps the key (retry replays the same intent); success or opening the
  // modal for a fresh entry rotates it (new intent).
  const cashCreateKeyRef = useRef<string>("");
  const rotateCashCreateKey = useCallback(() => {
    cashCreateKeyRef.current =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `cash-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }, []);

  const createMutation = useMutation({
    mutationFn: (payload: CreateCashTransactionPayload) =>
      cashboxService.createTransaction({
        ...payload,
        idempotency_key: payload.idempotency_key ?? cashCreateKeyRef.current,
      }),
    onSuccess: () => {
      rotateCashCreateKey();
      toast.success(t("cashbox.txCreateSuccess"));
      void queryClient.invalidateQueries({ queryKey: ["cashbox"] });
    },
  });

  const createTransaction = useCallback(
    async (payload: CreateCashTransactionPayload) => {
      try {
        if (!cashCreateKeyRef.current) rotateCashCreateKey();
        await createMutation.mutateAsync(payload);
        return true;
      } catch (err) {
        toast.error(getApiErrorMessage(err, t("cashbox.txCreateError")));
        return false;
      }
    },
    [createMutation, rotateCashCreateKey, t],
  );

  const voidMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number | string; reason: string }) =>
      cashboxService.voidTransaction(id, reason),
    onSuccess: () => {
      toast.success(t("cashbox.voidSuccess"));
      void queryClient.invalidateQueries({ queryKey: ["cashbox"] });
    },
  });

  const voidTransaction = useCallback(
    async (id: number | string, reason: string) => {
      try {
        await voidMutation.mutateAsync({ id, reason });
        return true;
      } catch (err) {
        toast.error(getApiErrorMessage(err, t("cashbox.voidError")));
        return false;
      }
    },
    [voidMutation, t],
  );

  const downloadReceipt = useCallback(
    async (id: number | string) => {
      const toastId = "cash-receipt";
      try {
        toast.loading(t("cashbox.receiptLoading"), { id: toastId });
        const blob = await cashboxService.downloadReceiptPdf(id);
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `receipt_TX_${id}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
        toast.success(t("cashbox.receiptSuccess"), { id: toastId });
      } catch (err) {
        toast.error(getApiErrorMessage(err, t("cashbox.receiptError")), { id: toastId });
      }
    },
    [t],
  );

  return { rotateCashCreateKey, createTransaction, voidTransaction, downloadReceipt };
}