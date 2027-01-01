import { CheckCircle2, Loader2, Plane, Plus, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import type { LeaveRecord } from "@/features/attendance/types";
import { type TranslateFn } from "@/features/attendance/utils/attendance";
import { cn } from "@/lib/core/utils";

export default function LeavesView({
  leaves,
  leaveFilter,
  setLeaveFilter,
  onNewLeave,
  onLeaveAction,
  canApprove,
  loading,
  t,
  locale,
}: {
  leaves: LeaveRecord[];
  leaveFilter: string;
  setLeaveFilter: (v: string) => void;
  onNewLeave: () => void;
  onLeaveAction: (leaveId: string | number | undefined, action: string) => void;
  canApprove: boolean;
  loading?: boolean;
  t: TranslateFn;
  locale?: string;
}) {
  const loc = locale || "ar-EG";
  const filters = [
    { id: "all", label: t("attendance.leaveStatusAll") },
    { id: "pending", label: t("attendance.leaveStatusPending") },
    { id: "approved", label: t("attendance.leaveStatusApproved") },
    { id: "rejected", label: t("attendance.leaveStatusRejected") },
  ];
  const statusClass = (status?: string) => {
    if (status === "approved") return "border-success-line bg-success-bg text-success";
    if (status === "rejected") return "border-danger-line bg-danger-bg text-danger";
    return "border-warning-line bg-warning-bg text-warning";
  };
  const statusText = (status?: string) => {
    if (status === "approved") return t("attendance.leaveStatusApproved");
    if (status === "rejected") return t("attendance.leaveStatusRejected");
    return t("attendance.leaveStatusPending");
  };
  // Leave types arrived raw ("vacation") in the list — translate the known
  // vocabulary, fall back to the raw value for anything future.
  const leaveTypeLabel = (type?: string) =>
    type && ["vacation", "sick", "other"].includes(type)
      ? t(`attendance.${type}`)
      : type;

  return (
    <div className="space-y-4" id="attendance-panel-leaves" role="tabpanel" aria-labelledby="attendance-tab-leaves">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-base font-black text-content">
            <Plane size={18} className="text-accent" /> {t("attendance.leaveTitle")}
          </h3>
          <p className="mt-1 text-xs font-medium text-content-secondary">{t("attendance.leaveHint")}</p>
        </div>
        <Button className="h-10 gap-2 rounded-xl font-bold" onClick={onNewLeave}>
          <Plus size={16} /> {t("attendance.newLeave")}
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setLeaveFilter(f.id)}
            className={cn(
              "rounded-xl px-3 py-2 text-xs font-bold transition-colors",
              leaveFilter === f.id
                ? "bg-accent text-primary-foreground"
                : "border border-line bg-raised text-content-secondary hover:text-content",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-raised">
        {loading ? (
          <div className="flex items-center justify-center py-14 text-content-secondary">
            <Loader2 size={20} className="animate-spin" />
          </div>
        ) : leaves.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-center">
            <Plane size={26} className="text-content-secondary/50" />
            <p className="mt-3 text-sm font-black text-content">{t("attendance.leaveEmpty")}</p>
            <p className="mt-1 text-xs font-medium text-content-secondary">{t("attendance.leaveEmptyHint")}</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {leaves.map((leave) => (
              <div key={String(leave.id)} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <EmployeeAvatar name={leave.employee_name || "—"} size="sm" shape="circle" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-black text-content">{leave.employee_name || "—"}</p>
                      <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold", statusClass(leave.status))}>
                        {statusText(leave.status)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-content-secondary">
                      {leave.start_date ? new Date(leave.start_date).toLocaleDateString(loc) : "—"} → {leave.end_date ? new Date(leave.end_date).toLocaleDateString(loc) : "—"}
                      {leave.type ? ` · ${leaveTypeLabel(leave.type)}` : ""}
                    </p>
                    {leave.reason ? <p className="mt-1 text-xs text-content-secondary">{leave.reason}</p> : null}
                  </div>
                </div>
                {leave.status === "pending" && canApprove && (
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" className="h-9 rounded-xl border-success-line text-success hover:bg-success-bg" onClick={() => onLeaveAction(leave.id, "approved")}>
                      <CheckCircle2 size={14} /> {t("attendance.approve")}
                    </Button>
                    <Button size="sm" variant="outline" className="h-9 rounded-xl border-danger-line text-danger hover:bg-danger-bg" onClick={() => onLeaveAction(leave.id, "rejected")}>
                      <XCircle size={14} /> {t("attendance.reject")}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
