import { useRef, useState } from "react";
import { emptyForm } from "@/features/bookings";
import type { BookingRecord } from "@/features/bookings/types";

/**
 * All dialog/form/UI state for the bookings surface, in one holder hook.
 * `useBookingActions` and `useBookingForm` receive this object;
 * `useBookingsData` composes everything and re-exposes the same flat shape
 * the page and dialog components already consume.
 */
export function useBookingUiState() {
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const phoneTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const [bookingToCancel, setBookingToCancel] = useState<BookingRecord | null>(null);
  const [cancellationReason, setCancellationReason] = useState("");
  const [editingBooking, setEditingBooking] = useState<BookingRecord | null>(null);
  const [detailBooking, setDetailBooking] = useState<BookingRecord | null>(null);
  const [selectedBookingIds, setSelectedBookingIds] = useState<number[]>([]);
  const toggleBookingSelected = (id: number) =>
    setSelectedBookingIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  const clearBookingSelection = () => setSelectedBookingIds([]);
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [duplicateBooking, setDuplicateBooking] = useState<any>(null);
  const [viewMode, setViewMode] = useState("grid");

  const [formData, setFormData] = useState<any>({ ...emptyForm });
  const [customerMode, setCustomerMode] = useState("search");
  const [foundCustomer, setFoundCustomer] = useState<any>(null);
  const [conflictMsg, setConflictMsg] = useState("");
  const [selectedServiceCategory, setSelectedServiceCategory] = useState("all");
  const [repeatFrequency, setRepeatFrequency] = useState("none");
  const [repeatCount, setRepeatCount] = useState(4);
  const [customerSuggestions, setCustomerSuggestions] = useState<any[]>([]);
  const [availableSlots, setAvailableSlots] = useState<any[]>([]);
  const [slotsError, setSlotsError] = useState<string | null>(null);

  return {
    phoneInputRef,
    searchInputRef,
    phoneTimerRef,
    isModalOpen,
    setIsModalOpen,
    isCancelDialogOpen,
    setIsCancelDialogOpen,
    bookingToCancel,
    setBookingToCancel,
    cancellationReason,
    setCancellationReason,
    editingBooking,
    setEditingBooking,
    detailBooking,
    setDetailBooking,
    selectedBookingIds,
    toggleBookingSelected,
    clearBookingSelection,
    saving,
    setSaving,
    actionLoading,
    setActionLoading,
    duplicateBooking,
    setDuplicateBooking,
    viewMode,
    setViewMode,
    formData,
    setFormData,
    customerMode,
    setCustomerMode,
    foundCustomer,
    setFoundCustomer,
    conflictMsg,
    setConflictMsg,
    selectedServiceCategory,
    setSelectedServiceCategory,
    repeatFrequency,
    setRepeatFrequency,
    repeatCount,
    setRepeatCount,
    customerSuggestions,
    setCustomerSuggestions,
    availableSlots,
    setAvailableSlots,
    slotsError,
    setSlotsError,
  };
}
