import { CornerDownLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { formatTime12h } from "@/lib/core/utils";

export interface ScheduleDragPreviewProps {
  appointment: any;
}

export function ScheduleDragPreview({
  appointment,
}: ScheduleDragPreviewProps) {
  const { t } = useTranslation("schedule");
  if (!appointment) return null;
  return (
    <div className="w-[260px] rounded-2xl p-4 shadow-2xl rotate-2 bg-raised/95 opacity-95 backdrop-blur-sm ring-1 ring-accent/30">
      <div className="flex items-center justify-between gap-2">
        <Badge className="text-[9px] px-2.5 h-5 font-black uppercase tracking-widest rounded-lg shadow-sm border-none text-indigo-500 bg-indigo-500/10">
          {t("dragPreview.badge")}
        </Badge>
        <div className="flex items-center gap-1.5 text-[10px] font-black text-content bg-raised/80 px-2.5 py-1 rounded-lg border border-line/40 tabular-nums shadow-sm">
          <CornerDownLeft size={11} className="text-accent" />
          {formatTime12h(
            String(
              appointment.appointment_time ||
                appointment.appointmentTime ||
                "",
            ).slice(0, 5),
          )}
        </div>
      </div>
      <h4 className="text-sm font-black text-content truncate mt-2">
        {appointment.customer_name || t("appointmentCard.unknownCustomer")}
      </h4>
      <p className="text-[9px] font-black text-content-secondary mt-1">
        {appointment.barber_name ||
          appointment.employee_name ||
          t("dragPreview.noBarber")}
      </p>
      <p className="text-[8px] font-bold text-accent mt-1.5">
        {t("dragPreview.instruction")}
      </p>
    </div>
  );
}
