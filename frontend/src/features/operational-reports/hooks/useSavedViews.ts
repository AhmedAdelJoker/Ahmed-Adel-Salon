import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { useSavedViews as useSavedViewsShared } from "@/hooks/reporting/useSavedViews";
import { createSavedViewsApi } from "@/services/savedViewsService";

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

/**
 * Per-user saved reports views (server-side, see /saved-views).
 * One list per account: applying a view restores range + hub view + tab.
 *
 * The CRUD lifecycle is the shared reporting hook; this wrapper keeps the
 * reports vocabulary, the numeric ids the menu consumes and the toasts.
 */
export function useSavedViews(kind: string = "reports") {
  const { t } = useTranslation("owner");
  const savedViewsApi = useMemo(() => createSavedViewsApi({ kind }), [kind]);

  const shared = useSavedViewsShared<Record<string, unknown>>({
    api: savedViewsApi,
    queryKey: ["saved-views", kind] as const,
    toastSaveError: true,
    messages: {
      saved: t("opRep.savedViews.saved"),
      deleted: t("opRep.savedViews.deleted"),
      saveError: t("opRep.savedViews.saveError"),
    },
  });

  return {
    savedViews: shared.views.map((view) => ({
      id: Number(view.id),
      name: view.name,
      payload: view.payload,
    })),
    loading: shared.loading,
    saveView: (name: string, payload: Record<string, unknown>) =>
      shared.saveView(name, payload),
    deleteView: (id: number) => shared.deleteView(String(id)),
    saving: shared.saving,
  };
}
