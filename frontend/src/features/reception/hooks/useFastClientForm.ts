/**
 * Fast-client (walk-in) form state: fields, debounced customer lookup by
 * phone, service selection totals, and submission. Extracted from the page
 * so ReceptionBoard only composes sections.
 */
import { useEffect, useMemo, useState } from "react";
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

export interface FastClientFormData {
  phone: string;
  firstName: string;
  serviceIds: number[];
  employeeId: string;
  notes: string;
  appointmentTime: string;
}

const EMPTY_FORM: FastClientFormData = {
  phone: "",
  firstName: "",
  serviceIds: [],
  employeeId: "none",
  notes: "",
  appointmentTime: "",
};

interface FoundCustomer {
  first_name?: string;
  visits_count?: number;
}

export function useFastClientForm(onCreated?: () => void) {
  const { t } = useTranslation("reception");
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState<FastClientFormData>(EMPTY_FORM);
  const [foundCustomer, setFoundCustomer] = useState<FoundCustomer | null>(null);
  const [isSearchingCustomer, setIsSearchingCustomer] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string>(() =>
    t("fast_client.category_all"),
  );

  const { data: services = [] } = useServices();
  const { data: categories = [] } = useServiceCategories();

  // Debounced lookup: once a full phone number is typed, surface the
  // archived customer (and prefill the name) if one exists.
  useEffect(() => {
    if ((data.phone ?? "").length < 10) {
      setFoundCustomer(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        setIsSearchingCustomer(true);
        const customer = (await searchCustomerByPhone(data.phone)) as FoundCustomer | null;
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
    return () => clearTimeout(timer);
  }, [data.phone, t]);

  const filteredServices = useMemo(() => {
    if (activeCategory === t("fast_client.category_all")) return services;
    return services.filter(
      (s: { category_name?: string; category_id?: number | string }) =>
        s.category_name === activeCategory ||
        String(s.category_id) === String(activeCategory),
    );
  }, [services, activeCategory, t]);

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
      const s = services.find(
        (srv: { id: number }) => srv.id === id,
      ) as { price?: number | string; duration_minutes?: number } | undefined;
      if (s) {
        price += Number(s.price ?? 0);
        duration += s.duration_minutes || 30;
      }
    }
    return { totalPrice: price, totalDuration: duration };
  }, [data.serviceIds, services]);

  const handleTimeChange = (time: string) => {
    setData((prev) => ({ ...prev, appointmentTime: time }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data.serviceIds.length) {
      toast.error(t("fast_client.validation_service"));
      return;
    }
    if (!data.phone?.trim() || !data.firstName?.trim()) {
      toast.error(t("fast_client.validation_phone_name"));
      return;
    }
    // Egyptian mobile: 01 followed by 0/1/2/5 and 8 more digits.
    if (!/^01[0125]\d{8}$/.test(data.phone.trim())) {
      toast.error(t("fast_client.validation_phone_invalid"));
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      await createFastWalkin({
        phone: data.phone.trim(),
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
    categories,
    filteredServices,
    toggleService,
    totalPrice,
    totalDuration,
    handleTimeChange,
    handleSubmit,
  };
}
