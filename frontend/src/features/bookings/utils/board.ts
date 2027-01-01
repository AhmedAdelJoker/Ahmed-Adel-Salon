import { formatDate, formatTime12h, getApiErrorMessage } from "@/lib/core/utils";
import { normalizeRole } from "@/lib/access/roles";
import { toast } from "react-hot-toast";
import i18n from "@/i18n";
import { BRAND_NAME } from "@/lib/core/brand";
import { toBoardStatusKey } from "@/features/appointments/status";
import type { AppointmentSummary } from "@/hooks/useAppointments";

export const TODAY = new Date().toISOString().slice(0, 10);

/**
 * Monday..Sunday calendar week containing a YYYY-MM-DD day.
 *
 * Mirrors `week_bounds` in `backend/app/services/appointments/date_filters.py`:
 * "this week" used to mean today..today+7 (eight days) in the browser while
 * the server matched the ISO week, so the client re-filter disagreed with
 * the fetched range (APPT-26).
 */
export function isoWeekBounds(day: string): { start: string; end: string } {
  const date = new Date(`${day}T00:00:00`);
  const mondayIndex = (date.getDay() + 6) % 7;
  const start = new Date(date);
  start.setDate(date.getDate() - mondayIndex);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const key = (value: Date) =>
    `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(
      value.getDate(),
    ).padStart(2, "0")}`;
  return { start: key(start), end: key(end) };
}

/**
 * Roles the appointment write endpoints accept (`require_cashier_manager_owner_write`).
 * The UI uses this to hide create/edit-to-POS/waitlist/bulk actions that the
 * server would answer with 403 for a barber or accountant (APPT-19).
 */
const BOOKING_WRITE_ROLES = new Set(["OWNER", "ADMIN", "MANAGER", "CASHIER"]);

export const canWriteBookings = (role: unknown): boolean =>
  BOOKING_WRITE_ROLES.has(normalizeRole(role));

/** The POS surface is limited to the same desk roles. */
export const canUsePOS = canWriteBookings;

export const normalizeStatus = (status) => toBoardStatusKey(status);

export const rawStatus = (b) => String(b?.status || "").toLowerCase();

export const timeOnly = (t) => (t ? String(t).slice(0, 5) : "");

/**
 * Unified error-to-message helper for all appointment write actions.
 * A 409 (double-booking and similar conflicts) must always surface as a
 * clear Arabic message: the server's own detail is shown when readable,
 * otherwise one shared fallback is used instead of the per-handler
 * technical messages.
 */
export const bookingApiErrorMessage = (
  err: any,
  fallback: string,
  conflictFallback?: string,
): string => {
  if (err?.response?.status === 409) {
    const detail = err?.response?.data?.detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    // A pre-translated shared fallback supplied by the caller (which has
    // access to the i18n context), keeping this utility context-free.
    if (conflictFallback) return conflictFallback;
    return "تعارض في الحجز مع موعد آخر لنفس الخبير. اختر وقتاً أو خبيراً آخر.";
  }
  return getApiErrorMessage(err, fallback);
};

const BOOKING_DRAFT_KEY = "salonpro.bookings.createDraft.v1";

/**
 * Best-effort draft persistence for the "create booking" form, so an
 * accidental dialog close (Escape, guard error, navigation) never loses a
 * half-typed phone number or service selection. Storage may be unavailable
 * (private mode, eviction) — the draft is then simply not restored.
 */
export const readBookingDraft = (): any => {
  try {
    const raw = window?.localStorage.getItem(BOOKING_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const writeBookingDraft = (draft: any) => {
  try {
    if (!draft) window?.localStorage.removeItem(BOOKING_DRAFT_KEY);
    else window.localStorage.setItem(BOOKING_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage unavailable; the draft is best-effort only.
  }
};

export const getExpectedEndTime = (startTime, durationMinutes) => {
  if (!startTime || !durationMinutes) return null;
  try {
    const [h, m] = startTime.split(":").map(Number);
    const end = new Date();
    end.setHours(h, m + durationMinutes);
    return end.toTimeString().slice(0, 5);
  } catch (err) {
    return startTime;
  }
};

export const statusConfig = (status) => {
  const normalized = normalizeStatus(status);
  return (
    {
      PENDING: {
        label: "status.PENDING",
        variant: "info",
        color: "text-info-content",
        bg: "bg-info-bg border-info-line",
      },
      CONFIRMED: {
        label: "status.CONFIRMED",
        variant: "warning",
        color: "text-warning",
        bg: "bg-warning-bg border-warning-line",
      },
      ACTIVE_BOARD: {
        label: "status.ACTIVE_BOARD",
        variant: ("accent" as any),
        color: "text-accent",
        bg: "bg-accent/10 border-accent-200",
      },
      DONE: {
        label: "status.DONE",
        variant: "success",
        color: "text-success",
        bg: "bg-success-bg border-success-line",
      },
      CANCELLED: {
        label: "status.CANCELLED",
        variant: "danger",
        color: "text-danger",
        bg: "bg-danger-bg border-danger-line",
      },
    }[normalized] || {
      label: normalized,
      variant: "outline",
      color: "text-neutral-content",
      bg: "bg-neutral-bg border-neutral-line",
    }
  );
};

export const getBookingCustomerName = (booking) =>
  booking?.customerName ||
  booking?.customer_name ||
  i18n.t("bookings:card.unknownCustomer", { defaultValue: "عميل مجهول" });

export const DATE_FILTERS = [
  { id: "today", label: "اليوم" },
  { id: "tomorrow", label: "غداً" },
  { id: "after_tomorrow", label: "بعد غد" },
  { id: "this_week", label: "هذا الأسبوع" },
  { id: "all", label: "الكل" },
  { id: "custom", label: "تاريخ مخصص" },
];

// Unified tab categories — the single source of truth for the tab bar + stats.
// IDs are stable English keys (labels resolve via i18n in the toolbar);
// they were Arabic display strings, which broke the tabs under English.
export const TAB_CATEGORIES = [
  { id: "all", label: "الكل" },
  { id: "waiting", label: "بانتظار الخدمة" },
  { id: "at_reception", label: "عند الاستقبال" },
  { id: "online", label: "أونلاين" },
  { id: "archive", label: "الأرشيف" },
  { id: "cancelled", label: "الملغاة" },
];

export const isOpenBooking = (b) => !["done", "cancelled"].includes(rawStatus(b));

// --- KPI strip / capacity gauge (APPT-11) ------------------------------------
// The board used to recount these in the browser from the loaded list. They
// now come from GET /appointments/summary, which is the same aggregate the
// backend uses for the board vocabulary.

export interface BoardSummaryStats {
  total: number;
  online: number;
  waiting: number;
  reception: number;
  cancelled: number;
}

/** Map the server summary onto the KPI strip's five cards (1:1 fields). */
export function statsFromSummary(
  summary?: AppointmentSummary | null,
): BoardSummaryStats {
  return {
    total: summary?.total ?? 0,
    online: summary?.online ?? 0,
    waiting: summary?.waiting ?? 0,
    reception: summary?.at_reception ?? 0,
    cancelled: summary?.cancelled ?? 0,
  };
}

export interface SalonCapacity {
  percentage: number;
  activeCount: number;
  isBusy: boolean;
}

/**
 * Capacity gauge from the server summary.
 *
 * `capacity_minutes` is only defined for a concrete day (real working hours
 * x active providers, capped by chairs); multi-day ranges deliberately report
 * null, so this returns null and the caller keeps its coarse estimate. The
 * active count is the non-released, non-settled part of the same range.
 */
export function capacityFromSummary(
  summary?: AppointmentSummary | null,
): SalonCapacity | null {
  const utilization = summary?.utilization_percent;
  if (utilization == null) return null;
  const percentage = Math.min(100, Math.max(0, Math.round(utilization)));
  const settled = summary?.by_status?.done ?? 0;
  const activeCount = Math.max(
    (summary?.total ?? 0) - (summary?.cancelled ?? 0) - settled,
    0,
  );
  return { percentage, activeCount, isBusy: percentage >= 70 };
}

export const matchesTab = (b, activeTab) => {
  const raw = rawStatus(b);
  switch (activeTab) {
    case "all":
      return isOpenBooking(b);
    case "waiting":
      return ["pending", "confirmed", "waiting"].includes(raw);
    case "at_reception":
      return [
        "in_progress",
        "in-service",
        "ready_for_payment",
        "ready_for_pos",
        "completed",
      ].includes(raw);
    case "online":
      return isOpenBooking(b) && b.booking_source === "online";
    case "archive":
      return raw === "done" || raw === "cancelled" || raw === "auto_cancelled";
    case "cancelled":
      return raw === "cancelled" || raw === "auto_cancelled";
    default:
      return true;
  }
};

export const emptyForm = {
  customerId: "",
  customerName: "",
  customerPhone: "",
  employeeId: "",
  appointmentDate: TODAY,
  appointmentTime: "",
  notes: "",
  services: [],
  bookingSource: "shop",
};

// WhatsApp Message Automation Helper
export const sendWhatsAppMessage = (booking, type) => {
  const phone = String(booking.customer_phone || "").replace(/\D/g, "");
  if (!phone) return toast.error(i18n.t("bookings:whatsapp.noPhone"));

  const name = getBookingCustomerName(booking);
  const time = formatTime12h(timeOnly(booking.appointment_time));
  const date = formatDate(booking.appointment_date);
  const barber =
    booking.barber_name || i18n.t("bookings:whatsapp.barberFallback");

  const messageKey =
    type === "reminder"
      ? "reminder"
      : type === "confirm"
        ? "confirm"
        : type === "thank_you"
          ? "thankYou"
          : null;
  const message = messageKey
    ? i18n.t(`bookings:whatsapp.${messageKey}`, {
        name,
        date,
        time,
        barber,
        brand: BRAND_NAME,
      })
    : "";

  const url = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank");
};
