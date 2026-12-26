import { useEffect, useState } from "react";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { salonTime } from "@/lib/format/salonTime";
import {
  apiErrorDetail,
  statusLabel,
  type TranslateFn,
} from "@/features/attendance/utils/attendance";
import type { AttendanceRecord } from "@/features/attendance/types";

const PUNCH_STATUSES = ["in", "out", "break", "break_end"] as const;

function toLocalInput(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/**
 * Correct/remove punch dialogs, shared by the day-detail drawer and the
 * Today quick-action. The backend re-validates the day sequence and
 * heals the linked penalty; both flows are reason-bound and audited.
 * Targets are controlled by the parent; form state syncs on target change.
 */
export default function PunchCorrectionDialogs({
  correctingLog,
  removingLog,
  onCorrectingChange,
  onRemovingChange,
  onCorrected,
  t,
}: {
  correctingLog: AttendanceRecord | null;
  removingLog: AttendanceRecord | null;
  onCorrectingChange: (log: AttendanceRecord | null) => void;
  onRemovingChange: (log: AttendanceRecord | null) => void;
  onCorrected?: () => void;
  t: TranslateFn;
}) {
  const [cStatus, setCStatus] = useState<string>("in");
  const [cTime, setCTime] = useState("");
  const [cLateReason, setCLateReason] = useState("");
  const [cReason, setCReason] = useState("");
  const [rReason, setRReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!correctingLog) return;
    setCStatus(String(correctingLog.status || "in"));
    setCTime(toLocalInput(correctingLog.created_at));
    setCLateReason(String(correctingLog.late_reason || ""));
    setCReason("");
  }, [correctingLog]);

  useEffect(() => {
    if (removingLog) setRReason("");
  }, [removingLog]);

  const handleCorrect = async () => {
    if (!correctingLog?.id) return;
    if (cReason.trim().length < 5) {
      toast.error(t("attendance.correctionReasonTooShort"));
      return;
    }
    setBusy(true);
    try {
      await api.patch(`/barber-presence/logs/${correctingLog.id}/correct`, {
        status_type: cStatus,
        ...(cTime ? { timestamp: cTime } : {}),
        ...(cLateReason.trim() ? { late_reason: cLateReason.trim() } : {}),
        reason: cReason.trim(),
      });
      toast.success(t("attendance.correctionSaved"));
      onCorrectingChange(null);
      onCorrected?.();
    } catch (err) {
      toast.error(apiErrorDetail(err) || t("attendance.correctionFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (!removingLog?.id) return;
    if (rReason.trim().length < 5) {
      toast.error(t("attendance.correctionReasonTooShort"));
      return;
    }
    setBusy(true);
    try {
      await api.delete(`/barber-presence/logs/${removingLog.id}`, {
        params: { reason: rReason.trim() },
      });
      toast.success(t("attendance.punchRemoved"));
      onRemovingChange(null);
      onCorrected?.();
    } catch (err) {
      toast.error(apiErrorDetail(err) || t("attendance.correctionFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* Correct one punch: status/stamp/late-reason + mandatory audit reason. */}
      <Dialog
        open={correctingLog != null}
        onOpenChange={(v) => !v && onCorrectingChange(null)}
      >
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-black">{t("attendance.correctPunch")}</DialogTitle>
            <DialogDescription className="text-sm text-content-secondary">
              {correctingLog
                ? `${salonTime(correctingLog.created_at)} · ${statusLabel(correctingLog.status, t)}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <span className="mb-1 block text-xs font-bold text-content-secondary">
                {t("attendance.operationType")}
              </span>
              <Select value={cStatus} onValueChange={setCStatus}>
                <SelectTrigger className="h-11 rounded-xl" aria-label={t("attendance.operationType")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PUNCH_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {statusLabel(s, t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label htmlFor="correct-time" className="mb-1 block text-xs font-bold text-content-secondary">
                {t("attendance.timestamp")}
              </label>
              <Input
                id="correct-time"
                type="datetime-local"
                value={cTime}
                onChange={(e) => setCTime(e.target.value)}
                className="h-11 rounded-xl"
              />
            </div>
            <div>
              <label htmlFor="correct-late" className="mb-1 block text-xs font-bold text-content-secondary">
                {t("attendance.lateReason")}
              </label>
              <Input
                id="correct-late"
                value={cLateReason}
                onChange={(e) => setCLateReason(e.target.value)}
                placeholder={t("attendance.lateReasonPlaceholder")}
                className="h-11 rounded-xl"
              />
            </div>
            <div>
              <label htmlFor="correct-reason" className="mb-1 block text-xs font-bold text-content-secondary">
                {t("attendance.correctionReason")} <span className="text-danger">*</span>
              </label>
              <Input
                id="correct-reason"
                value={cReason}
                onChange={(e) => setCReason(e.target.value)}
                placeholder={t("attendance.correctionReasonPlaceholder")}
                className="h-11 rounded-xl"
                autoFocus
              />
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => onCorrectingChange(null)}>
                {t("attendance.cancel")}
              </Button>
              <Button className="h-11 flex-1 rounded-xl" onClick={() => void handleCorrect()} disabled={busy}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Pencil size={16} />}
                <span>{t("attendance.save")}</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Remove one punch entirely — reason-bound and audit-logged. */}
      <Dialog
        open={removingLog != null}
        onOpenChange={(v) => !v && onRemovingChange(null)}
      >
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-black text-danger">{t("attendance.removePunch")}</DialogTitle>
            <DialogDescription className="text-sm text-content-secondary">
              {removingLog
                ? `${salonTime(removingLog.created_at)} · ${statusLabel(removingLog.status, t)}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label htmlFor="remove-reason" className="mb-1 block text-xs font-bold text-content-secondary">
                {t("attendance.correctionReason")} <span className="text-danger">*</span>
              </label>
              <Input
                id="remove-reason"
                value={rReason}
                onChange={(e) => setRReason(e.target.value)}
                placeholder={t("attendance.correctionReasonPlaceholder")}
                className="h-11 rounded-xl"
                autoFocus
              />
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => onRemovingChange(null)}>
                {t("attendance.cancel")}
              </Button>
              <Button variant="danger" className="h-11 flex-1 rounded-xl font-black" onClick={() => void handleRemove()} disabled={busy}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                <span>{t("attendance.removePunch")}</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
