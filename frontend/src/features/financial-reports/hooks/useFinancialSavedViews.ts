/**
 * Saved views for the financial page: server-backed per user via
 * /saved-views (kind financial_report), with a localStorage mirror —
 * the same offline pattern as the HR roster views. The server list is
 * the source of truth when it answers; when it doesn't (offline salon
 * floor), the mirrored list takes over and saves/deletes stay local
 * until the server is reachable again.
 *
 * The lifecycle is the shared reporting hook; this wrapper keeps the
 * financial vocabulary, the storage key and the flattened row shape.
 */
import { useTranslation } from "react-i18next";

import {
  FINANCIAL_SAVED_VIEW_KIND,
  financialViewsApi,
  type FinancialSavedView,
  type FinancialViewSnapshot,
} from "@/features/financial-reports/api/savedViews";
import { useSavedViews } from "@/hooks/reporting/useSavedViews";

export function useFinancialSavedViews() {
  const { t } = useTranslation("owner");

  const shared = useSavedViews<FinancialViewSnapshot>({
    api: financialViewsApi,
    queryKey: ["saved-views", FINANCIAL_SAVED_VIEW_KIND] as const,
    storageKey: "financial.savedViews.v1",
    maxViews: 20,
    retry: false,
    staleTime: 60_000,
    messages: {
      saved: t("finRep.savedViews.savedToast"),
      deleted: t("finRep.savedViews.deletedToast"),
      saveError: t("finRep.savedViews.saveFailed"),
      deleteError: t("finRep.savedViews.deleteFailed"),
    },
  });

  return {
    views: shared.views.map(
      (row): FinancialSavedView => ({ id: row.id, name: row.name, ...row.payload }),
    ),
    viewsLoading: shared.loading,
    viewsError: shared.error,
    saveView: shared.saveView,
    removeView: shared.deleteView,
    saving: shared.saving,
  };
}
