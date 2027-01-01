/** Reassign-barber + cancel-appointment dialogs (moved from ReceptionBoard page). */
import { AlertCircle, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { isServiceProviderJobTitle } from "@/features/hr/utils/helpers";
import type {
  BarberOption,
  ReceptionAppointment,
} from "@/features/reception/types";

export interface ReceptionActionDialogsProps {
  assigningAppt: ReceptionAppointment | null;
  setAssigningAppt: (appt: ReceptionAppointment | null) => void;
  barbers: BarberOption[];
  onReassignBarber: (apptId: number, barberId: number | string) => void;
  cancelAppt: ReceptionAppointment | null;
  setCancelAppt: (appt: ReceptionAppointment | null) => void;
  onConfirmCancel: () => void;
  /** A reassign request is in flight: buttons must not fire again. */
  assigning?: boolean;
  /** A cancel request is in flight: buttons must not fire again. */
  cancelling?: boolean;
}

export default function ReceptionActionDialogs({
  assigningAppt,
  setAssigningAppt,
  barbers,
  onReassignBarber,
  cancelAppt,
  setCancelAppt,
  onConfirmCancel,
  assigning = false,
  cancelling = false,
}: ReceptionActionDialogsProps) {
  const { t } = useTranslation("reception");
  // The server now refuses non-service-provider employees for appointment
  // assignment; do not offer them here either (REC-10).
  const providers = barbers.filter(
    (b) => !b.job_title || isServiceProviderJobTitle(b.job_title),
  );
  return (
    <>
      <Dialog
        open={!!assigningAppt}
        onOpenChange={() => {
          if (!assigning) setAssigningAppt(null);
        }}
      >
        <DialogContent className="sm:max-w-[400px] bg-raised border-none text-content rounded-[2rem] shadow-premium">
          <DialogHeader>
            <DialogTitle className="text-xl font-black">
              {t("dialogs.reassign_title")}
            </DialogTitle>
            <DialogDescription className="text-content-secondary font-bold">
              {t("dialogs.reassign_desc")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 py-4 max-h-[300px] overflow-y-auto custom-scrollbar text-start">
            {providers.length === 0 ? (
              <p className="py-6 text-center text-xs font-bold text-content-secondary">
                {t("dialogs.no_barbers_available")}
              </p>
            ) : (
              providers.map((b) => (
                <Button
                  key={b.id}
                  variant="outline"
                  disabled={assigning || !assigningAppt}
                  onClick={() =>
                    assigningAppt && onReassignBarber(assigningAppt.id, b.id)
                  }
                  className="justify-start gap-4 h-16 rounded-2xl border-line/40 hover:bg-sunken hover:border-accent/40 transition-all group"
                >
                  <div className="w-10 h-10 rounded-xl bg-accent/10 flex items-center justify-center text-accent font-black group-hover:bg-accent group-hover:text-white transition-colors">
                    {b.display_name?.[0]}
                  </div>
                  <div className="text-start flex-1">
                    <p className="font-black text-sm">{b.display_name}</p>
                    {b.job_title && (
                      <p className="text-[11px] font-bold text-content-secondary uppercase mt-0.5">
                        {b.job_title}
                      </p>
                    )}
                  </div>
                </Button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!cancelAppt}
        onOpenChange={() => {
          if (!cancelling) setCancelAppt(null);
        }}
      >
        <DialogContent className="sm:max-w-[420px] bg-raised border-none text-content rounded-[2rem] shadow-premium">
          <DialogHeader>
            <DialogTitle className="text-xl font-black flex items-center gap-2">
              <AlertCircle size={20} className="text-danger" />
              {t("dialogs.cancel_title")}
            </DialogTitle>
            <DialogDescription className="text-content-secondary font-bold">
              {t("dialogs.cancel_desc", { name: cancelAppt?.customer_name || t("card.unknown_customer") })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-3 pt-2">
            <Button
              variant="ghost"
              disabled={cancelling}
              onClick={() => setCancelAppt(null)}
              className="flex-1 h-12 rounded-xl font-black text-xs"
            >
              {t("dialogs.cancel_back")}
            </Button>
            <Button
              variant="danger"
              disabled={cancelling}
              loading={cancelling}
              onClick={onConfirmCancel}
              className="flex-1 h-12 rounded-xl font-black text-xs"
            >
              <Trash2 size={15} /> {t("dialogs.cancel_confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
