import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Lock, Unlock } from "lucide-react";
import toast from "react-hot-toast";

import { useAuth } from "@/context/AuthContext";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";
import payrollService from "@/services/payrollService";
import type { Period } from "@/types/payroll";

/**
 * Compliance lock switch for the selected payroll period.
 *
 * Locking seals the period server-side (calculate/pay/edit/audit/cancel and
 * advances are refused); unlocking is owner/admin only and audited. The
 * button reflects the live server state for the period on screen, and both
 * actions invalidate the payroll queries so the figures re-read sealed.
 */
export function PayrollPeriodLockControl({ period, className }: { period: Period; className?: string }) {
  const { t } = useTranslation("owner");
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isOwnerOrAdmin = ["OWNER", "ADMIN"].includes(String(user?.role || "").toUpperCase());
  const [confirmAction, setConfirmAction] = useState<"lock" | "unlock" | null>(null);

  const lockQuery = useQuery({
    queryKey: ["payroll-period-lock", period.year, period.month],
    queryFn: () => payrollService.periodLock(period.year, period.month),
  });
  const locked = Boolean(lockQuery.data?.locked);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["payroll-period-lock", period.year, period.month] });
    void queryClient.invalidateQueries({ queryKey: ["payroll"] });
  };

  const lockMutation = useMutation({
    mutationFn: () => payrollService.lockPeriod(period.year, period.month),
    onSuccess: () => {
      toast.success(t("payroll.periodLockSuccess"));
      setConfirmAction(null);
      invalidate();
    },
    onError: () => toast.error(t("payroll.periodLockFailed")),
  });

  const unlockMutation = useMutation({
    mutationFn: () => payrollService.unlockPeriod(period.year, period.month),
    onSuccess: () => {
      toast.success(t("payroll.periodUnlockSuccess"));
      setConfirmAction(null);
      invalidate();
    },
    onError: () => toast.error(t("payroll.periodLockFailed")),
  });

  return (
    <>
      {locked ? (
        <span className="inline-flex items-center gap-1.5">
          <span
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-xl border border-warning-line bg-warning-bg px-3 text-[11px] font-black text-warning-content",
              className,
            )}
            role="status"
          >
            <Lock size={13} aria-hidden />
            {t("payroll.periodLocked")}
          </span>
          {isOwnerOrAdmin ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmAction("unlock")}
              className="h-9 rounded-xl px-3 text-[11px] font-black"
            >
              <Unlock size={13} className="me-1.5" aria-hidden />
              {t("payroll.unlockPeriod")}
            </Button>
          ) : null}
        </span>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setConfirmAction("lock")}
          disabled={lockQuery.isLoading}
          className={cn("h-9 rounded-xl px-3 text-[11px] font-black", className)}
        >
          <Lock size={13} className="me-1.5" aria-hidden />
          {t("payroll.lockPeriod")}
        </Button>
      )}

      <ConfirmDialog
        open={confirmAction === "lock"}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title={t("payroll.lockPeriodTitle")}
        description={t("payroll.lockPeriodDesc")}
        onConfirm={() => lockMutation.mutate()}
        confirmText={t("payroll.lockPeriod")}
        cancelText={t("payroll.cancelDialog")}
        loading={lockMutation.isPending}
      />
      <ConfirmDialog
        open={confirmAction === "unlock"}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title={t("payroll.unlockPeriodTitle")}
        description={t("payroll.unlockPeriodDesc")}
        onConfirm={() => unlockMutation.mutate()}
        confirmText={t("payroll.unlockPeriod")}
        cancelText={t("payroll.cancelDialog")}
        loading={unlockMutation.isPending}
      />
    </>
  );
}

export default PayrollPeriodLockControl;
