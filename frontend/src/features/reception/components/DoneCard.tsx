/** Reception DoneCard (moved from ReceptionBoard page). */
import { CheckCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatCurrency, formatTime12h } from "@/lib/core/utils";
import type { ReceptionAppointment } from "@/features/reception/types";

export default function DoneCard({ appt }: { appt: ReceptionAppointment }) {
  const { t } = useTranslation("reception");
  return (
    <div className="p-2.5 sm:p-4 rounded-xl sm:rounded-2xl border border-success-line bg-success-bg flex items-center gap-2 sm:gap-3">
      <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-success-bg flex items-center justify-center text-success shrink-0">
        <CheckCheck size={12} className="sm:hidden" />
        <CheckCheck size={16} className="hidden sm:block" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] sm:text-xs font-black text-content truncate" title={appt.customer_name || ""}>
          {appt.customer_name || t("card.unknown_customer")}
        </p>
        <p className="text-[8px] sm:text-[11px] font-bold text-content-secondary truncate" title={appt.barber_name || ""}>
          {appt.barber_name || t("card.barber_auto")}
        </p>
      </div>
      <div className="text-left shrink-0">
        <p className="text-[11px] sm:text-xs font-black text-success tabular-nums">
          {formatCurrency(appt.total_estimated_price)}
        </p>
        <p className="text-[8px] sm:text-[11px] font-bold text-content-secondary">
          {appt.appointment_time
            ? formatTime12h(String(appt.appointment_time).slice(0, 5))
            : "—"}
        </p>
      </div>
    </div>
  );
}
