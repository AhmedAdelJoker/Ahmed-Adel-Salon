import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Calendar, CalendarCheck, Clock, Hourglass, Scissors, Trash2, Users } from "lucide-react";
import { toast } from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/shared/EmptyState";
import {
  useConvertWaitlistEntry,
  useDeleteWaitlistEntry,
  useEmployees,
  useWaitlist,
} from "@/hooks/useAppointments";
import { formatDate, formatTime12h } from "@/lib/core/utils";
import { TODAY, timeOnly } from "@/features/bookings";

/**
 * Waitlist panel: the queue that used to live only in the API.
 *
 * Converting an entry reuses `POST /waitlist/{id}/convert` (the backend builds
 * the appointment and its snapshot service lines); the operator only picks the
 * promised slot.
 */
export default function WaitlistPanel() {
  const { t } = useTranslation("bookings");
  const [open, setOpen] = useState(false);
  const { data: rawEntries, isLoading } = useWaitlist();
  const { data: rawEmployees } = useEmployees();
  const convert = useConvertWaitlistEntry();
  const remove = useDeleteWaitlistEntry();

  const [convertingId, setConvertingId] = useState<number | null>(null);
  const [barberId, setBarberId] = useState("");
  const [date, setDate] = useState(TODAY);
  const [time, setTime] = useState("");
  const [confirmId, setConfirmId] = useState<number | null>(null);

  const entries: any[] = Array.isArray(rawEntries) ? rawEntries : [];
  const employees: any[] = Array.isArray(rawEmployees) ? rawEmployees : [];

  const startConvert = (entry: any) => {
    setConvertingId(entry.id);
    setBarberId(
      entry.barber_id
        ? String(entry.barber_id)
        : employees[0]
          ? String(employees[0].id)
          : "",
    );
    setDate(entry.preferred_date || TODAY);
    setTime(entry.preferred_time_start ? timeOnly(entry.preferred_time_start) : "");
  };

  const submitConvert = async () => {
    if (!convertingId || !barberId || !date || !time) return;
    try {
      await convert.mutateAsync({
        id: convertingId,
        payload: {
          barber_id: Number(barberId),
          appointment_date: date,
          appointment_time: time,
        },
      });
      toast.success(t("waitlist.converted"));
      setConvertingId(null);
    } catch {
      toast.error(t("waitlist.convertFailed"));
    }
  };

  const submitDelete = async (id: number) => {
    try {
      await remove.mutateAsync(id);
      toast.success(t("waitlist.deleted"));
      setConfirmId(null);
    } catch {
      toast.error(t("waitlist.deleteFailed"));
    }
  };

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className="h-10 sm:h-11 px-3 text-xs font-bold shadow-sm flex items-center gap-1.5 shrink-0"
      >
        <Hourglass size={16} className="text-warning shrink-0" />
        <span className="whitespace-nowrap">{t("waitlist.trigger")}</span>
        {entries.length > 0 && (
          <span className="rounded-full bg-warning-bg px-1.5 text-label-sm font-bold text-warning tabular-nums">
            {entries.length}
          </span>
        )}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <Users size={18} className="text-accent" />
              {t("waitlist.title")}
            </DialogTitle>
            <DialogDescription className="text-xs font-bold text-content-secondary">
              {t("waitlist.description")}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[65vh] space-y-2 overflow-y-auto p-1 custom-scrollbar">
            {isLoading ? (
              <p className="p-4 text-xs font-bold text-content-secondary">
                {t("waitlist.loading")}
              </p>
            ) : entries.length === 0 ? (
              <EmptyState
                variant="section"
                icon={Hourglass}
                title={t("waitlist.empty")}
                message={t("waitlist.emptyHint")}
              />
            ) : (
              entries.map((entry: any) => (
                <div
                  key={entry.id}
                  className="space-y-2 rounded-2xl border border-line/60 bg-sunken/40 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-content">
                        {entry.customer_name}
                      </p>
                      {entry.customer_phone && (
                        <p className="text-xs font-bold text-content-secondary dir-ltr">
                          {entry.customer_phone}
                        </p>
                      )}
                    </div>
                    <Badge
                      variant="outline"
                      className="shrink-0 rounded-lg border-line bg-raised text-label-sm font-bold text-content-secondary"
                    >
                      {t(`waitlist.status_${entry.status}`, {
                        defaultValue: entry.status,
                      })}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold text-content-secondary">
                    <span className="flex items-center gap-1">
                      <Calendar size={12} /> {formatDate(entry.preferred_date)}
                    </span>
                    {entry.preferred_time_start && (
                      <span className="flex items-center gap-1 tabular-nums">
                        <Clock size={12} />
                        {formatTime12h(timeOnly(entry.preferred_time_start))}
                        {entry.preferred_time_end
                          ? ` – ${formatTime12h(timeOnly(entry.preferred_time_end))}`
                          : ""}
                      </span>
                    )}
                    {entry.barber_name && (
                      <span className="flex items-center gap-1">
                        <Scissors size={12} /> {entry.barber_name}
                      </span>
                    )}
                  </div>

                  {entry.notes && (
                    <p className="rounded-lg border border-warning-line bg-warning-bg px-2.5 py-1.5 text-xs font-bold text-warning-content">
                      {entry.notes}
                    </p>
                  )}

                  {convertingId === entry.id ? (
                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
                      <Select value={barberId} onValueChange={setBarberId}>
                        <SelectTrigger className="h-10 rounded-xl bg-raised text-xs font-bold">
                          <SelectValue placeholder={t("waitlist.barber")} />
                        </SelectTrigger>
                        <SelectContent>
                          {employees.map((emp: any) => (
                            <SelectItem key={emp.id} value={String(emp.id)}>
                              {emp.display_name || emp.full_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        type="date"
                        value={date}
                        min={TODAY}
                        onChange={(e) => setDate(e.target.value)}
                        className="h-10 rounded-xl bg-raised text-xs font-bold"
                        aria-label={t("waitlist.date")}
                      />
                      <Input
                        type="time"
                        value={time}
                        onChange={(e) => setTime(e.target.value)}
                        className="h-10 rounded-xl bg-raised text-xs font-bold"
                        aria-label={t("waitlist.time")}
                      />
                      <div className="flex gap-2 sm:col-span-3">
                        <Button
                          size="sm"
                          onClick={submitConvert}
                          loading={convert.isPending}
                          disabled={!barberId || !date || !time}
                          className="h-9 rounded-xl text-xs font-bold"
                        >
                          <CalendarCheck size={14} /> {t("waitlist.confirmConvert")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConvertingId(null)}
                          className="h-9 rounded-xl text-xs font-bold"
                        >
                          {t("waitlist.cancel")}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => startConvert(entry)}
                        className="h-9 rounded-xl text-xs font-bold"
                      >
                        <CalendarCheck size={14} /> {t("waitlist.convert")}
                      </Button>
                      {confirmId === entry.id ? (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => submitDelete(entry.id)}
                          loading={remove.isPending}
                          className="h-9 rounded-xl text-xs font-bold"
                        >
                          {t("waitlist.confirmDelete")}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmId(entry.id)}
                          aria-label={t("waitlist.delete")}
                          className="h-9 rounded-xl px-2 text-xs font-bold text-danger hover:text-danger"
                        >
                          <Trash2 size={14} />
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
