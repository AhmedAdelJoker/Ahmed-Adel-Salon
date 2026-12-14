import { Filter, Search, User, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PremiumCard } from "@/components/shared/PremiumUI";
import type { ExpenseCreatorOption } from "@/types/expenses";
import { CATEGORY_CODES } from "@/features/expenses/constants";
import {
  LIMITS,
  PAYMENT_METHOD_VALUES,
  creatorOptionLabel,
  type ArchiveFilters as ArchiveFiltersState,
} from "./archiveHelpers";

interface ArchiveFiltersProps {
  filters: ArchiveFiltersState;
  qDraft: string;
  onQDraftChange: (value: string) => void;
  onPatch: (patch: Partial<ArchiveFiltersState>) => void;
  onReset: () => void;
  creators: ExpenseCreatorOption[];
  /** Category codes offered by the backend catalog; canonical codes if absent. */
  categoryValues?: readonly string[];
  invalidDateRange: boolean;
  hasActiveFilters: boolean;
  periodLabel: string;
  totalPages: number;
  total: number;
  categoryLabel: (value: unknown) => string;
  methodLabel: (value: unknown) => string;
}

/** The archive filter card: period, category, payment, search, creator, size. */
export function ArchiveFilters({
  filters,
  qDraft,
  onQDraftChange,
  onPatch,
  onReset,
  creators,
  categoryValues,
  invalidDateRange,
  hasActiveFilters,
  periodLabel,
  totalPages,
  total,
  categoryLabel,
  methodLabel,
}: ArchiveFiltersProps) {
  const { t } = useTranslation("owner");

  return (
    <PremiumCard
      noPadding
      animate={false}
      hoverable={false}
      className="overflow-hidden rounded-2xl shadow-soft"
    >
      <div className="space-y-5 p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-content-accent">
            <Filter size={16} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-black text-content">
              {t("expensesArch.filterTitle")}
            </h2>
            <p className="truncate text-[11px] font-bold text-content-secondary">
              {periodLabel}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onReset}
            disabled={!hasActiveFilters}
            className="me-auto min-h-11 rounded-xl px-3 text-xs font-black"
          >
            <X size={13} className="me-1" aria-hidden="true" />{" "}
            {t("expensesArch.resetFilters")}
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field id="archive-from" label={t("expensesArch.fieldFrom")}>
            <Input
              id="archive-from"
              type="date"
              value={filters.start_date}
              max={filters.end_date || undefined}
              onChange={(event) =>
                onPatch({ start_date: event.target.value })
              }
              className="h-11 min-w-0 rounded-xl border-line bg-sunken font-bold"
            />
          </Field>
          <Field id="archive-to" label={t("expensesArch.fieldTo")}>
            <Input
              id="archive-to"
              type="date"
              value={filters.end_date}
              min={filters.start_date || undefined}
              onChange={(event) =>
                onPatch({ end_date: event.target.value })
              }
              className="h-11 min-w-0 rounded-xl border-line bg-sunken font-bold"
            />
          </Field>
          <Field id="archive-category" label={t("expensesArch.fieldCategory")}>
            <Select
              value={filters.category}
              onValueChange={(value) => onPatch({ category: value })}
            >
              <SelectTrigger
                id="archive-category"
                className="h-11 w-full rounded-xl border-line bg-sunken font-bold"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["all", ...(categoryValues ?? CATEGORY_CODES)].map((value) => (
                  <SelectItem key={value} value={value}>
                    {value === "all"
                      ? t("expensesArch.all")
                      : categoryLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field id="archive-payment" label={t("expensesArch.fieldPayment")}>
            <Select
              value={filters.payment_method}
              onValueChange={(value) => onPatch({ payment_method: value })}
            >
              <SelectTrigger
                id="archive-payment"
                className="h-11 w-full rounded-xl border-line bg-sunken font-bold"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_METHOD_VALUES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value === "all"
                      ? t("expensesArch.all")
                      : methodLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_12rem]">
          <Field id="archive-search" label={t("expensesArch.fieldSearch")}>
            <div className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-secondary"
                aria-hidden="true"
              />
              <Input
                id="archive-search"
                value={qDraft}
                onChange={(event) => onQDraftChange(event.target.value)}
                placeholder={t("expensesArch.searchPlaceholder")}
                className="h-11 min-w-0 rounded-xl border-line bg-sunken pe-11 ps-9 font-bold"
              />
              {qDraft && (
                <button
                  type="button"
                  onClick={() => onQDraftChange("")}
                  aria-label={t("expensesArch.clearSearch")}
                  className="absolute end-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-content-secondary hover:bg-sunken hover:text-content"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          </Field>
          <Field id="archive-creator" label={t("expensesArch.fieldCreator")}>
            <Select
              value={filters.created_by}
              onValueChange={(value) => onPatch({ created_by: value })}
            >
              <SelectTrigger
                id="archive-creator"
                className="h-11 w-full rounded-xl border-line bg-sunken font-bold"
              >
                <User
                  size={13}
                  className="me-1 shrink-0 text-content-tertiary"
                  aria-hidden="true"
                />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">
                  {t("expensesArch.allCreators")}
                </SelectItem>
                {creators.map((creator) => (
                  <SelectItem key={creator.id} value={String(creator.id)}>
                    {creatorOptionLabel(creator)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field id="archive-limit" label={t("expensesArch.fieldLimit")}>
            <Select
              value={String(filters.limit)}
              onValueChange={(value) =>
                onPatch({ limit: Number(value), page: 1 })
              }
            >
              <SelectTrigger
                id="archive-limit"
                className="h-11 w-full rounded-xl border-line bg-sunken font-black"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LIMITS.map((limit) => (
                  <SelectItem key={limit} value={String(limit)}>
                    {t("expensesArch.perPage", { n: limit })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        {invalidDateRange && (
          <p
            role="alert"
            className="rounded-xl border border-warning-line bg-warning-soft px-3 py-2.5 text-xs font-black text-warning-content"
          >
            {t("expensesArch.invalidDateRange")}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-content-tertiary">
          <span>
            {t("expensesArch.pageOf", {
              page: filters.page,
              total: totalPages,
              count: total,
            })}
          </span>
          <span aria-hidden="true">•</span>
          <span>
            {t("expensesArch.sortHint", {
              sortBy:
                filters.sortBy === "amount"
                  ? t("expensesArch.sortAmount")
                  : t("expensesArch.sortDate"),
              dir: filters.sortDir === "asc" ? "↑" : "↓",
            })}
          </span>
        </div>
      </div>
    </PremiumCard>
  );
}

function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label
        htmlFor={id}
        className="ms-1 block text-[11px] font-black text-content-secondary"
      >
        {label}
      </label>
      {children}
    </div>
  );
}
