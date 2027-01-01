import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/**
 * Keyset pager of the payroll archive: accumulated windows behind one
 * button instead of numbered pages - no offset scans, no drifting rows.
 *
 * The child never sees the react-query object; the page closes over
 * `fetchNextPage` and passes the scalars down.
 */
export function ArchivePager({
  loaded,
  total,
  hasNextPage,
  isFetchingNextPage,
  onLoadMore,
}: {
  loaded: number;
  total: number;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onLoadMore: () => void;
}) {
  const { t } = useTranslation("owner");

  if (total <= 0) return null;

  return (
    <div className="border-t border-line bg-sunken/30 px-3 py-3 print:hidden">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <span className="tabular-nums text-[11px] font-bold text-content-tertiary">
          {t("payrollArch.loadedCount", { loaded, total })}
        </span>
        {hasNextPage ? (
          <Button
            type="button"
            variant="outline"
            onClick={onLoadMore}
            disabled={isFetchingNextPage}
            className="h-9 rounded-xl px-4 text-[11px] font-black"
            aria-busy={isFetchingNextPage}
          >
            {isFetchingNextPage ? t("payrollArch.loading") : t("payrollArch.loadMore")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
