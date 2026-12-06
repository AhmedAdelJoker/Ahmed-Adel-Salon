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
  payload: Record<string, unknown>;
}

type AnyRecord = Record<string, unknown>;

function mapView(row: AnyRecord): SavedView {
  return {
    id: Number(row.id),
    name: String(row.name ?? ""),
    payload: (row.payload ?? {}) as Record<string, unknown>,
  };
}

/**
 * Per-user saved reports views (server-side, see /saved-views).
 * One list per account: applying a view restores range + hub view + tab.
 */
export function useSavedViews(kind: string = "reports") {
  const { t } = useTranslation("owner");
  const queryClient = useQueryClient();
  const queryKey = ["saved-views", kind] as const;

  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const res = await api.get("/saved-views", { params: { kind } });
      const rows = Array.isArray(res.data) ? (res.data as AnyRecord[]) : [];
      return rows.map(mapView);
    },
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey });

  const saveMutation = useMutation({
    mutationFn: async ({
      name,
      payload,
    }: {
      name: string;
      payload: Record<string, unknown>;
    }) => {
      const res = await api.post("/saved-views", { kind, name, payload });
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
    saveView: (name: string, payload: Record<string, unknown>) =>
      saveMutation.mutateAsync({ name, payload }),
    deleteView: (id: number) => deleteMutation.mutateAsync(id),
    saving: saveMutation.isPending,
  };
}
