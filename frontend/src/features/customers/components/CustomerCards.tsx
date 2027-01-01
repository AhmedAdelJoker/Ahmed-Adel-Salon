/** Customers CustomerCards (moved from Customers page, no logic changes). */
import { motion } from "framer-motion";
import { History, Loader2, Trash2 } from "lucide-react";
import { Button, Badge } from "@/components/ui";
import { cn, formatCurrency } from "@/lib/core/utils";
import {
  customerId,
  customerName,
  getInitials,
  getTierInfo,
} from "@/features/customers/utils/customer";
import type { Customer } from "@/features/customers/types";
import { EmptyState } from "@/components/shared/EmptyState";
import { useTranslation } from "react-i18next";

export default function CustomerCards({
  rows,
  loading = false,
  canArchive,
  onOpenDetails,
  onDelete,
  emptyTitle,
  emptyHint,
  showClearFilter = false,
  onClearFilter,
  selectedIds = new Set(),
  onSelect,
}: {
  rows: Customer[];
  /** Busy state for a refetch over existing rows (CUST-27). */
  loading?: boolean;
  canArchive: boolean;
  onOpenDetails: (customer: Customer) => void;
  onDelete: (customer: Customer) => void;
  emptyTitle?: string;
  emptyHint?: string;
  showClearFilter?: boolean;
  onClearFilter?: () => void;
  selectedIds?: Set<number | string>;
  onSelect?: (id: number | string) => void;
}) {
  const { t } = useTranslation("customers");
  const visitsOf = (customer: Customer) =>
    Number(customer.visits_count || customer.visits || 0);
  return (
          <div className="relative p-3 sm:p-4" aria-busy={loading}>
            {loading && (
              <div
                role="status"
                className="pointer-events-none absolute inset-0 z-20 flex items-start justify-center rounded-2xl bg-raised/50 pt-10"
              >
                <span className="inline-flex items-center gap-2 rounded-full border border-line/60 bg-raised px-3 py-1.5 text-[11px] font-black text-content-secondary shadow-soft">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  {t("page.loading")}
                </span>
              </div>
            )}
            <div
              className={cn(
                "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3",
                loading && "pointer-events-none opacity-60",
              )}
            >
              {rows.map((customer, index) => {
                const rowId = customerId(customer);
                const tier = getTierInfo(customer.current_tier);
                const visits = visitsOf(customer);
                // Visit class is its own axis (the `vip` filter's legacy
                // name means "frequent"), never the loyalty tier.
                const visitSegment =
                  visits > 10 ? "frequent" : visits >= 2 ? "regular" : "new";
                const visitsVariant: "warning" | "info" | "outline" =
                  visits > 10 ? "warning" : visits >= 2 ? "info" : "outline";
                return (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0 }}
                  key={rowId || index}
                  className={cn(
                    "group relative flex flex-col rounded-2xl border border-line/60 bg-raised p-4 hover:border-accent/40 hover:shadow-premium transition-all",
                    rowId != null && selectedIds.has(rowId) &&
                      "ring-2 ring-accent",
                  )}
                >
                  <div className="flex items-start justify-between mb-3">
                    <input
                      type="checkbox"
                      checked={rowId != null && selectedIds.has(rowId)}
                      onChange={(e) => {
                        e.stopPropagation();
                        if (rowId != null) onSelect?.(rowId);
                      }}
                      aria-label={t("cards.select", {
                        name: customerName(customer),
                      })}
                      className="relative z-10 mt-0.5"
                    />
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-sm font-black text-accent">
                        {getInitials(customerName(customer))}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h3 className="font-black text-sm text-content leading-tight">
                            {/* Stretched button: the whole card stays clickable
                                without wrapping nested buttons in role="button". */}
                            <button
                              type="button"
                              onClick={() => onOpenDetails(customer)}
                              aria-label={`${customerName(customer)}${customer.phone ? ` — ${customer.phone}` : ""}`}
                              className="rounded-sm text-start hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 after:absolute after:inset-0 after:content-['']"
                            >
                              {customerName(customer)}
                            </button>
                          </h3>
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
                        <p className="text-[11px] font-bold text-content-secondary">
                          #{customerId(customer) || "---"}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant={visitsVariant}
                      className="rounded-md px-2 py-0.5 text-[10px] font-black shrink-0"
                    >
                      {t("table.visitBadge", {
                        segment: t(`visitSegment.${visitSegment}`),
                        count: visits,
                      })}
                    </Badge>
                  </div>
                  <div className="space-y-2 text-xs mb-3">
                    <div className="flex items-center justify-between">
                      <span className="text-content-secondary font-bold">{t("cards.phoneLabel")}:</span>
                      <span className="font-black text-content" dir="ltr">
                        {customer.phone || "---"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-content-secondary font-bold">{t("cards.spendLabel")}:</span>
                      {/* emerald-700 (`success-content`) is the token designed
                          for text on light surfaces: 5.49:1 on white vs 3.77:1
                          for emerald-600 (`success`). */}
                      <span className="font-black text-success-content">
                        {formatCurrency(
                          customer.lifetime_spend ||
                            customer.total_spend ||
                            customer.totalSpend ||
                            0,
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="relative z-10 flex items-center gap-2 pt-3 border-t border-line/40 mt-auto">
                    <Button
                      variant="secondary"
                      className="flex-1 h-9 rounded-xl text-[11px] font-black"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDetails(customer);
                      }}
                    >
                      <History className="h-3.5 w-3.5 ms-1.5" aria-hidden="true" /> {t("cards.record")}
                    </Button>
                    {canArchive && (
                      <Button
                        variant="ghost"
                        className="w-9 h-9 rounded-xl text-danger/60 hover:text-danger hover:bg-danger/10"
                        aria-label={t("cards.archive")}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDelete(customer);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                  </motion.div>
                );
              })}
            </div>
            {rows.length === 0 && (
              <EmptyState
                title={emptyTitle || t("cards.emptyTitle")}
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
            )}
          </div>
  );
}
