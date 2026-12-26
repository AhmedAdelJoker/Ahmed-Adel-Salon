/**
 * Saved views for the financial page: server-backed per user via
 * /saved-views (kind financial_report), with a localStorage mirror —
 * the same offline pattern as the HR roster views. The server list is
 * the source of truth when it answers; when it doesn't (offline salon
 * floor), the mirrored list takes over and saves/deletes stay local
 * until the server is reachable again.
 */
import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";

import {
  createFinancialSavedView,
  deleteFinancialSavedView,
  FINANCIAL_SAVED_VIEW_KIND,
  listFinancialSavedViews,
  updateFinancialSavedView,
  type FinancialSavedView,
  type FinancialViewSnapshot,
} from "@/features/financial-reports/api/savedViews";
import { getApiErrorMessage } from "@/lib/core/utils";

const QUERY_KEY = ["saved-views", FINANCIAL_SAVED_VIEW_KIND] as const;
const STORAGE_KEY = "financial.savedViews.v1";
const MAX_VIEWS = 20;

function readLocalViews(): FinancialSavedView[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (v): v is FinancialSavedView =>
        !!v &&
        typeof v === "object" &&
        typeof (v as FinancialSavedView).id === "string" &&
        typeof (v as FinancialSavedView).name === "string",
    );
  } catch {
    return [];
  }
}

function writeLocalViews(views: FinancialSavedView[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(views));
  } catch {
    // Storage denied/full: the menu still works for this session.
  }
}

export function useFinancialSavedViews() {
  const { t } = useTranslation("owner");
  const queryClient = useQueryClient();
  const [localViews, setLocalViews] = useState<FinancialSavedView[]>(readLocalViews);
  const [savingLocal, setSavingLocal] = useState(false);

  const query = useQuery<FinancialSavedView[]>({
    queryKey: QUERY_KEY,
    queryFn: listFinancialSavedViews,
    retry: false,
    staleTime: 60_000,
  });
  const serverMode = query.isSuccess;
  const views = serverMode ? (query.data ?? []) : localViews;

  // Mirror the server list locally so an offline reload still has it.
  useEffect(() => {
    if (serverMode) writeLocalViews(query.data ?? []);
  }, [serverMode, query.data]);

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  }, [queryClient]);

  const createMutation = useMutation({
    mutationFn: ({ name, snapshot }: { name: string; snapshot: FinancialViewSnapshot }) =>
      createFinancialSavedView(name, snapshot),
    onSuccess: () => {
      toast.success(t("finRep.savedViews.savedToast"));
      invalidate();
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, snapshot }: { id: string; snapshot: FinancialViewSnapshot }) =>
      updateFinancialSavedView(id, snapshot),
    onSuccess: () => {
      toast.success(t("finRep.savedViews.savedToast"));
      invalidate();
    },
  });

  const saveLocal = useCallback(
    (name: string, snapshot: FinancialViewSnapshot) => {
      const view: FinancialSavedView = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        ...snapshot,
      };
      setLocalViews((prev) => {
        const next = [view, ...prev.filter((v) => v.name !== name)].slice(0, MAX_VIEWS);
        writeLocalViews(next);
        return next;
      });
      toast.success(t("finRep.savedViews.savedToast"));
    },
    [t],
  );

  const saveView = useCallback(
    (name: string, snapshot: FinancialViewSnapshot) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      if (serverMode) {
        const existing = (query.data ?? []).find((v) => v.name === trimmed);
        // Fire-and-forget with local fallback: a mid-session server drop
        // must not lose the view the owner just named.
        const attempt = existing
          ? updateMutation.mutateAsync({ id: existing.id, snapshot })
          : createMutation.mutateAsync({ name: trimmed, snapshot });
        setSavingLocal(true);
        attempt
          .catch(() => saveLocal(trimmed, snapshot))
          .finally(() => setSavingLocal(false));
        return;
      }
      saveLocal(trimmed, snapshot);
    },
    [serverMode, query.data, createMutation, updateMutation, saveLocal],
  );

  const removeView = useCallback(
    async (id: string) => {
      if (serverMode && !id.startsWith("local-")) {
        try {
          await deleteFinancialSavedView(id);
          toast.success(t("finRep.savedViews.deletedToast"));
          invalidate();
          return;
        } catch (err) {
          // Fall through to the local list rather than failing silently.
          toast.error(getApiErrorMessage(err, t("finRep.savedViews.deleteFailed")));
          return;
        }
      }
      setLocalViews((prev) => {
        const next = prev.filter((v) => v.id !== id);
        writeLocalViews(next);
        return next;
      });
      toast.success(t("finRep.savedViews.deletedToast"));
    },
    [serverMode, invalidate, t],
  );

  return {
    views,
    viewsLoading: query.isLoading,
    viewsError: query.isError,
    saveView,
    removeView,
    saving: createMutation.isPending || updateMutation.isPending || savingLocal,
  };
}
