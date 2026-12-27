/**
 * Customers pagination — Phase 2: unified <Pagination /> component.
 *
 * Reads X-Total-Count from the upstream response and reuses the design
 * tokens shared with the rest of the app.
 */
import { useMemo } from "react";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { CUSTOMERS_PAGE_SIZE } from "@/features/customers/constants";
import { useTranslation } from "react-i18next";

export default function CustomerPagination({
  currentPage,
  totalPages,
  totalCount,
  filteredCount,
  onPage,
}: {
  currentPage: number;
  totalPages: number;
  totalCount: number;
  filteredCount: number;
  onPage: (page: number) => void;
}) {
  const { t, i18n } = useTranslation("customers");
  // Rebuild the paginator from props instead of mutating a memoized object:
  // the old empty-deps memo was created once and then patched on every render,
  // so a changed total/page could read stale values between renders (CUST-33).
  const paginator = useMemo(
    () =>
      createPaginationState({
        page: currentPage,
        size: CUSTOMERS_PAGE_SIZE,
        total: totalCount,
      }),
    [currentPage, totalCount],
  );

  return (
    <div className="card-surface mt-4 rounded-2xl px-2 sm:px-4">
      <Pagination
        paginator={paginator}
        onPageChange={onPage}
        showSizeChanger={false}
        sizePosition="right"
        locale={i18n.language.startsWith("ar") ? "ar" : "en"}
      />
      <div className="px-3 pb-2 text-center text-[10px] text-content-secondary sm:text-end">
        {t("pagination.showing", { count: filteredCount, total: totalCount })} — {t("pagination.pageOf", { page: currentPage, total: totalPages })}
      </div>
    </div>
  );
}
