/**
 * Merge likely-duplicate customers into one surviving record.
 *
 * Side-by-side field comparison: every supported profile field has one row,
 * every duplicate has a column, and a radio choice picks which value to keep.
 * Loyalty/relationship aggregates are shown for comparison; backend merging
 * adds them so no history or balance is discarded.
 */
import { useCallback, useEffect, useState } from "react";
import { GitMerge, Loader2, RefreshCw } from "lucide-react";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn, formatCurrency } from "@/lib/core/utils";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { getInitials, getTierInfo } from "@/features/customers/utils/customer";
import { useTranslation } from "react-i18next";

type GroupCustomer = {
  customer_id: number;
  first_name: string;
  last_name: string;
  phone: string;
  second_phone?: string | null;
  email?: string | null;
  notes?: string | null;
  visits_count: number;
  lifetime_spend: number;
  loyalty_points?: number;
  current_tier: string;
  created_at: string;
};

type MergeField =
  | "first_name"
  | "last_name"
  | "phone"
  | "second_phone"
  | "email"
  | "notes";

type DuplicateGroup = {
  key: string;
  match_reason: "phone" | "phone_tail" | "name" | "name_fuzzy";
  phone: string;
  truncated?: boolean;
  customers: GroupCustomer[];
};

const MERGE_FIELDS: MergeField[] = [
  "first_name",
  "last_name",
  "phone",
  "second_phone",
  "email",
  "notes",
];

function displayName(customer: GroupCustomer) {
  return `${customer.first_name || ""} ${customer.last_name || ""}`.trim();
}

function fieldValue(field: MergeField, customer: GroupCustomer): string {
  const value = customer[field];
  return value == null ? "" : String(value);
}

/**
 * Default value to keep for one field: the target when it has a value,
 * otherwise the first duplicate that does. Choosing "target" blindly (the old
 * behavior) meant merging a blank email into a customer who had one silently
 * dropped it unless the user noticed the radio (CUST-20).
 */
function defaultWinnerFor(
  group: DuplicateGroup,
  field: MergeField,
  targetId: number,
): number {
  const ordered = [
    ...group.customers.filter((c) => c.customer_id === targetId),
    ...group.customers.filter((c) => c.customer_id !== targetId),
  ];
  for (const customer of ordered) {
    if (fieldValue(field, customer)) return customer.customer_id;
  }
  return targetId;
}

export default function MergeCustomersDialog({
  open,
  onOpenChange,
  onMerged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMerged: () => void;
}) {
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [merging, setMerging] = useState(false);
  const [selected, setSelected] = useState<Record<string, number>>({});
  // `${group.key}:${field}` -> customer_id whose value should win.
  const [mergeWinners, setMergeWinners] = useState<Record<string, number>>({});
  const [confirmGroupKey, setConfirmGroupKey] = useState<string | null>(null);
  // The endpoint caps how many groups it returns; without surfacing that the
  // user thinks the list is complete after merging everything shown (CUST-29).
  const [truncated, setTruncated] = useState(false);
  // Total groups the last scan found (before the max_groups slice), so the
  // dialog can say "showing X of Y" instead of silently hiding the rest.
  const [totalGroups, setTotalGroups] = useState(0);
  const [maxGroups, setMaxGroups] = useState(50);
  const { t } = useTranslation("customers");

  const loadGroups = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get("/customers/duplicates", {
        params: { max_groups: maxGroups },
      });
      const nextGroups: DuplicateGroup[] = res.data?.groups || [];
      setTruncated(res.data?.truncated === true);
      setTotalGroups(
        typeof res.data?.total_groups === "number"
          ? res.data.total_groups
          : nextGroups.length,
      );
      setGroups(nextGroups);
      const nextSelected: Record<string, number> = {};
      const nextWinners: Record<string, number> = {};
      for (const group of nextGroups) {
        const target = [...group.customers].sort(
          (a, b) =>
            b.visits_count - a.visits_count || a.customer_id - b.customer_id,
        )[0];
        if (!target) continue;
        nextSelected[group.key] = target.customer_id;
        for (const field of MERGE_FIELDS) {
          nextWinners[`${group.key}:${field}`] = defaultWinnerFor(
            group,
            field,
            target.customer_id,
          );
        }
      }
      setSelected(nextSelected);
      setMergeWinners(nextWinners);
    } catch (error) {
      console.error("Duplicate groups load failed:", error);
      toast.error(t("toasts.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t, maxGroups]);

  useEffect(() => {
    if (open) void loadGroups();
  }, [open, loadGroups]);

  const winnerFor = (group: DuplicateGroup, field: MergeField, targetId: number) =>
    mergeWinners[`${group.key}:${field}`] ?? targetId;

  const chooseTarget = (group: DuplicateGroup, targetId: number) => {
    setSelected((prev) => ({ ...prev, [group.key]: targetId }));
    setMergeWinners((prev) => {
      const next = { ...prev };
      for (const field of MERGE_FIELDS) {
        next[`${group.key}:${field}`] = defaultWinnerFor(group, field, targetId);
      }
      return next;
    });
  };

  const chooseValue = (group: DuplicateGroup, field: MergeField, customerId: number) => {
    setMergeWinners((prev) => ({
      ...prev,
      [`${group.key}:${field}`]: customerId,
    }));
  };

  const getMergePlan = (group: DuplicateGroup) => {
    const targetId = selected[group.key];
    const target = group.customers.find((c) => c.customer_id === targetId);
    if (!target || targetId == null) return null;
    return {
      group,
      targetId,
      target,
      sources: group.customers.filter((c) => c.customer_id !== targetId),
    };
  };

  const handleMergeGroup = (group: DuplicateGroup) => {
    if (!getMergePlan(group)) return;
    setConfirmGroupKey(group.key);
  };

  const performMergeGroup = async (group: DuplicateGroup) => {
    const plan = getMergePlan(group);
    if (!plan) return;
    const { targetId, target, sources } = plan;

    try {
      setMerging(true);
      // One request = one transaction: the old per-source loop could commit
      // the first merges and then fail on the next, leaving the group half
      // merged while the toast said it failed (CUST-19).
      const merges = sources.map((source) => ({
        source_customer_id: source.customer_id,
        field_choices: Object.fromEntries(
          MERGE_FIELDS.map((field) => [
            field,
            winnerFor(group, field, targetId) === source.customer_id
              ? "source"
              : "target",
          ]),
        ),
      }));
      await api.post("/customers/merge-group", {
        target_customer_id: targetId,
        merges,
      });
      toast.success(t("mergeDialog.success"));
      setConfirmGroupKey(null);
      void loadGroups();
      onMerged();
    } catch (error: any) {
      console.error("Customer merge failed:", error);
      toast.error(error?.response?.data?.detail || t("mergeDialog.failed"), {
        duration: 6000,
      });
      setConfirmGroupKey(null);
      void loadGroups();
    } finally {
      setMerging(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl rounded-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader className="p-5 pb-3 border-b border-line/40">
          <DialogTitle className="text-base font-black flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-accent/10 flex items-center justify-center">
              <GitMerge size={14} className="text-accent" />
            </div>
            {t("mergeDialog.title")}
          </DialogTitle>
          <DialogDescription className="text-xs text-content-secondary">
            {t("mergeDialog.subtitle")}
          </DialogDescription>
        </DialogHeader>

        <div className="p-5 space-y-4">
          {!loading && (truncated || totalGroups > groups.length) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2">
              <div className="min-w-0 space-y-0.5">
                {totalGroups > groups.length && (
                  <p className="text-[11px] font-bold text-warning">
                    {t("mergeDialog.showingCount", {
                      shown: groups.length,
                      total: totalGroups,
                    })}
                  </p>
                )}
                {truncated && (
                  <p className="text-[11px] font-bold text-warning">
                    {t("mergeDialog.scanTruncated")}
                  </p>
                )}
              </div>
              {maxGroups < 200 && (
                <Button
                  variant="outline"
                  className="h-8 rounded-lg px-2 text-[11px]"
                  onClick={() => setMaxGroups((n) => Math.min(200, n + 50))}
                >
                  {t("mergeDialog.showMore")}
                </Button>
              )}
            </div>
          )}
          {loading ? (
            <div className="flex items-center justify-center py-10 gap-2 text-content-secondary">
              <Loader2 size={16} className="animate-spin" />
              <span className="text-xs font-bold">{t("mergeDialog.loading")}</span>
            </div>
          ) : groups.length === 0 ? (
            <p className="text-xs font-bold text-content-secondary text-center py-10">
              {t("mergeDialog.noDuplicates")}
            </p>
          ) : (
            groups.map((group) => {
              const targetId = selected[group.key];
              const customers = group.customers;
              return (
                <div
                  key={group.key}
                  className="rounded-xl border border-line bg-sunken/40 p-3"
                >
                  <div className="flex items-center justify-between mb-3 gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-black text-content-secondary" dir="ltr">
                        {group.phone || displayName(customers[0])}
                      </p>
                      {group.truncated && (
                        <p className="mt-1 text-[10px] font-bold text-warning">
                          {t("mergeDialog.groupTruncated")}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-md bg-accent/10 px-2 py-0.5 text-[10px] font-black text-accent">
                        {t(`mergeDialog.reason.${group.match_reason}`)}
                      </span>
                      <Button
                        variant="primary"
                        className="h-8 rounded-lg px-3 text-[11px]"
                        disabled={merging || !targetId || customers.length < 2}
                        onClick={() => handleMergeGroup(group)}
                      >
                        {merging ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <GitMerge size={12} />
                        )}
                        <span className="ms-1.5">{t("mergeDialog.mergeWith")}</span>
                      </Button>
                    </div>
                  </div>

                  {/* Choose which record stays; per-field choices below choose which value survives. */}
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {customers.map((customer) => {
                      const isTarget = targetId === customer.customer_id;
                      return (
                        <button
                          key={customer.customer_id}
                          type="button"
                          onClick={() => chooseTarget(group, customer.customer_id)}
                          className={cn(
                            "rounded-lg border bg-raised px-2.5 py-1.5 text-[11px] font-bold transition-colors",
                            isTarget
                              ? "border-accent/50 text-accent"
                              : "border-line/60 text-content-secondary hover:border-accent/30",
                          )}
                          aria-pressed={isTarget}
                        >
                          #{customer.customer_id} {displayName(customer)}
                          {isTarget && <span className="ms-1.5 text-[9px]">{t("mergeDialog.keep")}</span>}
                        </button>
                      );
                    })}
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-line/60 bg-raised">
                    <table className="min-w-[44rem] w-full text-start">
                      <thead>
                        <tr className="border-b border-line bg-sunken/60">
                          <th className="px-3 py-2 text-[10px] font-black text-content-secondary">
                            {t("mergeDialog.comparisonField")}
                          </th>
                          {customers.map((customer) => (
                            <th key={customer.customer_id} className="min-w-[10rem] px-3 py-2 text-[10px] font-black text-content-secondary">
                              <div className="flex items-center gap-2">
                                <span className="flex h-6 w-6 items-center justify-center rounded bg-accent/10 text-[9px] text-accent">
                                  {getInitials(displayName(customer))}
                                </span>
                                <span className="truncate">{displayName(customer)}</span>
                              </div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line/30">
                        {MERGE_FIELDS.map((field) => (
                          <tr key={field}>
                            <th scope="row" className="px-3 py-2 text-[11px] font-black text-content-secondary">
                              {t(`mergeDialog.fields.${field}`)}
                            </th>
                            {customers.map((customer) => {
                              const checked = winnerFor(group, field, targetId) === customer.customer_id;
                              const value = fieldValue(field, customer);
                              return (
                                <td key={customer.customer_id} className="px-3 py-2 align-top">
                                  <label className="flex cursor-pointer items-start gap-2 text-xs">
                                    <input
                                      type="radio"
                                      name={`merge-field-${group.key}-${field}`}
                                      checked={checked}
                                      onChange={() => chooseValue(group, field, customer.customer_id)}
                                      className="accent-primary mt-0.5"
                                    />
                                    <span className={cn("min-w-0 break-words", !value && "text-content-secondary")}>
                                      {value || t("mergeDialog.emptyValue")}
                                    </span>
                                  </label>
                                </td>
                              );
                            })}
                          </tr>
                        ))}

                        {/* Read-only loyalty/relationship comparison. */}
                        <tr>
                          <th scope="row" className="px-3 py-2 text-[11px] font-black text-content-secondary">
                            {t("mergeDialog.fields.loyalty_points")}
                          </th>
                          {customers.map((customer) => (
                            <td key={customer.customer_id} className="px-3 py-2 text-xs font-bold tabular-nums">
                              {Number(customer.loyalty_points || 0).toLocaleString()}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th scope="row" className="px-3 py-2 text-[11px] font-black text-content-secondary">
                            {t("mergeDialog.fields.visits_count")}
                          </th>
                          {customers.map((customer) => (
                            <td key={customer.customer_id} className="px-3 py-2 text-xs font-bold tabular-nums">
                              {customer.visits_count || 0}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th scope="row" className="px-3 py-2 text-[11px] font-black text-content-secondary">
                            {t("mergeDialog.fields.lifetime_spend")}
                          </th>
                          {customers.map((customer) => (
                            <td key={customer.customer_id} className="px-3 py-2 text-xs font-bold tabular-nums">
                              {formatCurrency(customer.lifetime_spend || 0)}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th scope="row" className="px-3 py-2 text-[11px] font-black text-content-secondary">
                            {t("mergeDialog.fields.current_tier")}
                          </th>
                          {customers.map((customer) => {
                            const tier = getTierInfo(customer.current_tier);
                            return (
                              <td key={customer.customer_id} className="px-3 py-2 text-xs">
                                <span className={cn("inline-flex rounded px-1.5 py-0.5", tier.bg, tier.color)}>
                                  {t(tier.label)}
                                </span>
                              </td>
                            );
                          })}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-[10px] font-bold text-content-secondary">
                    {t("mergeDialog.aggregateNote")}
                  </p>
                </div>
              );
            })
          )}
        </div>

        <DialogFooter className="p-5 pt-3 border-t border-line/40">
          <Button
            variant="outline"
            onClick={() => void loadGroups()}
            disabled={loading}
            className="h-9 rounded-xl text-xs"
          >
            <RefreshCw size={13} className="ms-1.5" /> {t("mergeDialog.refresh")}
          </Button>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-9 rounded-xl text-xs"
          >
            {t("mergeDialog.close")}
          </Button>
        </DialogFooter>
      </DialogContent>

      {/* Shared confirmation replaces the blocking window.confirm. */}
      <ConfirmDialog
        open={confirmGroupKey != null}
        onOpenChange={(open) => {
          if (!open && !merging) setConfirmGroupKey(null);
        }}
        title={t("mergeDialog.title")}
        description={
          confirmGroupKey
            ? t("mergeDialog.confirm", {
                count:
                  groups
                    .find((g) => g.key === confirmGroupKey)
                    ?.customers.filter(
                      (c) => c.customer_id !== selected[confirmGroupKey],
                    ).length ?? 0,
                name: (() => {
                  const plan = groups
                    .find((g) => g.key === confirmGroupKey)
                    ? getMergePlan(groups.find((g) => g.key === confirmGroupKey)!)
                    : null;
                  return plan ? displayName(plan.target) : "";
                })(),
              })
            : undefined
        }
        confirmText={t("mergeDialog.mergeWith")}
        cancelText={t("mergeDialog.close")}
        variant="danger"
        loading={merging}
        onConfirm={() => {
          if (!confirmGroupKey) return;
          const group = groups.find((g) => g.key === confirmGroupKey);
          if (group) void performMergeGroup(group);
        }}
      />
    </Dialog>
  );
}
