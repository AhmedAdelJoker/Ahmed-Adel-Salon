/**
 * Merge likely-duplicate customers into one surviving record.
 *
 * Backend: GET /customers/duplicates groups customers by the strongest
 * identity signal (normalized phone, phone tail or exact name) and
 * POST /customers/{source}/merge archives the source and repoints every
 * related row to the target.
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
import { getInitials, getTierInfo } from "@/features/customers/utils/customer";
import { useTranslation } from "react-i18next";

type GroupCustomer = {
  customer_id: number;
  first_name: string;
  last_name: string;
  phone: string;
  second_phone?: string | null;
  visits_count: number;
  lifetime_spend: number;
  current_tier: string;
  created_at: string;
};

type DuplicateGroup = {
  key: string;
  match_reason: "phone" | "phone_tail" | "name";
  phone: string;
  truncated?: boolean;
  customers: GroupCustomer[];
};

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
  const { t } = useTranslation("customers");

  const loadGroups = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get("/customers/duplicates");
      const nextGroups: DuplicateGroup[] = res.data?.groups || [];
      setGroups(nextGroups);
      const defaults: Record<string, number> = {};
      for (const group of nextGroups) {
        // Keep the customer with the longest history by default.
        const target = [...group.customers].sort(
          (a, b) => b.visits_count - a.visits_count || a.customer_id - b.customer_id,
        )[0];
        defaults[group.key] = target.customer_id;
      }
      setSelected(defaults);
    } catch (error) {
      console.error("Duplicate groups load failed:", error);
      toast.error(t("toasts.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadGroups();
    }
  }, [open, loadGroups]);

  const handleMergeGroup = async (group: DuplicateGroup) => {
    const targetId = selected[group.key];
    const target = group.customers.find((c) => c.customer_id === targetId);
    if (!target) return;

    const duplicates = group.customers.filter((c) => c.customer_id !== targetId);
    const confirmed = window.confirm(
      t("mergeDialog.confirm", {
        count: duplicates.length,
        name: target.first_name + " " + target.last_name,
      }),
    );
    if (!confirmed) return;

    try {
      setMerging(true);
      for (const source of duplicates) {
        await api.post(`/customers/${source.customer_id}/merge`, {
          target_customer_id: targetId,
        });
      }
      toast.success(t("mergeDialog.success"));
      await loadGroups();
      onMerged();
    } catch (error: any) {
      console.error("Customer merge failed:", error);
      toast.error(
        error?.response?.data?.detail || t("mergeDialog.failed"),
        { duration: 6000 },
      );
      await loadGroups();
    } finally {
      setMerging(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl rounded-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader className="p-5 pb-3 border-b border-line/40">
          <DialogTitle className="text-base font-black flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-accent/10 flex items-center justify-center">
              <GitMerge size={14} className="text-accent" />
            </div>
            {t("mergeDialog.title")}
          </DialogTitle>
          <DialogDescription className="text-[10px] text-content-secondary">
            {t("mergeDialog.subtitle")}
          </DialogDescription>
        </DialogHeader>

        <div className="p-5 space-y-3">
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
            groups.map((group) => (
              <div
                key={group.key}
                className="rounded-xl border border-line bg-sunken/40 p-3"
              >
                <div className="flex items-center justify-between mb-2 gap-2">
                  <span
                    className="min-w-0 truncate text-[10px] font-black text-content-secondary"
                    dir="ltr"
                  >
                    {group.phone ||
                      `${group.customers[0]?.first_name ?? ""} ${group.customers[0]?.last_name ?? ""}`}
                  </span>
                  <span className="shrink-0 rounded-md bg-accent/10 px-2 py-0.5 text-[10px] font-black text-accent">
                    {t(`mergeDialog.reason.${group.match_reason}`)}
                  </span>
                  <Button
                    variant="primary"
                    className="h-8 rounded-lg px-3 text-[10px]"
                    disabled={merging}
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
                <div className="space-y-1.5">
                  {group.customers.map((customer) => {
                    const tier = getTierInfo(customer.current_tier);
                    const isTarget =
                      selected[group.key] === customer.customer_id;
                    return (
                      <label
                        key={customer.customer_id}
                        className={cn(
                          "flex items-center gap-3 rounded-lg border bg-raised p-2.5 cursor-pointer transition-colors",
                          isTarget
                            ? "border-accent/50"
                            : "border-line/60 hover:border-accent/30",
                        )}
                      >
                        <input
                          type="radio"
                          name={`merge-target-${group.key}`}
                          checked={isTarget}
                          onChange={() =>
                            setSelected((prev) => ({
                              ...prev,
                              [group.key]: customer.customer_id,
                            }))
                          }
                          className="accent-primary"
                        />
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/10 text-[10px] font-black text-accent shrink-0">
                          {getInitials(
                            `${customer.first_name} ${customer.last_name}`,
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-black text-content truncate">
                              {customer.first_name} {customer.last_name}
                            </span>
                            <span
                              className={cn(
                                "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[8px] font-black",
                                tier.bg,
                                tier.color,
                              )}
                            >
                              <tier.icon size={9} /> {t(tier.label)}
                            </span>
                          </div>
                          <p className="text-[9px] font-bold text-content-secondary">
                            #{customer.customer_id} • {customer.visits_count}{" "}
                            {t("overview.visits")} •{" "}
                            {formatCurrency(customer.lifetime_spend)}
                          </p>
                        </div>
                        {isTarget && (
                          <span className="text-[8px] font-black text-accent shrink-0">
                            {t("mergeDialog.keep")}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <DialogFooter className="p-5 pt-3 border-t border-line/40">
          <Button
            variant="outline"
            onClick={() => loadGroups()}
            disabled={loading}
            className="h-9 rounded-xl text-xs"
          >
            <RefreshCw size={13} className="ms-1.5" /> {t("mergeDialog.refresh")}
          </Button>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-9 rounded-xl text-xs"
          >{t("mergeDialog.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
