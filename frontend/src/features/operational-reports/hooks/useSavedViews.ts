import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";

import api from "@/services/api";

export interface ReportsViewPayload {
  preset: string;
  range: { from: string; to: string };
  view: string;
  tab: string;
}

export interface SavedView {
  id: number;
  name: string;
  payload: ReportsViewPayload;
}

type AnyRecord = Record<string, unknown>;

const QUERY_KEY = ["saved-views", "reports"] as const;

function mapView(row: AnyRecord): SavedView {
  const payload = (row.payload ?? {}) as Partial<ReportsViewPayload>;
  return {
    id: Number(row.id),
    name: String(row.name ?? ""),
    payload: {
      preset: String(payload.preset ?? "custom"),
      range: {
        from: String(payload.range?.from ?? ""),
        to: String(payload.range?.to ?? ""),
      },
      view: String(payload.view ?? "overview"),
      tab: String(payload.tab ?? "overview"),
    },
  };
}

/**
 * Per-user saved reports views (server-side, see /saved-views).
 * One list per account: applying a view restores range + hub view + tab.
 */
export function useSavedViews() {
  const { t } = useTranslation("owner");
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await api.get("/saved-views", { params: { kind: "reports" } });
      const rows = Array.isArray(res.data) ? (res.data as AnyRecord[]) : [];
      return rows.map(mapView);
    },
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  const saveMutation = useMutation({
    mutationFn: async ({ name, payload }: { name: string; payload: ReportsViewPayload }) => {
      const res = await api.post("/saved-views", { kind: "reports", name, payload });
      return mapView(res.data as AnyRecord);
    },
    onSuccess: () => {
      toast.success(t("opRep.savedViews.saved"));
      void invalidate();
    },
    onError: () => toast.error(t("opRep.savedViews.saveError")),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/saved-views/${id}`);
    },
    onSuccess: () => {
      toast.success(t("opRep.savedViews.deleted"));
      void invalidate();
    },
    onError: () => toast.error(t("opRep.savedViews.saveError")),
  });

  return {
    savedViews: query.data ?? [],
    loading: query.isLoading,
    saveView: (name: string, payload: ReportsViewPayload) =>
      saveMutation.mutateAsync({ name, payload }),
    deleteView: (id: number) => deleteMutation.mutateAsync(id),
    saving: saveMutation.isPending,
  };
}
