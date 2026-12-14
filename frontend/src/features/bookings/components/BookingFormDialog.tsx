import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Clock,
  Phone,
  Save,
  ShoppingCart,
  Sparkles,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import {
  cn,
  formatCurrency,
} from "@/lib/core/utils";
import { TODAY } from "@/features/bookings";
import { useBookings } from "@/features/bookings/state/BookingsContext";

export default function BookingFormDialog() {
  const {
    isModalOpen: open,
    setIsModalOpen: onOpenChange,
    editingBooking,
    formData,
    setFormData,
    customerMode,
    foundCustomer,
    customerSuggestions,
    duplicateBooking,
    conflictMsg,
    availableSlots,
    slotsError,
    employees,
    services,
    categories,
    groupedServices,
    selectedServiceCategory,
    setSelectedServiceCategory,
    onPhoneChange,
    selectSuggestedCustomer,
    checkConflict,
    checkCustomerDuplicate,
    fetchAvailableSlots,
    calculateEndTime,
    handleSaveBooking: onSave,
    saving,
    phoneInputRef,
  } = useBookings();
  const { t } = useTranslation("bookings");
  // End-of-slot label under each available time (start + chosen services).
  const slotEndTime = (start: string) => {
    const totalDuration = (formData.services || []).reduce(
      (sum: number, item: any) => {
        const s = (services || []).find((sv: any) => sv.id === item.serviceId);
        return sum + Number(s?.duration_minutes || 30) * Number(item.quantity || 1);
      },
      0,
    );
    if (!totalDuration) return "";
    const [h, m] = String(start).split(":").map(Number);
    const end = new Date();
    end.setHours(h || 0, (m || 0) + totalDuration, 0, 0);
    return end.toTimeString().slice(0, 5);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-4xl w-[95vw] sm:w-full rounded-[2rem] p-0 border-0 bg-raised shadow-premium overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Modal Header */}
        <DialogHeader className="p-6 sm:p-8 pb-5 bg-gradient-to-br from-accent to-accent-strong relative overflow-hidden shrink-0">
          <div className="absolute top-0 end-0 w-64 h-64 bg-white/10 rounded-full -me-32 -mt-32 blur-3xl" />
          <DialogTitle className="text-xl sm:text-2xl font-bold text-white relative z-10 flex items-center gap-3 leading-none">
            <div className="h-10 w-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center text-white shrink-0">
              <Zap size={20} fill="currentColor" />
            </div>
            <span>
              {editingBooking
                ? t("form.editTitle")
                : t("form.newTitle")}
            </span>
          </DialogTitle>
          <DialogDescription className="text-white/70 font-medium text-xs sm:text-sm mt-1.5">
            {t("form.description")}
          </DialogDescription>
        </DialogHeader>

        {/* Modal Form Scrollable Area */}
        <div className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8 overflow-y-auto custom-scrollbar flex-1">
          {/* Left Column: Customer & Timing Details */}
          <div className="space-y-6">
            {/* Customer Phone Search */}
            <div className="space-y-3">
              <label className="text-xs font-bold text-content-secondary block">
                {t("form.phoneLabel")}
              </label>
              <div className="relative w-full">
                <Input
                  ref={phoneInputRef}
                  type="tel"
                  inputMode="numeric"
                  placeholder="01xxxxxxxxx"
                  maxLength={11}
                  dir="ltr"
                  className="h-12 sm:h-14 rounded-2xl bg-sunken border-line focus:bg-raised font-bold text-lg text-center"
                  value={formData.customerPhone}
                  onChange={(e) => onPhoneChange(e.target.value)}
                />

                {/* Phone Suggestions Popup */}
                {customerSuggestions.length > 0 && (
                  <div className="absolute z-50 w-full mt-2 bg-raised border border-line rounded-2xl shadow-premium overflow-hidden max-h-56 overflow-y-auto custom-scrollbar">
                    {customerSuggestions.map((cus: any) => (
                      <button
                        key={cus.customer_id}
                        onClick={() => selectSuggestedCustomer(cus)}
                        className="w-full p-3 text-right flex items-center gap-3 hover:bg-sunken border-b border-line/40 last:border-0 transition-colors"
                      >
                        <EmployeeAvatar
                          name={cus.first_name}
                          size="xs"
                          imageUrl={undefined}
                          role={undefined}
                          className={undefined}
                        />
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs font-bold text-content truncate">
                            {cus.first_name} {cus.last_name}
                          </span>
                          <span className="text-label-sm font-bold text-content-secondary dir-ltr">
                            {cus.phone}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Customer Found State */}
              <AnimatePresence>
                {customerMode === "found" && foundCustomer && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="p-4 rounded-2xl bg-gradient-to-br from-success/10 to-accent/5 border border-success-line flex items-center gap-4 shadow-sm relative overflow-hidden"
                  >
                    <EmployeeAvatar
                      name={foundCustomer.first_name || foundCustomer.name}
                      size="md"
                      className="ring-2 ring-success/30 shrink-0"
                      imageUrl={undefined}
                      role={undefined}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <p className="text-label-sm font-bold text-success">
                          {t("form.registeredCustomer")}
                        </p>
                        {foundCustomer.visit_count > 10 && (
                          <Badge className="bg-warning-bg text-warning border border-warning-line text-label-sm font-bold px-1.5 h-4">
                            VIP
                          </Badge>
                        )}
                      </div>
                      <h5 className="text-base font-bold text-content break-words">
                        {foundCustomer.first_name || foundCustomer.name}
                      </h5>
                      <p className="text-xs font-bold text-content-secondary flex items-center gap-1 dir-ltr justify-end">
                        <Phone size={11} /> {foundCustomer.phone}
                      </p>
                    </div>
                  </motion.div>
                )}

                {customerMode === "new" && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-4 rounded-2xl bg-accent/5 border-2 border-dashed border-accent/30 space-y-3"
                  >
                    <p className="text-xs font-bold text-accent flex items-center gap-2">
                      <Sparkles size={14} /> {t("form.newCustomer")}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input
                        placeholder={t("form.firstNamePlaceholder")}
                        className="h-11 rounded-xl bg-raised border-line font-bold text-xs"
                        value={formData.customerName}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            customerName: e.target.value,
                          })
                        }
                      />
                      <Input
                        placeholder={t("form.lastNamePlaceholder")}
                        className="h-11 rounded-xl bg-raised border-line font-bold text-xs"
                        value={formData.customerLastName}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            customerLastName: e.target.value,
                          })
                        }
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {duplicateBooking && (
                <div className="p-3.5 rounded-xl bg-warning-bg border border-warning-line text-warning flex items-start gap-2.5 text-xs font-bold">
                  <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">{duplicateBooking.message}</p>
                  </div>
                </div>
              )}
            </div>

            {/* Date & Time Selection */}
            <div className="space-y-4 pt-4 border-t border-line/40">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-content-secondary uppercase">
                    {t("form.dateLabel")}
                  </label>
                  <Input
                    type="date"
                    min={TODAY}
                    className="h-11 rounded-xl bg-sunken border-line font-bold text-xs px-3"
                    value={formData.appointmentDate}
                    onChange={(e) => {
                      const newDate = e.target.value;
                      setFormData({ ...formData, appointmentDate: newDate });
                      checkConflict(
                        formData.employeeId,
                        newDate,
                        formData.appointmentTime,
                      );
                      checkCustomerDuplicate(
                        formData.customerId,
                        newDate,
                        editingBooking?.id,
                      );
                      fetchAvailableSlots(formData.employeeId, newDate);
                    }}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-bold text-content-secondary uppercase">
                      {t("form.timeLabel")}
                    </label>
                    {formData.appointmentTime && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const [h, m] = formData.appointmentTime
                              .split(":")
                              .map(Number);
                            const d = new Date();
                            d.setHours(h, m - 15);
                            const newTime = d.toTimeString().slice(0, 5);
                            setFormData({
                              ...formData,
                              appointmentTime: newTime,
                            });
                            checkConflict(
                              formData.employeeId,
                              formData.appointmentDate,
                              newTime,
                            );
                          }}
                          className="h-6 px-2 rounded-md bg-sunken text-content hover:text-accent text-label-sm font-bold border border-line"
                        >
                          {t("form.minus15")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const [h, m] = formData.appointmentTime
                              .split(":")
                              .map(Number);
                            const d = new Date();
                            d.setHours(h, m + 15);
                            const newTime = d.toTimeString().slice(0, 5);
                            setFormData({
                              ...formData,
                              appointmentTime: newTime,
                            });
                            checkConflict(
                              formData.employeeId,
                              formData.appointmentDate,
                              newTime,
                            );
                          }}
                          className="h-6 px-2 rounded-md bg-sunken text-content hover:text-accent text-label-sm font-bold border border-line"
                        >
                          {t("form.plus15")}
                        </button>
                      </div>
                    )}
                  </div>

                  {slotsError && (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-danger-bg border border-danger-line text-label-sm font-bold text-danger">
                      {slotsError}
                    </div>
                  )}

                  {availableSlots.length > 0 ? (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-40 overflow-y-auto custom-scrollbar p-1 border border-line/40 rounded-xl bg-sunken/30">
                      {availableSlots.map((slot: any) => {
                        const end = slotEndTime(slot.time);
                        return (
                        <button
                          key={slot.time}
                          onClick={() => {
                            setFormData({
                              ...formData,
                              appointmentTime: slot.time,
                            });
                            checkConflict(
                              formData.employeeId,
                              formData.appointmentDate,
                              slot.time,
                            );
                          }}
                          className={cn(
                            "p-2 rounded-lg text-xs font-bold border transition-all text-center dir-ltr",
                            formData.appointmentTime === slot.time
                              ? "bg-accent border-accent text-content-on-accent shadow-sm"
                              : slot.available
                                ? "bg-raised border-line text-content hover:border-accent"
                                : "bg-sunken text-content-secondary border-transparent opacity-40 cursor-not-allowed line-through decoration-rose-500/70",
                          )}
                          disabled={!slot.available}
                          title={
                            slot.available
                              ? t("form.pickSlot")
                              : t("form.slotTaken")
                          }
                          aria-label={
                            slot.available
                              ? t("form.pickSlotAria", { time: slot.time })
                              : t("form.slotTakenAria", { time: slot.time })
                          }
                        >
                          <div>{slot.time}</div>
                          {end && (
                            <div className="text-label-sm font-bold opacity-70">
                              {t("form.slotUntil", { time: end })}
                            </div>
                          )}
                        </button>
                        );
                      })}
                    </div>
                  ) : (
                    <Input
                      type="time"
                      className="h-11 rounded-xl bg-sunken border-line font-bold text-xs px-3"
                      value={formData.appointmentTime}
                      onChange={(e) => {
                        setFormData({
                          ...formData,
                          appointmentTime: e.target.value,
                        });
                        checkConflict(
                          formData.employeeId,
                          formData.appointmentDate,
                          e.target.value,
                        );
                      }}
                    />
                  )}
                </div>
              </div>

              {formData.appointmentTime && (
                <div className="p-3 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-between text-xs font-bold text-content">
                  <span className="flex items-center gap-1.5 text-accent font-bold">
                    <Clock size={14} /> {t("form.expectedEnd")}
                  </span>
                  <span className="font-bold text-accent dir-ltr">
                    {calculateEndTime() || t("form.calculating")}
                  </span>
                </div>
              )}

              {/* Barber Select */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-content-secondary uppercase">
                  {t("reschedule.barber")}
                </label>
                <Select
                  value={formData.employeeId}
                  onValueChange={(v: string) => {
                    setFormData({ ...formData, employeeId: v });
                    checkConflict(
                      v,
                      formData.appointmentDate,
                      formData.appointmentTime,
                    );
                    fetchAvailableSlots(v, formData.appointmentDate);
                  }}
                >
                  <SelectTrigger
                    className={cn(
                      "h-12 rounded-xl bg-sunken border-line font-bold text-xs",
                      conflictMsg &&
                        "border-danger-line bg-danger",
                    )}
                  >
                    <SelectValue placeholder={t("reschedule.barberPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl border-line shadow-premium">
                    {employees.map((e: any) => (
                      <SelectItem
                        key={e.id}
                        value={String(e.id)}
                        className="font-bold text-xs py-2.5"
                      >
                        {e.display_name || e.full_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {conflictMsg && (
                  <p className="text-xs font-bold text-danger flex items-center gap-2 bg-danger-bg p-2.5 rounded-xl border border-danger-line">
                    <AlertTriangle size={14} /> {conflictMsg}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Service Selection & Notes */}
          <div className="space-y-6">
            <div className="space-y-3">
              <label className="text-xs font-bold text-content-secondary block">
                {t("form.servicesLabel")}
              </label>

              {/* Category Tabs */}
              <Tabs
                value={selectedServiceCategory}
                onValueChange={setSelectedServiceCategory}
                className="w-full"
              >
                <TabsList className="bg-sunken p-1 rounded-xl flex overflow-x-auto no-scrollbar gap-1 mb-3 h-auto border border-line">
                  <TabsTrigger
                    value="all"
                    className="rounded-lg px-3 py-1.5 text-xs font-bold data-[state=active]:bg-raised data-[state=active]:text-accent"
                  >
                    {t("chips.all")}
                  </TabsTrigger>
                  {categories.map((c: any) => (
                    <TabsTrigger
                      key={c.id}
                      value={String(c.id)}
                      className="rounded-lg px-3 py-1.5 text-xs font-bold data-[state=active]:bg-raised"
                    >
                      {c.name_ar || c.name}
                    </TabsTrigger>
                  ))}
                </TabsList>

                {/* Services Grid */}
                <div className="bg-sunken/40 rounded-2xl border border-line p-4 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto custom-scrollbar p-1">
                    {(groupedServices[selectedServiceCategory] || []).map(
                      (s: any) => {
                        const active = formData.services.some(
                          (item: any) => item.serviceId === s.id,
                        );
                        return (
                          <button
                            key={s.id}
                            onClick={() => {
                              if (active)
                                setFormData({
                                  ...formData,
                                  services: formData.services.filter(
                                    (i: any) => i.serviceId !== s.id,
                                  ),
                                });
                              else
                                setFormData({
                                  ...formData,
                                  services: [
                                    ...formData.services,
                                    { serviceId: s.id, quantity: 1 },
                                  ],
                                });
                            }}
                            className={cn(
                              "p-3 rounded-xl text-xs font-bold border transition-all text-right flex items-center justify-between gap-2",
                              active
                                ? "bg-accent border-accent text-content-on-accent shadow-md"
                                : "bg-raised border-line/60 text-content hover:border-accent/50",
                            )}
                          >
                            <span className="break-words min-w-0">
                              {s.name_ar || s.name}
                            </span>
                            <span
                              className={cn(
                                "text-xs font-bold shrink-0",
                                active ? "text-content-on-accent" : "text-accent",
                              )}
                            >
                              {formatCurrency(s.price)}
                            </span>
                          </button>
                        );
                      },
                    )}
                  </div>

                  {/* Cost Summary Box */}
                  <div className="pt-3 border-t border-line/40 flex justify-between items-center">
                    <div>
                      <p className="text-label-sm font-bold text-content-secondary uppercase">
                        {t("form.expectedAmount")}
                      </p>
                      <p className="text-2xl font-bold text-accent tabular-nums">
                        {formatCurrency(formData.services.reduce((sum: number, item: any) => {
                          const s = services.find(
                            (srv: any) => srv.id === item.serviceId,
                          );
                          return sum + Number(s?.price || 0);
                        }, 0))}
                      </p>
                    </div>
                    <div className="h-10 w-10 rounded-xl bg-accent/10 flex items-center justify-center text-accent">
                      <ShoppingCart size={20} />
                    </div>
                  </div>
                </div>
              </Tabs>
            </div>

            {/* Special Notes */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-content-secondary block">
                {t("form.notesLabel")}
              </label>
              <textarea
                placeholder={t("form.notesPlaceholder")}
                className="w-full h-20 rounded-xl bg-sunken border border-line p-3 font-bold text-xs focus:bg-raised focus:border-accent outline-none resize-none transition-all"
                value={formData.notes}
                onChange={(e) =>
                  setFormData({ ...formData, notes: e.target.value })
                }
              />
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <DialogFooter className="p-4 sm:p-6 bg-sunken/40 border-t border-line/50 flex flex-row items-center justify-between gap-3 shrink-0">
          <Button
            variant="secondary"
            onClick={() => onOpenChange(false)}
            className="rounded-xl font-bold px-6 h-11 text-xs"
          >
            {t("form.cancel")}
          </Button>
          <Button
            onClick={onSave}
            loading={saving}
            disabled={
              conflictMsg !== "" ||
              customerMode === "search" ||
              (customerMode === "new" &&
                (!formData.customerName ||
                  String(formData.customerPhone || "").length < 8))
            }
            className="rounded-xl font-bold px-8 h-11 shadow-accent text-xs flex items-center gap-2"
          >
            <Save size={16} />
            <span>
              {editingBooking
                ? t("form.saveEdit")
                : t("form.confirmCreate")}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
