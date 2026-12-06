import { formatTime12h, getApiErrorMessage } from "@/lib/core/utils";
import { toast } from "react-hot-toast";
import { canonicalStatusKey } from "@/features/appointments/status";

export const TODAY = new Date().toISOString().slice(0, 10);

export const normalizeStatus = (status) => {
  // Alias fold first (shared vocabulary), then this board's bucketing:
  // waiting/in-service/completed/ready all read as one "on the board" state.
  const value = canonicalStatusKey(status);
  const map = {
    PENDING: "PENDING",
    WAITING: "ACTIVE_BOARD",
    CONFIRMED: "CONFIRMED",
    IN_PROGRESS: "ACTIVE_BOARD",
    COMPLETED: "ACTIVE_BOARD",
    READY_FOR_PAYMENT: "ACTIVE_BOARD",
    DONE: "DONE",
    CANCELLED: "CANCELLED",
  };
  return map[value] || value;
};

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
        color: "text-sky-600 dark:text-sky-400",
        bg: "bg-sky-500/10 border-sky-500/20",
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
        color: "text-indigo-600 dark:text-indigo-400",
        bg: "bg-indigo-500/10 border-indigo-500/20",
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
      color: "text-slate-500",
      bg: "bg-slate-500/10 border-slate-500/20",
    }
  );
};

export const getBookingCustomerName = (booking) =>
  booking?.customerName || booking?.customer_name || "عميل مجهول";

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
  if (!phone) return toast.error("رقم هاتف العميل غير متوفر");

  const name = getBookingCustomerName(booking);
  const time = formatTime12h(timeOnly(booking.appointment_time));
  const date = booking.appointment_date;
  const barber = booking.barber_name || "الخبير المختص";

  let message = "";
  if (type === "reminder") {
    message = `مرحباً ${name} 👋✨\nنود تذكيرك بموعدك اليوم ${date} في تمام الساعة ${time} مع الخبير (${barber}) في صالون Salon Pro Pro.\nننتظر زيارتك بكل رحب وسرور! 💈✂️`;
  } else if (type === "confirm") {
    message = `أهلاً بك ${name} ✨\nتم تأكيد حجز موعدك بنجاح يوم ${date} الساعة ${time} مع الخبير (${barber}) في صالون Salon Pro Pro.\nيسعدنا دائماً تقديم أرقى الخدمات لك! ✂️🌟`;
  } else if (type === "thank_you") {
    message = `عزيزنا ${name} 🌟\nسعدنا جداً بزيارتك اليوم في صالون Salon Pro Pro!\nنأمل أن تكون التجربة والخدمة قد حازت على رضاك التام. نتطلع لرؤيتك مجدداً قريباً! ✨💈`;
  }

  const url = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank");
};
