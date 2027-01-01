import { useState } from "react";
import { CalendarClock, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { SkeletonCard } from "@/components/shared/PremiumUI";
import { OpPanel } from "@/features/operational-reports";
import { longDayLabel, salonDayKey, salonTime } from "@/lib/format/salonTime";

import {
  useReportSchedules,
  type ReportSchedule,
  type ScheduleChannel,
  type ScheduleFrequency,
  type SchedulePayload,
} from "@/features/report-schedules/hooks/useReportSchedules";

const FREQUENCIES: ScheduleFrequency[] = ["daily", "weekly", "monthly"];
const CHANNELS: ScheduleChannel[] = ["notification", "whatsapp", "both"];

function formatStamp(iso: string | null): string {
  if (!iso) return "—";
  const day = salonDayKey(iso);
  return day ? `${longDayLabel(day)} • ${salonTime(iso)}` : iso;
}

export function ReportSchedulesPanel() {
  const { t } = useTranslation("owner");
  const {
    schedules,
    loading,
    createSchedule,
    updateSchedule,
    deleteSchedule,
    runScheduleNow,
    saving,
    runningId,
  } = useReportSchedules();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ReportSchedule | null>(null);
  const [deleting, setDeleting] = useState<ReportSchedule | null>(null);
  const [form, setForm] = useState<SchedulePayload>({
    name: "",
    frequency: "daily",
    channel: "notification",
    targetPhone: null,
    isActive: true,
  });

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: "",
      frequency: "daily",
      channel: "notification",
      targetPhone: null,
      isActive: true,
    });
    setDialogOpen(true);
  };

  const openEdit = (schedule: ReportSchedule) => {
    setEditing(schedule);
    setForm({
      name: schedule.name,
      frequency: schedule.frequency,
      channel: schedule.channel,
      targetPhone: schedule.targetPhone,
      isActive: schedule.isActive,
    });
    setDialogOpen(true);
  };

  const submit = async () => {
    const payload: SchedulePayload = {
      ...form,
      name: form.name.trim(),
      targetPhone: form.channel === "notification" ? null : form.targetPhone?.trim() || null,
    };
    if (editing) await updateSchedule(editing.id, payload);
    else await createSchedule(payload);
    setDialogOpen(false);
  };

  return (
    <div className="print:hidden">
      <OpPanel
        title={t("opRep.schedules.title")}
        subtitle={t("opRep.schedules.subtitle")}
        icon={CalendarClock}
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openCreate}
            className="h-9 gap-1.5 rounded-xl border-line px-3 text-[11px] font-black"
          >
            <Plus size={14} aria-hidden="true" />
            {t("opRep.schedules.add")}
          </Button>
        }
      >
        {loading ? (
          <SkeletonCard variant="chart" height={120} />
        ) : schedules.length === 0 ? (
          <p className="px-1 py-3 text-center text-[11px] font-bold text-content-secondary">
            {t("opRep.schedules.empty")} — {t("opRep.schedules.emptyHint")}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {schedules.map((schedule) => (
              <li key={schedule.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-black text-content" title={schedule.name}>
                    {schedule.name}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-bold text-content-secondary">
                    <span>{t(`opRep.schedules.frequencies.${schedule.frequency}`)}</span>
                    <span aria-hidden="true">•</span>
                    <span>{t(`opRep.schedules.channels.${schedule.channel}`)}</span>
                    <span aria-hidden="true">•</span>
                    <span>
                      {t("opRep.schedules.nextRun")}: {formatStamp(schedule.nextRunAt)}
                    </span>
                    <span aria-hidden="true">•</span>
                    <span>
                      {t("opRep.schedules.lastRun")}:{" "}
                      {schedule.lastRunAt ? formatStamp(schedule.lastRunAt) : t("opRep.schedules.never")}
                    </span>
                  </p>
                  {schedule.lastSummary && (
                    <p
                      className="mt-0.5 max-w-xl truncate text-[11px] font-bold text-content-tertiary"
                      title={schedule.lastSummary}
                    >
                      {schedule.lastSummary}
                    </p>
                  )}
                </div>

                <Badge
                  variant={
                    schedule.lastStatus === "ok"
                      ? "success"
                      : schedule.lastStatus === "error"
                        ? "danger"
                        : "secondary"
                  }
                  size="sm"
                  className="tracking-normal"
                >
                  {t(`opRep.schedules.statuses.${schedule.lastStatus}`, {
                    defaultValue: schedule.lastStatus,
                  })}
                </Badge>

                <Switch
                  checked={schedule.isActive}
                  onCheckedChange={(value) => void updateSchedule(schedule.id, { isActive: value })}
                  aria-label={t("opRep.schedules.active")}
                />

                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 rounded-xl"
                    onClick={() => void runScheduleNow(schedule.id)}
                    disabled={runningId === schedule.id}
                    aria-label={t("opRep.schedules.runNow")}
                    title={t("opRep.schedules.runNow")}
                  >
                    <Play size={15} aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 rounded-xl"
                    onClick={() => openEdit(schedule)}
                    aria-label={t("opRep.schedules.edit")}
                    title={t("opRep.schedules.edit")}
                  >
                    <Pencil size={15} aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 rounded-xl text-danger hover:text-danger"
                    onClick={() => setDeleting(schedule)}
                    aria-label={t("opRep.schedules.delete")}
                    title={t("opRep.schedules.delete")}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </OpPanel>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle>
              {editing ? t("opRep.schedules.edit") : t("opRep.schedules.add")}
            </DialogTitle>
            <DialogDescription>{t("opRep.schedules.subtitle")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="schedule-name">{t("opRep.schedules.name")}</Label>
              <Input
                id="schedule-name"
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                placeholder={t("opRep.schedules.namePlaceholder")}
                className="h-11 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="schedule-frequency">{t("opRep.schedules.frequency")}</Label>
                <Select
                  value={form.frequency}
                  onValueChange={(value) =>
                    setForm((prev) => ({ ...prev, frequency: value as ScheduleFrequency }))
                  }
                >
                  <SelectTrigger id="schedule-frequency" className="h-11 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FREQUENCIES.map((frequency) => (
                      <SelectItem key={frequency} value={frequency}>
                        {t(`opRep.schedules.frequencies.${frequency}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="schedule-channel">{t("opRep.schedules.channel")}</Label>
                <Select
                  value={form.channel}
                  onValueChange={(value) =>
                    setForm((prev) => ({ ...prev, channel: value as ScheduleChannel }))
                  }
                >
                  <SelectTrigger id="schedule-channel" className="h-11 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CHANNELS.map((channel) => (
                      <SelectItem key={channel} value={channel}>
                        {t(`opRep.schedules.channels.${channel}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {form.channel !== "notification" && (
              <div className="space-y-1.5">
                <Label htmlFor="schedule-phone">{t("opRep.schedules.phone")}</Label>
                <Input
                  id="schedule-phone"
                  dir="ltr"
                  value={form.targetPhone ?? ""}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, targetPhone: event.target.value }))
                  }
                  placeholder="+20…"
                  className="h-11 rounded-xl text-left"
                />
                <p className="text-[11px] font-bold text-content-tertiary">
                  {t("opRep.schedules.phoneHint")}
                </p>
              </div>
            )}

            <label className="flex items-center justify-between gap-3 rounded-xl border border-line bg-sunken/40 px-3 py-2.5">
              <span className="text-xs font-black text-content">{t("opRep.schedules.active")}</span>
              <Switch
                checked={form.isActive}
                onCheckedChange={(value) => setForm((prev) => ({ ...prev, isActive: value }))}
                aria-label={t("opRep.schedules.active")}
              />
            </label>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
              className="rounded-xl"
            >
              {t("common:actions.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => void submit()}
              disabled={saving || !form.name.trim()}
              className="rounded-xl"
            >
              {t("opRep.savedViews.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("opRep.schedules.deleteTitle")}
        description={t("opRep.schedules.deleteDesc")}
        onConfirm={async () => {
          if (deleting) await deleteSchedule(deleting.id);
          setDeleting(null);
        }}
      />
    </div>
  );
}
