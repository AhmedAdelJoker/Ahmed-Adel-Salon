import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/core/utils";
import type {
  AttendanceSettingsForm,
  WorkingHours,
} from "@/features/attendance/types";
import {
  WORKING_DAY_KEYS,
  type TranslateFn,
} from "@/features/attendance/utils/attendance";

type DayPatch = Partial<{ is_open: boolean; open_time: string; close_time: string }>;

/** Attendance policy dialog: per-day working hours, late policy and the
 *  penalty-cancellation PIN. Extracted from the page so the page stays
 *  orchestration-only; all state remains owned by the page. */
export default function AttendanceSettingsDialog({
  open,
  onOpenChange,
  daysForm,
  onUpdateDay,
  onApplyToAllOpenDays,
  settingsForm,
  onSettingsFormChange,
  pinForm,
  onPinFormChange,
  penaltyPinConfigured,
  onSave,
  t,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  daysForm: WorkingHours;
  onUpdateDay: (day: string, patch: DayPatch) => void;
  onApplyToAllOpenDays: () => void;
  settingsForm: AttendanceSettingsForm;
  onSettingsFormChange: (next: AttendanceSettingsForm) => void;
  pinForm: string;
  onPinFormChange: (value: string) => void;
  penaltyPinConfigured: boolean;
  onSave: () => void;
  t: TranslateFn;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-black">{t("attendance.settingsTitle")}</DialogTitle>
        </DialogHeader>
        <div className="max-h-[70vh] space-y-5 overflow-y-auto pe-1">
          {/* ===== ساعات العمل لكل يوم ===== */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-content-secondary">{t("attendance.hoursPerDay")}</p>
              <Button variant="outline" size="sm" className="h-8 rounded-lg text-[11px] font-bold" onClick={onApplyToAllOpenDays}>
                {t("attendance.applyToAllDays")}
              </Button>
            </div>
            {WORKING_DAY_KEYS.map((day) => {
              const dayForm = daysForm[day];
              const isOpen = dayForm?.is_open !== false;
              return (
                <div
                  key={day}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border border-line bg-muted/5 p-2",
                    !isOpen && "opacity-60",
                  )}
                >
                  <Switch
                    checked={isOpen}
                    onCheckedChange={(v: boolean) => onUpdateDay(day, { is_open: v })}
                    aria-label={t("workingHours.toggleAria", { day: t(`workingHours.day.${day}`) })}
                  />
                  <span className="w-16 shrink-0 text-xs font-black text-content">
                    {t(`workingHours.day.${day}`)}
                  </span>
                  <Input
                    type="time"
                    value={dayForm?.open_time || "09:00"}
                    onChange={(e) => onUpdateDay(day, { open_time: e.target.value })}
                    disabled={!isOpen}
                    aria-label={t("attendance.openingTime")}
                    className="h-9 rounded-lg text-sm"
                  />
                  <span className="inline-block text-content-secondary rtl:rotate-180">→</span>
                  <Input
                    type="time"
                    value={dayForm?.close_time || "22:00"}
                    onChange={(e) => onUpdateDay(day, { close_time: e.target.value })}
                    disabled={!isOpen}
                    aria-label={t("attendance.closingTime")}
                    className="h-9 rounded-lg text-sm"
                  />
                </div>
              );
            })}
          </div>

          {/* ===== سياسة التأخير ===== */}
          <div className="space-y-3 border-t border-line pt-4">
            <p className="text-xs font-bold text-content-secondary">{t("attendance.policyTitle")}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="set-late" className="mb-1 block text-[11px] font-bold text-content-secondary">
                  {t("attendance.lateLimit")}
                </label>
                <Input id="set-late" type="number" min={0} max={240} value={settingsForm.late_threshold} onChange={(e) => onSettingsFormChange({ ...settingsForm, late_threshold: Number(e.target.value) })} className="h-11 rounded-xl" />
              </div>
              <div>
                <label htmlFor="set-penalty" className="mb-1 block text-[11px] font-bold text-content-secondary">
                  {t("attendance.penaltyPerMinute")}
                </label>
                <Input id="set-penalty" type="number" min={0} max={100} step="0.25" value={settingsForm.late_penalty_per_minute} onChange={(e) => onSettingsFormChange({ ...settingsForm, late_penalty_per_minute: Number(e.target.value) })} className="h-11 rounded-xl" />
              </div>
            </div>
            <p className="text-[11px] font-medium text-content-secondary">{t("attendance.penaltyPerMinuteHint")}</p>
            <label htmlFor="set-auto-penalty" className="flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-muted/10 p-3">
              <Switch
                id="set-auto-penalty"
                checked={settingsForm.auto_penalty_enabled}
                onCheckedChange={(v: boolean) => onSettingsFormChange({ ...settingsForm, auto_penalty_enabled: v })}
              />
              <span className="min-w-0">
                <span className="block text-xs font-black text-content">{t("attendance.autoPenaltyLabel")}</span>
                <span className="mt-0.5 block text-[11px] font-medium text-content-secondary">{t("attendance.autoPenaltyHint")}</span>
              </span>
            </label>

            {/* ===== رقم إلغاء الجزاء (4 أرقام) ===== */}
            <div className="space-y-1.5 rounded-xl border border-line bg-muted/10 p-3">
              <label htmlFor="set-pin" className="flex items-center justify-between gap-2 text-xs font-black text-content">
                <span>{t("attendance.penaltyPinLabel")}</span>
                <span className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-bold",
                  penaltyPinConfigured ? "bg-success-bg text-success" : "bg-warning-bg text-warning",
                )}>
                  {penaltyPinConfigured ? t("attendance.penaltyPinSet") : t("attendance.penaltyPinMissing")}
                </span>
              </label>
              <Input
                id="set-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                autoComplete="new-password"
                value={pinForm}
                onChange={(e) => onPinFormChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder={penaltyPinConfigured ? "••••" : "1234"}
                className="h-11 rounded-xl tracking-[0.5em]"
                aria-label={t("attendance.penaltyPinLabel")}
              />
              <p className="text-[11px] font-medium text-content-secondary">{t("attendance.penaltyPinHint")}</p>
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => onOpenChange(false)}>
              {t("attendance.cancel")}
            </Button>
            <Button className="h-11 flex-1 rounded-xl" onClick={onSave}>
              {t("attendance.save")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
