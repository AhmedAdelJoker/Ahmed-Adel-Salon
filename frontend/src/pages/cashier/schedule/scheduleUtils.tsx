import i18n from "@/i18n";
import { toTimelineStatusKey } from "@/features/appointments/status";
import {
  getAppointmentDurationMinutes,
  timeStringToMinutes,
} from "@/features/appointments/conflicts";

/** Barber shape as the schedule surfaces consume it (list endpoint rows
 *  enriched with their day appointments and occupancy by useSchedule). */
export interface ScheduleBarber {
  id: string | number;
  display_name?: string | null;
  full_name?: string | null;
  name?: string | null;
  occupancyPercent?: number;
  appointments?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export const statusMap = {
  WAITING: {
    key: "WAITING",
    label: "status.WAITING",
    variant: "info",
    color: "text-info-content",
    bg: "bg-info-bg",
    border: "border-info-line",
    dot: "bg-info",
  },
  CONFIRMED: {
    key: "CONFIRMED",
    label: "status.CONFIRMED",
    variant: "warning",
    color: "text-warning",
    bg: "bg-warning-bg",
    border: "border-warning-line",
    dot: "bg-warning",
  },
  IN_PROGRESS: {
    key: "IN_PROGRESS",
    label: "status.IN_PROGRESS",
    variant: "accent" as const,
    color: "text-accent",
    bg: "bg-accent/10",
    border: "border-accent-300",
    dot: "bg-accent",
  },
  AT_RECEPTION: {
    key: "AT_RECEPTION",
    label: "status.AT_RECEPTION",
    variant: "successSoft" as const,
    color: "text-success",
    bg: "bg-success-bg",
    border: "border-success-line",
    dot: "bg-success",
  },
  AT_CASHIER: {
    key: "AT_CASHIER",
    label: "status.AT_CASHIER",
    variant: "success",
    color: "text-success",
    bg: "bg-success-bg",
    border: "border-success-line",
    dot: "bg-success",
  },
  DONE: {
    key: "DONE",
    label: "status.DONE",
    variant: "secondary",
    color: "text-neutral-content",
    bg: "bg-neutral-bg",
    border: "border-neutral-line",
    dot: "bg-neutral",
  },
  CANCELLED: {
    key: "CANCELLED",
    label: "status.CANCELLED",
    variant: "danger",
    color: "text-danger",
    bg: "bg-danger-bg",
    border: "border-danger-line",
    dot: "bg-danger",
  },
  NO_SHOW: {
    key: "NO_SHOW",
    label: "status.NO_SHOW",
    variant: "danger",
    color: "text-danger",
    bg: "bg-danger-bg",
    border: "border-danger-line",
    dot: "bg-danger",
  },
  LATE: {
    key: "LATE",
    label: "status.LATE",
    variant: "warning",
    color: "text-warning",
    bg: "bg-warning-bg",
    border: "border-warning-line",
    dot: "bg-warning",
  },
};

export function normalizeStatus(status) {
  return toTimelineStatusKey(status);
}

export function getStatusConfig(status) {
  const normalized = normalizeStatus(status);
  return statusMap[normalized] || statusMap.WAITING;
}

/** Translated status label — the ONLY way status text may reach the UI. */
export function getStatusLabel(status) {
  return i18n.t("schedule:" + getStatusConfig(status).label);
}

export const SLOT_MINUTES = 30;
export const ROW_HEIGHT = 108;
export const ROW_GAP = 12;
export const ROW_BLOCK = ROW_HEIGHT + ROW_GAP;

export function timeToMinutes(timeStr) {
  return timeStringToMinutes(timeStr);
}

export function minutesToTime24(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function slotLabelToTime24(slotLabel) {
  const minutes = timeToMinutes(slotLabel);
  return minutes === null ? slotLabel : minutesToTime24(minutes);
}

export function formatTimeLabel24(date) {
  const h = date.getHours();
  const m = String(date.getMinutes()).padStart(2, "0");
  const ampm = h >= 12 ? i18n.t("schedule:time.pm") : i18n.t("schedule:time.am");
  const h12 = h % 12 || 12;
  return `${h12}:${m} ${ampm}`;
}

export function buildSlots(startHour: number, endHour: number) {
  const slots: string[] = [];
  const start = new Date();
  start.setHours(startHour, 0, 0, 0);
  const totalSlots = ((endHour - startHour) * 60) / SLOT_MINUTES;
  for (let i = 0; i <= totalSlots; i += 1) {
    const current = new Date(start.getTime() + i * SLOT_MINUTES * 60 * 1000);
    slots.push(formatTimeLabel24(current));
  }
  return slots;
}

export function getAppointmentDuration(appointment) {
  return getAppointmentDurationMinutes(appointment);
}

export function isPastTime(appointment, now) {
  const minutes = timeToMinutes(
    appointment.appointment_time || appointment.appointmentTime,
  );
  if (minutes === null) return false;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return minutes < nowMinutes;
}
