import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";

import api from "@/services/api";
import { getApiErrorMessage } from "@/lib/core/utils";
import type { ExpenseSavedView, ExpenseSavedViewPayload } from "@/types/expenses";

const QUERY_KEY = ["saved-views", "expenses"] as const;
const RANGES = new Set(["all", "thisMonth", "lastMonth", "thisYear", "custom"]);
const SORTS = new Set(["-expense_date", "-amount", "title"]);

type AnyRecord = Record<string, unknown>;

function text(payload: AnyRecord, key: string, fallback = ""): string {
  const value = payload[key];
  return value == null ? fallback : String(value);
}

function mapView(row: AnyRecord): ExpenseSavedView {
  const payload = (row.payload ?? {}) as AnyRecord;
  const range = text(payload, "range", "custom");
  const sort = text(payload, "sort", "-expense_date");
  return {
    id: Number(row.id),
    name: String(row.name ?? ""),
    payload: {
      q: text(payload, "q"),
      category: text(payload, "category", "all") || "all",
      payment_method: text(payload, "payment_method", "all") || "all",
      status: text(payload, "status", "all") || "all",
      created_by: text(payload, "created_by", "all") || "all",
      date_from: text(payload, "date_from"),
      date_to: text(payload, "date_to"),
      range: RANGES.has(range) ? range : "custom",
      sort: SORTS.has(sort) ? sort : "-expense_date",
      analytics_month: text(payload, "analytics_month"),
    },
  };
}

/**
 * Per-user saved expense ledger views (server-side, kind=expenses).
 * Each view is a named snapshot of the ledger filter state.
 */
export function useExpenseSavedViews() {
  const { t } = useTranslation("owner");
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await api.get("/saved-views", { params: { kind: "expenses" } });
      const rows = Array.isArray(res.data) ? (res.data as AnyRecord[]) : [];
      return rows.map(mapView);
    },
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  const saveMutation = useMutation({
    mutationFn: async ({ name, payload }: { name: string; payload: ExpenseSavedViewPayload }) => {
      const res = await api.post("/saved-views", { kind: "expenses", name, payload });
      return mapView(res.data as AnyRecord);
    },
    onSuccess: () => {
      toast.success(t("expenses.savedViews.saved"));
      void invalidate();
    },
    onError: (error) =>
      toast.error(getApiErrorMessage(error, t("expenses.savedViews.saveError"))),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/saved-views/${id}`);
    },
    onSuccess: () => {
      toast.success(t("expenses.savedViews.deleted"));
      void invalidate();
    },
    onError: (error) =>
      toast.error(getApiErrorMessage(error, t("expenses.savedViews.saveError"))),
  });

  return {
    savedViews: query.data ?? [],
    loading: query.isLoading,
    saveView: (name: string, payload: ExpenseSavedViewPayload) =>
      saveMutation.mutateAsync({ name, payload }),
    deleteView: (id: number) => deleteMutation.mutateAsync(id),
    saving: saveMutation.isPending,
  };
}
