import {
  User,
  Scissors,
  Clock,
  Phone,
  Wallet,
  MessageSquare,
} from "lucide-react";

interface ServiceDetailsPanelProps {
  /** The live appointment record as the server reports it. */
  appointment: any;
  formatCurrency: (value: unknown) => string;
}

/**
 * The service card, from the appointment record only.
 *
 * Two sections used to live here — "ملاحظات الخدمة" (a textarea) and
 * "منتجات مستخدمة" (a `prompt()`-driven list) — and neither had anywhere to
 * go: no endpoint accepted notes on an appointment from a barber, and product
 * usage was never linked to inventory or to the invoice. Typing into them
 * looked like saving and saved nothing, so both are removed. Notes about a
 * customer's sensitivities belong to the customer record the reception
 * surface owns; product consumption belongs to inventory, as its own change.
 */
export const ServiceDetailsPanel = ({
  appointment,
  formatCurrency,
}: ServiceDetailsPanelProps) => {
  const rows: { icon: typeof User; label: string; value: string }[] = [
    {
      icon: User,
      label: "العميل",
      value:
        appointment?.customer_name ||
        (appointment?.customer_phone
          ? `عميل — ${appointment.customer_phone}`
          : "عميل نقدي"),
    },
    {
      icon: Scissors,
      label: "الخدمة",
      value: appointment?.service_name || "خدمة",
    },
    {
      icon: Clock,
      label: "وقت الحجز",
      value: appointment?.start_time
        ? `${appointment.start_time}${
            appointment?.appointment_date ? ` · ${appointment.appointment_date}` : ""
          }`
        : "—",
    },
    {
      icon: MessageSquare,
      label: "ملاحظات الاستقبال",
      value: appointment?.notes || "لا يوجد",
    },
  ];

  return (
    <div className="lg:col-span-2 space-y-4">
      <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
        <h3 className="text-sm font-black text-content mb-4 flex items-center gap-2">
          <Scissors size={16} className="text-accent" /> تفاصيل الخدمة
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex items-start gap-3 p-3 rounded-xl bg-sunken/50"
            >
              <div className="h-8 w-8 shrink-0 rounded-lg bg-accent/10 flex items-center justify-center">
                <row.icon size={16} className="text-accent" />
              </div>
              <div className="min-w-0">
                <p className="text-[9px] font-black uppercase text-content-secondary">
                  {row.label}
                </p>
                <p className="text-sm font-bold text-content break-words">
                  {row.value}
                </p>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-3 p-3 rounded-xl bg-success/5 border border-success/20">
          <div className="h-8 w-8 shrink-0 rounded-lg bg-success/10 flex items-center justify-center">
            <Wallet size={16} className="text-success" />
          </div>
          <div>
            <p className="text-[9px] font-black uppercase text-content-secondary">
              قيمة الخدمة (التقديرية)
            </p>
            <p className="text-lg font-black text-success">
              {formatCurrency(appointment?.total_amount || 0)}
            </p>
          </div>
          {appointment?.customer_phone && (
            <a
              href={`tel:${appointment.customer_phone}`}
              className="ms-auto inline-flex items-center gap-1.5 h-9 rounded-xl border border-line px-3 text-xs font-bold text-content-secondary hover:text-accent hover:border-accent/40 transition-colors"
            >
              <Phone size={13} aria-hidden="true" />
              اتصال
            </a>
          )}
        </div>
      </div>
    </div>
  );
};