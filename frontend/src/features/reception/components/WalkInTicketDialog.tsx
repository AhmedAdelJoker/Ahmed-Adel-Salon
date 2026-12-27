/**
 * New walk-in ticket dialog.
 *
 * The queue is the walk-in's entry point, but nothing in the UI could create
 * a ticket: the board could only show and move tickets that the API had
 * inserted. This is the missing front door (customer, optional service and
 * provider; the server assigns the ticket number and the open shift).
 */
import { useState } from "react";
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
import { Input } from "@/components/ui/input";
import type { WalkInTicketPayload } from "@/features/reception/api";
import type { BarberOption, ServiceOption } from "@/features/reception/types";

export default function WalkInTicketDialog({
  open,
  onOpenChange,
  barbers,
  services,
  onSubmit,
  saving,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  barbers: BarberOption[];
  services: ServiceOption[];
  onSubmit: (payload: WalkInTicketPayload) => void;
  saving: boolean;
}) {
  const { t } = useTranslation("reception");
  const [firstName, setFirstName] = useState("");
  const [phone, setPhone] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [barberId, setBarberId] = useState("");
  const [note, setNote] = useState("");

  const canSubmit = firstName.trim().length > 0 && phone.trim().length > 0 && !saving;

  const reset = () => {
    setFirstName("");
    setPhone("");
    setServiceId("");
    setBarberId("");
    setNote("");
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-lg rounded-2xl">
        <DialogHeader className="text-start">
          <DialogTitle className="text-xl font-extrabold">
            {t("board.walkin_dialog_title")}
          </DialogTitle>
          <DialogDescription className="text-xs font-bold leading-relaxed text-content-secondary">
            {t("board.walkin_dialog_desc")}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3 px-5 py-4 sm:px-8"
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSubmit) return;
            onSubmit({
              customer_first_name: firstName.trim(),
              customer_phone: phone.trim(),
              service_id: serviceId ? Number(serviceId) : null,
              requested_barber_id: barberId ? Number(barberId) : null,
              queue_note: note.trim() || null,
            });
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="walkin-name" className="block text-sm font-bold text-content">
                {t("board.walkin_first_name")} *
              </label>
              <Input
                id="walkin-name"
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                disabled={saving}
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="walkin-phone" className="block text-sm font-bold text-content">
                {t("board.walkin_phone")} *
              </label>
              <Input
                id="walkin-phone"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                disabled={saving}
                inputMode="tel"
                dir="ltr"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="walkin-service" className="block text-sm font-bold text-content">
                {t("board.walkin_service_optional")}
              </label>
              <select
                id="walkin-service"
                value={serviceId}
                onChange={(event) => setServiceId(event.target.value)}
                disabled={saving}
                className="h-10 w-full rounded-xl border border-line bg-raised px-3 text-sm font-bold text-content"
              >
                <option value="">{t("board.walkin_none")}</option>
                {services.map((service) => (
                  <option key={service.id} value={service.id}>
                    {service.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="walkin-barber" className="block text-sm font-bold text-content">
                {t("board.walkin_barber_optional")}
              </label>
              <select
                id="walkin-barber"
                value={barberId}
                onChange={(event) => setBarberId(event.target.value)}
                disabled={saving}
                className="h-10 w-full rounded-xl border border-line bg-raised px-3 text-sm font-bold text-content"
              >
                <option value="">{t("board.walkin_any_barber")}</option>
                {barbers.map((barber) => (
                  <option key={barber.id} value={barber.id}>
                    {barber.display_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="walkin-note" className="block text-sm font-bold text-content">
              {t("board.walkin_note_optional")}
            </label>
            <Input
              id="walkin-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              disabled={saving}
              maxLength={500}
            />
          </div>

          <DialogFooter className="px-0 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              {t("board.walkin_dialog_cancel")}
            </Button>
            <Button type="submit" disabled={!canSubmit} loading={saving}>
              {t("board.walkin_save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
