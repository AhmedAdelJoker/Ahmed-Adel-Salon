import { useTranslation } from "react-i18next";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import cashboxService from "@/services/cashboxService";
import { adaptList } from "@/services/apiAdapter";
import { getApiErrorMessage } from "@/lib/core/utils";
import type { Transaction, CashboxListParams } from "@/types/cashbox";
import type { ScopeRange } from "@/features/cashbox/utils/cashboxHelpers";

/**
 * Paginated ledger query (extracted from useCashbox - CBX-005).
 *
 * Keyed by the resolved scope range + the active filters + pagination, with
 * keepPreviousData so page changes do not blank the table. The query key is
 * byte-identical to the original (including the `?? ""` coercions) so socket
 * invalidations on ["cashbox"] and filter changes keep sharing one cache.
 * `direction` is typed inline (identical to the CashDirectionTab union that
 * stays exported from useCashbox) to avoid a hook<->facade import cycle.
 */
export function useCashboxLedger({
  scopeRange,
  debouncedSearch,
  direction,
  paymentMethod,
  typeFilter,
  currentPage,
  pageSize,
}: {
  scopeRange: ScopeRange;
  debouncedSearch: string;
  direction: "all" | "in" | "out" | "voided";
  paymentMethod: string;
  typeFilter: string;
  currentPage: number;
  pageSize: number;
}) {
  const { t } = useTranslation("owner");

  const transactionsQuery = useQuery({
    queryKey: [
      "cashbox", "transactions",
      scopeRange.from ?? "", scopeRange.to ?? "",
      debouncedSearch, direction, paymentMethod, typeFilter, currentPage, pageSize,
    ],
    queryFn: async () => {
      const params: CashboxListParams = {
        limit: pageSize,
        page: currentPage,
        from_date: scopeRange.from,
        to_date: scopeRange.to,
      };
      if (debouncedSearch) params.q = debouncedSearch;
      // Every total on this screen excludes voided movements, so the ledger
      // excludes them too — otherwise a voided payout still shows up under
      // the in/out tabs while the KPIs say it never happened.
      if (direction === "voided") {
        params.is_voided = true;
      } else {
        params.is_voided = false;
        if (direction === "in" || direction === "out") params.direction = direction;
      }
      if (paymentMethod !== "all") params.payment_method = paymentMethod;
      if (typeFilter !== "all") params.type = typeFilter;
      return cashboxService.listTransactions(params);
    },
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  const transactions = adaptList<Transaction>(transactionsQuery.data?.items ?? []);
  const totalCount = transactionsQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    transactions,
    totalCount,
    totalPages,
    loading: transactionsQuery.isLoading,
    transactionsLoading: transactionsQuery.isFetching,
    transactionsError: transactionsQuery.error
      ? getApiErrorMessage(transactionsQuery.error, t("cashbox.txLoadError"))
      : null,
    refetch: transactionsQuery.refetch,
    isRefetching: transactionsQuery.isRefetching,
  };
}