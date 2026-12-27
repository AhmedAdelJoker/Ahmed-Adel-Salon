import { useId, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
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
import {
  useAppointmentTemplates,
  useReplaceAppointmentTemplates,
} from "@/hooks/useAppointments";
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
    repeatFrequency,
    setRepeatFrequency,
    repeatCount,
    setRepeatCount,
  } = useBookings();
  const { t } = useTranslation("bookings");
  const reduceMotion = useReducedMotion();
  const formId = useId();
  const { data: templateList } = useAppointmentTemplates();
  const templates = templateList?.items ?? [];
  const templateVersion = templateList?.version;
  const replaceTemplates = useReplaceAppointmentTemplates();
  const [templateId, setTemplateId] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);

  const applyTemplate = (id: string) => {
    setTemplateId(id);
    const template = templates.find((item) => item.id === id);
    if (!template) return;
    const validIds = template.service_ids.filter((sid) =>
      (services || []).some((s: any) => s.id === sid),
    );
    setFormData({
      ...formData,
      services: validIds.map((sid) => ({ serviceId: sid, quantity: 1 })),
    });
  };

  const templateError = (error: unknown) => {
    const code = (error as { code?: string } | null)?.code;
    toast.error(
      code === "TEMPLATE_VERSION_CONFLICT"
        ? t("form.templateVersionConflict")
        : t("form.templateSaveFailed"),
    );
  };

  const saveTemplate = async () => {
    const name = templateName.trim();
    if (!name || formData.services.length === 0) return;
    const id = `t-${Date.now()}`;
    try {
      await replaceTemplates.mutateAsync({
        items: [
          ...templates,
          {
            id,
            name,
            service_ids: formData.services.map((item: any) => item.serviceId),
          },
        ],
        version: templateVersion,
      });
      setTemplateId(id);
      setTemplateName("");
      setSaveTemplateOpen(false);
      toast.success(t("form.templateSaved"));
    } catch (error) {
      templateError(error);
    }
  };

  const deleteTemplate = async () => {
    if (!templateId) return;
    try {
      await replaceTemplates.mutateAsync({
        items: templates.filter((item) => item.id !== templateId),
        version: templateVersion,
      });
      setTemplateId("");
      toast.success(t("form.templateDeleted"));
    } catch (error) {
      templateError(error);
    }
  };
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
              <label
                htmlFor={`${formId}-phone`}
                className="text-xs font-bold text-content-secondary block"
              >
                {t("form.phoneLabel")}
              </label>
              <div className="relative w-full">
                <Input
                  id={`${formId}-phone`}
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
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
                    transition={reduceMotion ? { duration: 0 } : undefined}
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
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={reduceMotion ? { duration: 0 } : undefined}
                    className="p-4 rounded-2xl bg-accent/5 border-2 border-dashed border-accent/30 space-y-3"
                  >
                    <p className="text-xs font-bold text-accent flex items-center gap-2">
                      <Sparkles size={14} /> {t("form.newCustomer")}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input
                        aria-label={t("form.firstNamePlaceholder")}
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
                        aria-label={t("form.lastNamePlaceholder")}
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
                  <label
                    htmlFor={`${formId}-date`}
                    className="text-xs font-bold text-content-secondary uppercase"
                  >
                    {t("form.dateLabel")}
                  </label>
                  <Input
                    id={`${formId}-date`}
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
                    <span
                      id={`${formId}-time-label`}
                      className="text-xs font-bold text-content-secondary uppercase"
                    >
                      {t("form.timeLabel")}
                    </span>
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
                    <div
                      role="group"
                      aria-labelledby={`${formId}-time-label`}
                      className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-40 overflow-y-auto custom-scrollbar p-1 border border-line/40 rounded-xl bg-sunken/30"
                    >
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
                      aria-labelledby={`${formId}-time-label`}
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

              {/* Saved service bundles (shared across staff) */}
              {!editingBooking && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-content-secondary uppercase">
                      {t("form.templateLabel")}
                    </label>
                    <div className="flex items-center gap-2">
                      {templateId && (
                        <button
                          type="button"
                          onClick={deleteTemplate}
                          className="text-label-sm font-bold text-danger hover:underline"
                        >
                          {t("form.templateDelete")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSaveTemplateOpen((v) => !v)}
                        className="text-label-sm font-bold text-accent hover:underline"
                      >
                        {t("form.templateSave")}
                      </button>
                    </div>
                  </div>
                  <Select value={templateId} onValueChange={applyTemplate}>
                    <SelectTrigger
                      aria-label={t("form.templateLabel")}
                      className="h-10 rounded-xl bg-sunken border-line font-bold text-xs"
                    >
                      <SelectValue placeholder={t("form.templatePlaceholder")} />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl border-line shadow-premium">
                      {templates.length === 0 ? (
                        <div className="px-3 py-2 text-xs font-bold text-content-secondary">
                          {t("form.templateEmpty")}
                        </div>
                      ) : (
                        templates.map((template) => (
                          <SelectItem
                            key={template.id}
                            value={template.id}
                            className="font-bold text-xs py-2.5"
                          >
                            {template.name}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                  {saveTemplateOpen && (
                    <div className="flex gap-2">
                      <Input
                        value={templateName}
                        aria-label={t("form.templateNamePlaceholder")}
                        onChange={(e) => setTemplateName(e.target.value)}
                        placeholder={t("form.templateNamePlaceholder")}
                        className="h-10 rounded-xl bg-sunken border-line font-bold text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={saveTemplate}
                        loading={replaceTemplates.isPending}
                        disabled={
                          !templateName.trim() ||
                          formData.services.length === 0
                        }
                        className="h-10 rounded-xl text-xs font-bold"
                      >
                        {t("form.templateConfirm")}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* Recurrence: occurrences are independent appointments. */}
              {!editingBooking && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-content-secondary uppercase">
                      {t("form.repeatLabel")}
                    </label>
                    <Select
                      value={repeatFrequency}
                      onValueChange={setRepeatFrequency}
                    >
                      <SelectTrigger
                        aria-label={t("form.repeatLabel")}
                        className="h-11 rounded-xl bg-sunken border-line font-bold text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl border-line shadow-premium">
                        {["none", "weekly", "biweekly", "monthly"].map((id) => (
                          <SelectItem
                            key={id}
                            value={id}
                            className="font-bold text-xs py-2.5"
                          >
                            {t(`form.repeat.${id}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {repeatFrequency !== "none" && (
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-content-secondary uppercase">
                        {t("form.repeatCountLabel")}
                      </label>
                      <Input
                        type="number"
                        min={2}
                        max={12}
                        aria-label={t("form.repeatCountLabel")}
                        className="h-11 rounded-xl bg-sunken border-line font-bold text-xs px-3"
                        value={repeatCount}
                        onChange={(e) =>
                          setRepeatCount(
                            Math.max(
                              2,
                              Math.min(12, Number(e.target.value) || 2),
                            ),
                          )
                        }
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Barber Select */}
              <div className="space-y-2">
                <label
                  htmlFor={`${formId}-barber`}
                  className="text-xs font-bold text-content-secondary uppercase"
                >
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
                    id={`${formId}-barber`}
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
                <TabsList
                  aria-label={t("form.servicesLabel")}
                  className="bg-sunken p-1 rounded-xl flex overflow-x-auto no-scrollbar gap-1 mb-3 h-auto border border-line"
                >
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
              <label
                htmlFor={`${formId}-notes`}
                className="text-xs font-bold text-content-secondary block"
              >
                {t("form.notesLabel")}
              </label>
              <textarea
                id={`${formId}-notes`}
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
