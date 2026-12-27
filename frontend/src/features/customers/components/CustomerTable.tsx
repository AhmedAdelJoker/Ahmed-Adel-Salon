/** Customers CustomerTable (moved from Customers page, no logic changes). */
import {
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Eye,
  History,
  Trash2,
} from "lucide-react";
import { Button, Badge } from "@/components/ui";
import { cn, formatCurrency } from "@/lib/core/utils";
import {
  customerId,
  customerName,
  getInitials,
  secondPhone,
  getTierInfo,
} from "@/features/customers/utils/customer";
import { EmptyState } from "@/components/shared/EmptyState";
import { TableCard } from "@/components/shared/TableCard";
import type { Customer } from "@/features/customers/types";
import { useTranslation } from "react-i18next";

export default function CustomerTable({
  rows,
  loading,
  canArchive,
  onOpenDetails,
  onNavigate,
  onDelete,
  emptyTitle,
  emptyHint,
  showClearFilter = false,
  onClearFilter,
  selectedIds = new Set(),
  onSelect,
  onSelectAll,
  isAllSelected = false,
  sortKey = null,
  sortDir = "asc",
  onSort,
}: {
  rows: Customer[];
  loading: boolean;
  canArchive: boolean;
  onOpenDetails: (customer: Customer) => void;
  onNavigate: (id: number | string) => void;
  onDelete: (customer: Customer) => void;
  emptyTitle?: string;
  emptyHint?: string;
  showClearFilter?: boolean;
  onClearFilter?: () => void;
  selectedIds?: Set<number | string>;
  onSelect?: (id: number | string) => void;
  onSelectAll?: () => void;
  isAllSelected?: boolean;
  /** Server-side sort state (sorting only the current page was misleading). */
  sortKey?: string | null;
  sortDir?: "asc" | "desc";
  onSort?: (key: string) => void;
}) {
  const { t } = useTranslation("customers");

  const SortHeader = ({ label, sort }: { label: string; sort?: string }) => (
    <th className="px-4 py-3" aria-sort={
      sort && sortKey === sort
        ? sortDir === "asc"
          ? "ascending"
          : "descending"
        : "none"
    }>
      {sort ? (
        <button
          type="button"
          onClick={() => sort && onSort?.(sort)}
          className="inline-flex items-center gap-1 text-[11px] font-black text-content-secondary transition-colors hover:text-content"
        >
          {label}
          {sortKey === sort ? (
            sortDir === "asc" ? (
              <ChevronUp size={12} />
            ) : (
              <ChevronDown size={12} />
            )
          ) : (
            <ChevronsUpDown size={12} className="opacity-40" />
          )}
        </button>
      ) : (
        <span className="text-[11px] font-black text-content-secondary">
          {label}
        </span>
      )}
    </th>
  );

  return (
    <TableCard title={t("table.title", { defaultValue: t("page.title") })} count={rows.length}>
      <div className="scroll-x">
            <table className="min-w-[52rem] w-full text-end">
              <thead>
                <tr className="border-b border-line bg-sunken">
                  <th className="px-4 py-3 text-center">
                    <input
                      type="checkbox"
                      checked={isAllSelected}
                      onChange={onSelectAll}
                      aria-label={t("bulk.selectAll")}
                    />
                  </th>
                  <SortHeader label={t("table.customerProfile")} sort="name" />
                  <th className="px-4 py-3 text-[10px] font-black text-content-secondary">
                    {t("table.contact")}
                  </th>
                  <SortHeader label={t("table.visits")} sort="visits" />
                  <SortHeader label={t("table.spend")} sort="spend" />
                  <th className="px-4 py-3 text-center text-[10px] font-black text-content-secondary">
                    {t("table.actions")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {rows.map((customer, index) => {
                  const tier = getTierInfo(customer.current_tier);
                    const rowId = customerId(customer);
                    const visits = Number(customer.visits_count || customer.visits || 0);
                    // Visit class is its own axis (the `vip` filter's legacy
                    // name means "frequent"), never the loyalty tier.
                    const visitSegment =
                      visits > 10 ? "frequent" : visits >= 2 ? "regular" : "new";
                    const visitsVariant: "warning" | "info" | "outline" =
                      visits > 10 ? "warning" : visits >= 2 ? "info" : "outline";
                  return (
                  <tr
                    key={rowId || index}
                    className={cn(
                      "cursor-pointer transition hover:bg-sunken/60",
                      loading && "pointer-events-none opacity-50",
                    )}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenDetails(customer)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onOpenDetails(customer);
                      }
                    }}
                  >
                    <td className="px-4 py-3 text-center">
                      <input
                        type="checkbox"
                        checked={rowId != null && selectedIds.has(rowId)}
                        onChange={(e) => {
                          e.stopPropagation();
                          if (rowId != null) onSelect?.(rowId);
                        }}
                        aria-label={t("table.selectRow", {
                          name: customerName(customer),
                        })}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-xs font-black text-accent">
                          {getInitials(customerName(customer))}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-black text-content">
                              {customerName(customer)}
                            </span>
                            <span
                              title={t("badges.loyalty", { tier: t(tier.label) })}
                              className={cn(
                                "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-black",
                                tier.bg,
                                tier.color,
                              )}
                            >
                              <tier.icon size={9} aria-hidden="true" /> {t(tier.label)}
                            </span>
                          </div>
                          <div className="text-[11px] font-bold text-content-secondary">
                            #{customerId(customer) || "---"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-black" dir="ltr">
                      <div className="text-content">{customer.phone || "---"}</div>
                      {secondPhone(customer) ? (
                        <div className="mt-0.5 text-[11px] font-bold text-content-secondary">
                          {secondPhone(customer)}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={visitsVariant}>
                        {t("table.visitBadge", {
                          segment: t(`visitSegment.${visitSegment}`),
                          count: visits,
                        })}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-center text-xs font-black text-success">
                      {formatCurrency(
                        customer.lifetime_spend ||
                          customer.total_spend ||
                          customer.totalSpend ||
                          0,
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-center gap-1.5">
                        <Button
                          variant="primary"
                          size="icon"
                          title={t("table.viewProfile")}
                          aria-label={t("table.viewProfile")}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (rowId != null) onNavigate(rowId);
                          }}
                        >
                          <Eye size={16} aria-hidden="true" />
                        </Button>
                        <Button
                          variant="secondary"
                          size="icon"
                          title={t("table.quickOpen")}
                          aria-label={t("table.quickOpen")}
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpenDetails(customer);
                          }}
                        >
                          <History size={16} aria-hidden="true" />
                        </Button>
                        {canArchive && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-danger hover:text-danger"
                            title={t("table.archive")}
                            aria-label={t("table.archive")}
                            onClick={(event) => {
                              event.stopPropagation();
                              onDelete(customer);
                            }}
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6">
                      <EmptyState
                        title={emptyTitle || t("table.emptyTitle")}
                        message={emptyHint}
                        variant="section"
                        action={
                          showClearFilter && onClearFilter ? (
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label={t("toolbar.clearFilters")}
onClick={onClearFilter}
                              className="mt-2 rounded-xl text-xs font-black"
                            >
                              {t("toolbar.clearFilters")}
                            </Button>
                          ) : undefined
                        }
                      />
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
    </TableCard>
  );
}
