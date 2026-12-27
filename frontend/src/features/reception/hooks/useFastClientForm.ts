/**
 * Fast-client (walk-in) form state: fields, debounced customer lookup by
 * phone, service selection totals, and submission. Extracted from the page
 * so ReceptionBoard only composes sections.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  useServices,
  useServiceCategories,
  QUERY_KEYS,
} from "@/hooks/useAppointments";
import {
  createFastWalkin,
  searchCustomerByPhone,
} from "@/features/reception/api";
import {
  normalizeSalonPhone,
  salonPhoneError,
} from "@/features/reception/utils/phone";
import {
  ALL_SERVICES_CATEGORY,
  filterServicesByCategory,
  serviceCategoryChips,
} from "@/features/reception/utils/services";
import type {
  ServiceCategoryOption,
  ServiceOption,
} from "@/features/reception/types";

export interface FastClientFormData {
  phone: string;
  firstName: string;
  serviceIds: number[];
  employeeId: string;
  notes: string;
  appointmentTime: string;
}

export interface FoundCustomer {
  first_name?: string;
  visits_count?: number;
}

const EMPTY_FORM: FastClientFormData = {
  phone: "",
  firstName: "",
  serviceIds: [],
  employeeId: "none",
  notes: "",
  appointmentTime: "",
};

export function useFastClientForm(onCreated?: () => void) {
  const { t } = useTranslation("reception");
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState<FastClientFormData>(EMPTY_FORM);
  const [foundCustomer, setFoundCustomer] = useState<FoundCustomer | null>(null);
  const [isSearchingCustomer, setIsSearchingCustomer] = useState(false);
  // Stable sentinel + category ids: changing the interface language while the
  // dialog is open must not change what is selected (REC-14).
  const [activeCategory, setActiveCategory] = useState<string>(
    ALL_SERVICES_CATEGORY,
  );
  const savingRef = useRef(false);
  // The prefix the latest lookup was started for: a slower response for an
  // older prefix must not overwrite newer suggestions.
  const lastPhoneQueryRef = useRef("");

  const { data: services = [] } = useServices();
  const { data: categories = [] } = useServiceCategories();

  const typedServices = services as ServiceOption[];
  const typedCategories = categories as ServiceCategoryOption[];
  const categoryChips = useMemo(
    () =>
      serviceCategoryChips(
        typedCategories,
        t("fast_client.category_all"),
      ),
    [typedCategories, t],
  );

  // Debounced lookup: once a full phone number is typed, surface the
  // archived customer (and prefill the name) if one exists.
  useEffect(() => {
    const phone = normalizeSalonPhone(data.phone);
    if (phone.length < 8) {
      setFoundCustomer(null);
      return;
    }
    const timer = setTimeout(async () => {
      lastPhoneQueryRef.current = phone;
      try {
        setIsSearchingCustomer(true);
        const customer = (await searchCustomerByPhone(phone)) as FoundCustomer | null;
        if (lastPhoneQueryRef.current !== phone) return;
        if (customer?.first_name) {
          setFoundCustomer(customer);
          setData((prev) => ({
            ...prev,
            firstName: customer.first_name ?? prev.firstName,
          }));
          toast.success(
            t("fast_client.customer_found", { name: customer.first_name }),
            { icon: "👋" },
          );
        } else {
          setFoundCustomer(null);
        }
      } catch {
        setFoundCustomer(null);
      } finally {
        setIsSearchingCustomer(false);
      }
    }, 700);
    return () => {
      clearTimeout(timer);
      lastPhoneQueryRef.current = "";
    };
  }, [data.phone, t]);

  const filteredServices = useMemo(
    () =>
      filterServicesByCategory(
        typedServices,
        activeCategory,
        typedCategories,
      ),
    [typedServices, activeCategory, typedCategories],
  );

  const toggleService = (serviceId: number) => {
    setData((prev) => ({
      ...prev,
      serviceIds: prev.serviceIds.includes(serviceId)
        ? prev.serviceIds.filter((id) => id !== serviceId)
        : [...prev.serviceIds, serviceId],
    }));
  };

  const { totalPrice, totalDuration } = useMemo(() => {
    let price = 0;
    let duration = 0;
    for (const id of data.serviceIds) {
      const s = typedServices.find((srv) => srv.id === id);
      if (s) {
        price += Number(s.price ?? 0);
        duration += s.duration_minutes || 30;
      }
    }
    return { totalPrice: price, totalDuration: duration };
  }, [data.serviceIds, typedServices]);

  const handleTimeChange = (time: string) => {
    setData((prev) => ({ ...prev, appointmentTime: time }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    if (!data.serviceIds.length) {
      toast.error(t("fast_client.validation_service"));
      return;
    }
    if (!data.phone?.trim() || !data.firstName?.trim()) {
      toast.error(t("fast_client.validation_phone_name"));
      return;
    }
    const phone = normalizeSalonPhone(data.phone);
    if (salonPhoneError(data.phone)) {
      toast.error(t("fast_client.validation_phone_invalid"));
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      await createFastWalkin({
        phone,
        first_name: data.firstName.trim(),
        service_ids: data.serviceIds.map((id) => Number(id)),
        employee_id:
          data.employeeId === "none" || !data.employeeId
            ? null
            : Number(data.employeeId),
        notes: data.notes?.trim() || null,
        booking_source: "shop",
        appointment_time: data.appointmentTime || undefined,
      });
      toast.success(t("fast_client.success"));
      setOpen(false);
      setData(EMPTY_FORM);
      setFoundCustomer(null);
      setActiveCategory(ALL_SERVICES_CATEGORY);
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.appointments });
      onCreated?.();
    } catch (error) {
      const apiErr = error as {
        response?: { status?: number; data?: { detail?: unknown } };
      };
      if (apiErr?.response?.status === 409) {
        toast.error(t("fast_client.error_barber_busy"));
      } else {
        toast.error(
          (apiErr?.response?.data?.detail as string) || t("fast_client.error"),
        );
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return {
    open,
    setOpen,
    saving,
    data,
    setData,
    foundCustomer,
    isSearchingCustomer,
    activeCategory,
    setActiveCategory,
    categoryChips,
    categories: typedCategories,
    filteredServices,
    toggleService,
    totalPrice,
    totalDuration,
    handleTimeChange,
    handleSubmit,
  };
}
