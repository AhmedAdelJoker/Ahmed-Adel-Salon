import { useCallback, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import { adaptList } from "@/services/apiAdapter";
import {
  TODAY,
  emptyForm,
  bookingApiErrorMessage,
  readBookingDraft,
  writeBookingDraft,
  timeOnly,
} from "@/features/bookings";
import type { BookingRecord } from "@/features/bookings/types";
import type { useBookingUiState } from "@/features/bookings/hooks/useBookingUiState";
import type { useBookingActions } from "@/features/bookings/hooks/useBookingActions";
import { isRecoverableNetworkError } from "@/lib/offline/invoiceQueue";
import {
  buildOccurrenceDates,
  type RepeatFrequency,
} from "@/features/bookings/utils/recurrence";
import {
  enqueueOfflineAppointment,
  pendingOfflineAppointmentCount,
  type OfflineAppointmentMutation,
} from "@/lib/offline/appointmentQueue";
import { createRequestGate } from "@/features/bookings/utils/requestGate";

/**
 * Create/edit form logic: phone search + customer suggestions, slot and
 * conflict checks, draft persistence, save, and openCreate/openEdit.
 * Extracted verbatim from `useBookingsData`; state lives in
 * `useBookingUiState`.
 */
export function useBookingForm(deps: {
  services: BookingRecord[];
  ui: ReturnType<typeof useBookingUiState>;
  invalidateAppointments: () => void;
  canEditBooking: ReturnType<typeof useBookingActions>["canEditBooking"];
  userId: string | number | null;
}) {
  const { t } = useTranslation("bookings");
  const { services, invalidateAppointments, canEditBooking, userId } = deps;
  const {
    phoneInputRef,
    phoneTimerRef,
    isModalOpen,
    setIsModalOpen,
    editingBooking,
    setEditingBooking,
    setSaving,
    formData,
    setFormData,
    customerMode,
    setCustomerMode,
    foundCustomer,
    setFoundCustomer,
    setConflictMsg,
    setDuplicateBooking,
    duplicateBooking,
    conflictMsg,
    setAvailableSlots,
    setSlotsError,
    setCustomerSuggestions,
    repeatFrequency,
    repeatCount,
    setRepeatFrequency,
    setRepeatCount,
  } = deps.ui;

  // The phone prefix the latest search was started for: a slower response
  // for an older prefix must not overwrite newer suggestions.
  const lastPhoneQueryRef = useRef("");
  // Latest-only gates for the two advisory lookups: out-of-order responses
  // used to paint a stale conflict or slot list over the current form.
  const conflictGate = useRef(createRequestGate()).current;
  const slotsGate = useRef(createRequestGate()).current;

  useEffect(() => {
    return () => clearTimeout(phoneTimerRef.current);
  }, []);

  // Persist the create-form draft while the dialog is open (create mode
  // only — edit mode already has a booking to edit).
  useEffect(() => {
    if (!isModalOpen || editingBooking) return;
    writeBookingDraft({
      customerMode,
      foundCustomer,
      customerId: formData.customerId,
      customerName: formData.customerName,
      customerLastName: formData.customerLastName,
      customerPhone: formData.customerPhone,
      employeeId: formData.employeeId,
      appointmentTime: formData.appointmentTime,
      notes: formData.notes,
      services: formData.services,
      bookingSource: formData.bookingSource,
    });
  }, [
    isModalOpen,
    editingBooking,
    formData,
    customerMode,
    foundCustomer,
  ]);

  const checkConflict = useCallback(
    async (empId: string | number, date: string, time: string) => {
      if (!empId || !date || !time) return;

      let duration = 30;
      if (formData.services && formData.services.length > 0) {
        duration = formData.services.reduce((sum: number, item: any) => {
          const s = services.find((srv: any) => srv.id === item.serviceId);
          return sum + Number(s?.duration_minutes || 30) * item.quantity;
        }, 0);
      }

      const token = conflictGate.begin();
      try {
        const res = await api.get("/appointments/check-conflict", {
          params: {
            barber_id: empId,
            date,
            time,
            duration_minutes: duration,
            exclude_id: editingBooking?.id,
          },
        });
        if (!conflictGate.isCurrent(token)) return;
        if (res.data.has_conflict) setConflictMsg(res.data.message);
        else setConflictMsg("");
      } catch (e) {
        if (!conflictGate.isCurrent(token)) return;
        // A failed conflict check used to pass silently, so the booking was
        // saved with no double-booking warning at all.
        console.error(e);
        setConflictMsg(t("toasts.conflictCheckFailed"));
      }
    },
    [conflictGate, formData.services, services, editingBooking?.id, t],
  );

  const checkCustomerDuplicate = useCallback(
    async (customerId: string | number, date: string, excludeId = null) => {
      if (!customerId || !date) return;
      try {
        const res = await api.get("/appointments/check-customer-duplicate", {
          params: { customer_id: customerId, date, exclude_id: excludeId },
        });
        if (res.data.has_duplicate) {
          setDuplicateBooking(res.data);
        } else {
          setDuplicateBooking(null);
        }
      } catch (e) {
        // A failed duplicate check must not read as "no duplicate": the
        // cashier would save a second same-day booking unknowingly.
        console.error(e);
        setDuplicateBooking({ has_duplicate: true, message: t("toasts.duplicateCheckFailed") });
        toast.error(t("toasts.duplicateCheckFailed"));
      }
    },
    [],
  );

  const fetchAvailableSlots = useCallback(
    async (barberId: string | number, date: string) => {
      if (!barberId || !date) return;
      let duration = 30;
      if (formData.services && formData.services.length > 0) {
        duration = formData.services.reduce((sum: number, item: any) => {
          const s = services.find((srv: any) => srv.id === item.serviceId);
          return sum + Number(s?.duration_minutes || 30) * item.quantity;
        }, 0);
      }
      const token = slotsGate.begin();
      try {
        setSlotsError(null);
        const res = await api.get("/appointments/available-slots", {
          params: {
            barber_id: barberId,
            date,
            // The server sizes the gap by the service duration; omitting it
            // offered 30-minute slots for 90-minute bookings (APPT-15/16).
            duration_minutes: duration,
          },
        });
        if (!slotsGate.isCurrent(token)) return;
        setAvailableSlots(res.data);
      } catch (e) {
        if (!slotsGate.isCurrent(token)) return;
        // Previously the previous slot list was left in place, so a failed
        // refresh meant the barber could still pick a time that had just been
        // taken. Clear it and say so instead.
        console.error("Error fetching slots:", e);
        setAvailableSlots([]);
        setSlotsError(t("toasts.slotsLoadFailed"));
      }
    },
    [formData.services, services, slotsGate, t],
  );

  // Services change the booking duration, so the conflict banner and the
  // available slots computed for the old duration are stale: re-run both
  // (latest-only gates drop any older in-flight response).
  const servicesKey = useMemo(
    () =>
      (formData.services || [])
        .map((item: any) => `${item.serviceId}x${item.quantity ?? 1}`)
        .join("|"),
    [formData.services],
  );
  const lastServicesKeyRef = useRef(servicesKey);
  useEffect(() => {
    if (lastServicesKeyRef.current === servicesKey) return;
    lastServicesKeyRef.current = servicesKey;
    if (!isModalOpen) return;
    const barberId = formData.employeeId;
    const date = formData.appointmentDate;
    if (!barberId || !date) return;
    if (formData.appointmentTime) {
      void checkConflict(barberId, date, formData.appointmentTime);
    }
    void fetchAvailableSlots(barberId, date);
  }, [
    servicesKey,
    isModalOpen,
    formData.employeeId,
    formData.appointmentDate,
    formData.appointmentTime,
    checkConflict,
    fetchAvailableSlots,
  ]);

  const calculateEndTime = useCallback(() => {
    if (!formData.appointmentTime || formData.services.length === 0)
      return null;

    const [h, m] = formData.appointmentTime.split(":").map(Number);
    const start = new Date();
    start.setHours(h, m, 0);

    const totalDuration = formData.services.reduce((sum: number, item: any) => {
      const s = services.find((srv: any) => srv.id === item.serviceId);
      return sum + Number(s?.duration_minutes || 30) * item.quantity;
    }, 0);

    const end = new Date(start.getTime() + totalDuration * 60000);
    return end.toTimeString().slice(0, 5);
  }, [formData.appointmentTime, formData.services, services]);

  const handlePhoneSearch = useCallback(
    async (phone: string) => {
      const cleanPhone = String(phone || "").replace(/\D/g, "");
      if (cleanPhone.length < 8) {
        setCustomerSuggestions([]);
        return;
      }

      lastPhoneQueryRef.current = cleanPhone;
      try {
        const res = await api.get("/customers/search", {
          params: { phone: cleanPhone },
        });
        // Ignore a stale response: the cashier may have typed more digits
        // since this request left, and its results no longer describe the field.
        if (lastPhoneQueryRef.current !== cleanPhone) return;
        const results = adaptList(res);
        setCustomerSuggestions(results);
        if (results.length === 1) {
          const matched = results[0];
          selectSuggestedCustomer(matched);
        } else if (results.length === 0) {
          // Walk-ins are first-class: an unknown phone is a new customer,
          // not a dead end with a disabled save button.
          setCustomerMode("new");
        }
      } catch (err) {
        // Keep the failure visible instead of an empty suggestion list that
        // reads as "no such customer".
        console.error(err);
        setCustomerSuggestions([]);
        toast.error(t("toasts.customerSearchFailed"));
      }
    },
    [],
  );

  const onPhoneChange = useCallback(
    (value: string) => {
      // Egyptian mobile numbers are 11 digits; the cap is enforced here too so
      // a pasted longer value is trimmed even though maxLength guards typing.
      const val = String(value || "").replace(/\D/g, "").slice(0, 11);
      // Editing the phone invalidates a previous match: keeping its hidden
      // customerId would book the appointment against the wrong customer.
      const staleMatch =
        foundCustomer &&
        String(foundCustomer.phone || "").replace(/\D/g, "") !== val;
      setFormData((prev: any) => ({
        ...prev,
        customerPhone: val,
        ...(staleMatch
          ? { customerId: "", customerName: "", customerLastName: "" }
          : {}),
      }));
      if (staleMatch) {
        setFoundCustomer(null);
        setCustomerMode("search");
      }
      clearTimeout(phoneTimerRef.current);
      if (val.length < 8) {
        setCustomerSuggestions([]);
        return;
      }
      phoneTimerRef.current = setTimeout(() => {
        handlePhoneSearch(val);
      }, 350);
    },
    [handlePhoneSearch, foundCustomer],
  );

  const selectSuggestedCustomer = useCallback(
    (customer: any) => {
      setFoundCustomer(customer);
      const cId = customer.customer_id || customer.id || customer.customerId;
      setFormData((prev: any) => {
        const newState = {
          ...prev,
          customerId: String(cId),
          customerName: customer.first_name || customer.name,
          customerPhone: customer.phone,
        };
        checkCustomerDuplicate(cId, prev.appointmentDate, editingBooking?.id);
        return newState;
      });
      setCustomerMode("found");
      setCustomerSuggestions([]);
      toast.success(
        t("toasts.pickedCustomer", {
          name: customer.first_name || customer.name,
        }),
      );
    },
    [checkCustomerDuplicate, editingBooking?.id, t],
  );

  const handleSaveBooking = useCallback(async () => {
    if (customerMode === "search")
      return toast.error(t("toasts.phoneRequiredSearch"));
    if (customerMode === "new" && !formData.customerName)
      return toast.error(t("toasts.nameRequired"));
    if (
      customerMode === "new" &&
      String(formData.customerPhone || "").length < 8
    )
      return toast.error(t("toasts.phoneRequiredNew"));
    if (!formData.employeeId || formData.employeeId === "")
      return toast.error(t("toasts.barberRequired"));
    if (!formData.appointmentTime)
      return toast.error(t("toasts.timeRequired"));
    if (formData.services.length === 0)
      return toast.error(t("toasts.serviceRequired"));
    if (conflictMsg) return toast.error(conflictMsg);

    const today = new Date().toISOString().slice(0, 10);
    if (formData.appointmentDate < today)
      return toast.error(t("toasts.pastDateForbidden"));
    if (formData.appointmentDate === today) {
      const now = new Date();
      const [h, m] = formData.appointmentTime.split(":").map(Number);
      const apptTime = new Date();
      apptTime.setHours(h, m, 0);
      if (apptTime <= now) return toast.error(t("toasts.pastTimeForbidden"));
    }

    if (duplicateBooking)
      return toast.error(
        duplicateBooking.message || t("toasts.duplicateDefault"),
      );

    // Set once the appointment payload exists: if the network drops during
    // the appointment call itself (not the customer create above it, whose
    // id the payload needs), the exact mutation can be queued for replay.
    let queuedMutation: OfflineAppointmentMutation | null = null;
    try {
      setSaving(true);
      let customerId = formData.customerId;

      if (customerMode === "new") {
        const res = await api.post("/customers", {
          first_name: formData.customerName,
          last_name: formData.customerLastName || "",
          phone: formData.customerPhone,
        });
        customerId = res.data.customer_id || res.data.id;
      }

      const payload = {
        customer_id: Number(customerId),
        barber_id: Number(formData.employeeId),
        appointment_date: formData.appointmentDate,
        appointment_time: formData.appointmentTime,
        notes: formData.notes,
        booking_source: formData.bookingSource || "shop",
        services: formData.services.map((s: any) => ({
          service_id: s.serviceId,
          quantity: s.quantity,
        })),
        // Optimistic-lock expectation on edits: the version this form was
        // opened with. Creates carry no version (nothing read yet).
        ...(editingBooking ? { version: editingBooking.version } : {}),
      };

      queuedMutation = editingBooking
        ? { kind: "patch", url: `/appointments/${editingBooking.id}`, body: payload }
        : { kind: "create", payload };

      if (editingBooking) {
        await api.patch(`/appointments/${editingBooking.id}`, payload);
        toast.success(t("toasts.updated"));
      } else {
        // Recurring bookings are independent occurrences through the normal
        // create path: each one gets the same slot/conflict validation.
        const occurrenceDates = buildOccurrenceDates(
          formData.appointmentDate,
          repeatFrequency as RepeatFrequency,
          repeatCount,
        );
        const recurring = occurrenceDates.length > 1;
        let created = 0;
        let skipped = 0;
        for (let index = 0; index < occurrenceDates.length; index += 1) {
          const occPayload = {
            ...payload,
            appointment_date: occurrenceDates[index],
          };
          try {
            await api.post("/appointments", occPayload);
            created += 1;
          } catch (err) {
            if (isRecoverableNetworkError(err)) {
              // Offline mid-series: queue this and every remaining occurrence
              // with the exact payloads, then close like the single path.
              for (const restDate of occurrenceDates.slice(index)) {
                enqueueOfflineAppointment(
                  {
                    kind: "create",
                    payload: { ...payload, appointment_date: restDate },
                  },
                  userId,
                );
              }
              toast.success(
                t("toasts.queuedOffline", {
                  count: pendingOfflineAppointmentCount(userId),
                }),
              );
              writeBookingDraft(null);
              setIsModalOpen(false);
              return;
            }
            // A later conflict must not lose the occurrences already created;
            // the first one keeps the normal error/queue path.
            if (index === 0) throw err;
            skipped += 1;
          }
        }
        toast.success(
          recurring
            ? t("toasts.recurringCreated", { created, skipped })
            : t("toasts.created"),
        );
      }
      // The draft served its purpose; a fresh create starts truly fresh.
      writeBookingDraft(null);
      setIsModalOpen(false);
      invalidateAppointments();
    } catch (err) {
      if (
        (err as { code?: string } | null)?.code ===
        "APPOINTMENT_VERSION_CONFLICT"
      ) {
        // Someone else saved over this booking while the form was open.
        // Keep the form open (their edits are not lost; ours are not
        // applied) and refresh the board underneath.
        toast.error(t("toasts.versionConflict"));
        invalidateAppointments();
        return;
      }
      const queuedEntry =
        queuedMutation && isRecoverableNetworkError(err)
          ? enqueueOfflineAppointment(queuedMutation, userId)
          : null;
      if (queuedEntry) {
        toast.success(
          t("toasts.queuedOffline", {
            count: pendingOfflineAppointmentCount(userId),
          }),
        );
        writeBookingDraft(null);
        setIsModalOpen(false);
      } else {
        toast.error(
          bookingApiErrorMessage(err, t("toasts.saveFailed"), t("conflict.generic")),
        );
      }
    } finally {
      setSaving(false);
    }
  }, [
    customerMode,
    formData,
    conflictMsg,
    duplicateBooking,
    editingBooking,
    invalidateAppointments,
    t,
    userId,
    repeatFrequency,
    repeatCount,
  ]);

  const openCreate = useCallback(
    (preset?: { date?: string; barberId?: string | number; time?: string }) => {
    setEditingBooking(null);
    // Restore a previously saved create-draft so an accidental close never
    // loses a half-typed form. The date is always today (unless a slot
    // preset says otherwise); everything else (name, phone, expert, time,
    // services, notes) returns as it was.
    const draft = readBookingDraft();
    setFormData({
      ...emptyForm,
      ...(draft || {}),
      appointmentDate: preset?.date || TODAY,
      ...(preset?.barberId != null && preset.barberId !== ""
        ? { employeeId: String(preset.barberId) }
        : {}),
      ...(preset?.time ? { appointmentTime: preset.time } : {}),
    });
    if (draft) {
      setCustomerMode(draft.customerMode === "new" ? "new" : draft.foundCustomer ? "found" : "search");
      setFoundCustomer(draft.foundCustomer || null);
    } else {
      setCustomerMode("search");
      setFoundCustomer(null);
    }
    setConflictMsg("");
    setDuplicateBooking(null);
    setAvailableSlots([]);
    setCustomerSuggestions([]);
    setRepeatFrequency("none");
    setRepeatCount(4);
    setIsModalOpen(true);
    setTimeout(() => phoneInputRef.current?.focus(), 100);
  }, []);

  const openEdit = useCallback(
    (b: BookingRecord) => {
      if (!canEditBooking(b)) {
        toast.error(t("toasts.pastEditForbidden"));
        return;
      }
      setEditingBooking(b);
      setFormData({
        customerId: String(b.customer_id),
        customerName: b.customer_name || b.customerName,
        customerPhone: b.customer_phone || b.customerPhone,
        employeeId: String(b.barber_id),
        appointmentDate: b.appointment_date,
        appointmentTime: timeOnly(b.appointment_time),
        notes: b.notes || "",
        services: (b.services || []).map((s: any) => ({
          serviceId: s.service_id,
          quantity: s.quantity,
        })),
        bookingSource: b.booking_source || "shop",
      });
      setFoundCustomer({
        customer_id: b.customer_id,
        first_name: b.customer_name,
        phone: b.customer_phone,
        visit_count: b.visit_count,
      });
      setCustomerMode("found");
      setConflictMsg("");
      setDuplicateBooking(null);
      fetchAvailableSlots(b.barber_id, b.appointment_date);
      setIsModalOpen(true);
    },
    [canEditBooking, fetchAvailableSlots],
  );

  return {
    checkConflict,
    checkCustomerDuplicate,
    fetchAvailableSlots,
    calculateEndTime,
    handlePhoneSearch,
    onPhoneChange,
    selectSuggestedCustomer,
    handleSaveBooking,
    openCreate,
    openEdit,
  };
}
