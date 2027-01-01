import {
  AlertTriangle,
  CreditCard,
  Eye,
  Filter,
  Package,
  RefreshCw,
  ShieldCheck,
  User,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/shared/Money";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { TableCard } from "@/components/shared/TableCard";
import {
  Pagination,
  createPaginationState,
} from "@/components/shared/Pagination";
import { formatCurrency } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import type { ExpenseCreatorOption } from "@/types/expenses";
import {
  archiveCreatorName,
  expenseDateKey,
  formatDayKey,
  getArchiveCreator,
  getStatusVariant,
  type ArchiveRow,
} from "./archiveHelpers";

interface ArchiveLedgerProps {
  items: ArchiveRow[];
  total: number;
  totalPages: number;
  loading: boolean;
  loadError: boolean;
  page: number;
  sortBy: "date" | "amount";
  sortDir: "asc" | "desc";
  creators: ExpenseCreatorOption[];
  paginator: ReturnType<typeof createPaginationState>;
  hasActiveFilters: boolean;
  categoryBreakdown: Array<[string, number]>;
  onToggleSort: (key: "date" | "amount") => void;
  onPageChange: (page: number) => void;
  onSizeChange: (size: number) => void;
  onRetry: () => void;
  onReset: () => void;
  onView: (row: ArchiveRow) => void;
  categoryLabel: (value: unknown) => string;
  methodLabel: (value: unknown) => string;
  statusLabel: (value: unknown) => string;
}

/** The settled-money ledger: error banner, category mix, table + mobile cards. */
export function ArchiveLedger({
  items,
  total,
  totalPages,
  loading,
  loadError,
  page,
  sortBy,
  sortDir,
  creators,
  paginator,
  hasActiveFilters,
  categoryBreakdown,
  onToggleSort,
  onPageChange,
  onSizeChange,
  onRetry,
  onReset,
  onView,
  categoryLabel,
  methodLabel,
  statusLabel,
}: ArchiveLedgerProps) {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const lang: "ar" | "en" = (
    i18n.resolvedLanguage ||
    i18n.language ||
    "ar"
  ).startsWith("en")
    ? "en"
    : "ar";

  const sortArrow = (key: "date" | "amount") =>
    sortBy === key ? (sortDir === "asc" ? "↑" : "↓") : "";
  const ariaSort = (key: "date" | "amount") =>
    sortBy === key
      ? sortDir === "asc"
        ? "ascending"
        : "descending"
      : "none";

  return (
    <>
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-danger-line bg-danger-soft px-4 py-3 text-danger-content"
        >
          <AlertTriangle
            size={18}
            className="shrink-0"
            aria-hidden="true"
          />
          <p className="min-w-0 flex-1 text-xs font-black">
            {t("expensesArch.loadFailed")}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={onRetry}
            className="min-h-11 rounded-xl border-danger-line bg-raised px-3 text-xs font-black text-danger-content"
          >
            <RefreshCw size={14} className="me-1.5" aria-hidden="true" />{" "}
            {t("expensesArch.retry")}
          </Button>
        </div>
      )}

      {categoryBreakdown.length > 0 && !loadError && (
        <section
          className="rounded-2xl border border-line bg-raised p-4 shadow-soft"
          aria-labelledby="archive-mix-title"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="archive-mix-title"
              className="inline-flex items-center gap-2 text-xs font-black text-content"
            >
              <Filter
                size={14}
                className="text-accent"
                aria-hidden="true"
              />{" "}
              {t("expensesArch.mixTitle")}
            </h2>
            <span className="text-[11px] font-bold text-content-tertiary">
              {t("expensesArch.mixHintPage")}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {categoryBreakdown.map(([name, amount]) => (
              <div
                key={name}
                className="flex min-w-0 items-center gap-2 rounded-full border border-line bg-sunken px-3 py-1.5"
              >
                <span className="truncate text-[11px] font-black text-content">
                  {name}
                </span>
                <span
                  className="shrink-0 text-[11px] font-black tabular-nums text-content"
                  dir="ltr"
                >
                  {formatCurrency(amount)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <TableCard
        title={t("expensesArch.tableTitle")}
        description={t("expensesArch.approvedOnly")}
        count={total}
        tools={
          <Badge
            variant="outline"
            className="rounded-full border-line-accent bg-accent-soft text-[11px] font-black text-content-accent"
          >
            <ShieldCheck size={13} className="me-1" aria-hidden="true" />{" "}
            {t("expensesArch.approvedOnly")}
          </Badge>
        }
        loading={loading}
        empty={!loading && items.length === 0}
        emptyTitle={
          loadError
            ? t("expensesArch.loadFailed")
            : t("expensesArch.noResults")
        }
        emptyDescription={
          loadError ? undefined : t("expensesArch.noResultsSub")
        }
        emptyAction={
          loadError ? (
            <Button
              variant="outline"
              size="sm"
              onClick={onRetry}
              className="min-h-11 rounded-xl px-4 font-black"
            >
              <RefreshCw size={14} className="me-1.5" aria-hidden="true" />{" "}
              {t("expensesArch.retry")}
            </Button>
          ) : hasActiveFilters ? (
            <Button
              variant="outline"
              size="sm"
              onClick={onReset}
              className="min-h-11 rounded-xl px-4 font-black"
            >
              {t("expensesArch.resetFilters")}
            </Button>
          ) : undefined
        }
        footer={
          total > 0 ? (
            <div className="space-y-1">
              <Pagination
                paginator={paginator}
                onPageChange={onPageChange}
                onSizeChange={onSizeChange}
                locale={lang}
              />
              <p className="text-center text-[11px] font-bold tabular-nums text-content-tertiary">
                {t("expensesArch.pageOnly", {
                  page,
                  total: totalPages,
                })}{" "}
                • {t("expensesArch.opsCount", { count: total })}
              </p>
            </div>
          ) : undefined
        }
      >
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full min-w-[1040px] text-start">
            <thead className="sticky top-0 z-10 border-b border-line bg-sunken/70 backdrop-blur">
              <tr>
                <th
                  scope="col"
                  aria-sort={ariaSort("date")}
                  className="px-5 py-2 text-start text-[11px] font-black text-content-secondary"
                >
                  <button
                    type="button"
                    onClick={() => onToggleSort("date")}
                    className="flex min-h-11 items-center gap-1.5 rounded-lg px-1 hover:text-content"
                  >
                    {t("expensesArch.sortDate")} {sortArrow("date")}
                  </button>
                </th>
                <th
                  scope="col"
                  className="px-5 py-4 text-start text-[11px] font-black text-content-secondary"
                >
                  {t("expensesArch.thExpense")}
                </th>
                <th
                  scope="col"
                  className="px-5 py-4 text-start text-[11px] font-black text-content-secondary"
                >
                  {t("expensesArch.thCreator")}
                </th>
                <th
                  scope="col"
                  className="px-5 py-4 text-start text-[11px] font-black text-content-secondary"
                >
                  {t("expensesArch.thCategory")}
                </th>
                <th
                  scope="col"
                  aria-sort={ariaSort("amount")}
                  className="px-5 py-2 text-start text-[11px] font-black text-content-secondary"
                >
                  <button
                    type="button"
                    onClick={() => onToggleSort("amount")}
                    className="flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg px-1 hover:text-content"
                  >
                    {t("expensesArch.sortAmount")} {sortArrow("amount")}
                  </button>
                </th>
                <th
                  scope="col"
                  className="px-5 py-4 text-start text-[11px] font-black text-content-secondary"
                >
                  {t("expensesArch.thPayment")}
                </th>
                <th
                  scope="col"
                  className="px-5 py-4 text-start text-[11px] font-black text-content-secondary"
                >
                  {t("expensesArch.thStatus")}
                </th>
                <th
                  scope="col"
                  className="px-5 py-4 text-center text-[11px] font-black text-content-secondary print:hidden"
                >
                  {t("expensesArch.thView")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {items.map((row) => {
                const title = String(
                  row.title ||
                    row.name ||
                    t("expensesArch.expenseFallback"),
                );
                const creator = getArchiveCreator(row, creators);
                const rowCreatorName = archiveCreatorName(creator);
                const creatorUsername = String(
                  creator?.username || "",
                ).trim();
                return (
                  <tr
                    key={String(row.id)}
                    className="transition-colors hover:bg-sunken/30"
                  >
                    <td className="whitespace-nowrap px-5 py-3 text-xs font-bold tabular-nums text-content-secondary">
                      {formatDayKey(expenseDateKey(row), locale)}
                    </td>
                    <td className="max-w-[280px] px-5 py-3">
                      <p className="truncate text-sm font-black text-content">
                        {title}
                      </p>
                      <p className="truncate text-[11px] font-bold text-content-tertiary">
                        {String(row.description || "—")}
                      </p>
                    </td>
                    <td className="max-w-[190px] px-5 py-3">
                      {rowCreatorName ? (
                        <>
                          <p className="truncate text-xs font-black text-content">
                            {rowCreatorName}
                          </p>
                          {creatorUsername &&
                            creatorUsername !== rowCreatorName && (
                              <p
                                className="truncate text-[11px] font-bold text-content-tertiary"
                                dir="ltr"
                              >
                                {creatorUsername}
                              </p>
                            )}
                        </>
                      ) : (
                        <span className="text-xs font-bold text-content-tertiary">
                          —
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <Badge
                        variant="outline"
                        className="rounded-full text-[11px] font-black"
                      >
                        {categoryLabel(row.category)}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-sm font-black text-content">
                      <Money value={Number(row.amount) || 0} signed />
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-xs font-bold text-content-secondary">
                      <span className="inline-flex items-center gap-1.5">
                        <CreditCard size={12} aria-hidden="true" />
                        {methodLabel(row.payment_method)}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <Badge
                        variant={getStatusVariant(row.status)}
                        className="rounded-full text-[11px] font-black"
                      >
                        {statusLabel(row.status)}
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-center print:hidden">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onView(row)}
                        aria-label={t("expensesArch.viewExpenseAria", {
                          title,
                        })}
                        className="h-11 w-11 rounded-xl border border-line bg-raised hover:bg-sunken"
                      >
                        <Eye size={15} aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 gap-3 p-4 lg:hidden">
          {items.map((row) => {
            const title = String(
              row.title || row.name || t("expensesArch.expenseFallback"),
            );
            const creator = getArchiveCreator(row, creators);
            const rowCreatorName = archiveCreatorName(creator);
            const creatorUsername = String(creator?.username || "").trim();
            return (
              <PremiumCard
                key={String(row.id)}
                noPadding
                animate={false}
                hoverable={false}
                className="space-y-3 rounded-2xl p-4 shadow-soft"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-content-secondary">
                      <Package size={16} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-content">
                        {title}
                      </p>
                      <p className="truncate text-[11px] font-bold text-content-secondary">
                        {categoryLabel(row.category)} •{" "}
                        {formatDayKey(expenseDateKey(row), locale)}
                      </p>
                      {rowCreatorName && (
                        <p className="mt-1 flex items-center gap-1 truncate text-[11px] font-bold text-content-tertiary">
                          <User
                            size={13}
                            className="shrink-0"
                            aria-hidden="true"
                          />
                          <span className="truncate">{rowCreatorName}</span>
                          {creatorUsername &&
                            creatorUsername !== rowCreatorName && (
                              <span className="shrink-0" dir="ltr">
                                ({creatorUsername})
                              </span>
                            )}
                        </p>
                      )}
                    </div>
                  </div>
                  <Badge
                    variant={getStatusVariant(row.status)}
                    className="shrink-0 rounded-full text-[11px] font-black"
                  >
                    {statusLabel(row.status)}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-line bg-sunken p-3">
                    <p className="text-[11px] font-black uppercase text-content-secondary">
                      {t("expensesArch.detailAmount")}
                    </p>
                    <p className="mt-1 font-black text-content">
                      <Money value={Number(row.amount) || 0} signed />
                    </p>
                  </div>
                  <div className="rounded-xl border border-line bg-sunken p-3">
                    <p className="text-[11px] font-black uppercase text-content-secondary">
                      {t("expensesArch.payShort")}
                    </p>
                    <p className="mt-1 truncate text-xs font-black text-content">
                      {methodLabel(row.payment_method)}
                    </p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  onClick={() => onView(row)}
                  className="h-11 w-full rounded-xl text-xs font-black"
                >
                  <Eye size={14} className="me-1.5" aria-hidden="true" />{" "}
                  {t("expensesArch.viewDetails")}
                </Button>
              </PremiumCard>
            );
          })}
        </div>
      </TableCard>
    </>
  );
}
