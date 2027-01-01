import { useEffect, useState, useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { dashboardService } from "@/services/dashboardService";
import { dashboardQueryKeys, LIVE_STALE_MS } from "@/lib/dashboardQueryKeys";
import { useAuth } from "@/context/AuthContext";
import { useSocket } from "@/context/SocketContext";
import { useSalon } from "@/context/SalonContext";
import { printThermalReceipt } from "@/lib/print/receipt";
import { toast } from "react-hot-toast";

export function useCashierDashboard() {
  const { t } = useTranslation("dashboards");
  const { user } = useAuth();
  const { settings } = useSalon();
  const socketContext = useSocket();
  const socket = socketContext?.socket ?? null;
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState("");

  const [viewInvoice, setViewInvoice] = useState<any>({ open: false, data: null });
  const [adjInvoice, setAdjInvoice] = useState<any>({ open: false, data: null });
  const [adjForm, setAdjForm] = useState<any>({
    type: "discount",
    reason: "",
    newValue: "",
  });
  const [submittingAdj, setSubmittingAdj] = useState(false);

  const summaryQuery = useQuery<any>({
    queryKey: dashboardQueryKeys.cashierSummary,
    queryFn: () => dashboardService.cashierSummary(),
    staleTime: LIVE_STALE_MS,
    refetchInterval: 30_000,
  });

  const invoicesQuery = useQuery<any[]>({
    queryKey: dashboardQueryKeys.todayInvoices,
    queryFn: async () => (await api.get("/invoices/today")).data || [],
    staleTime: LIVE_STALE_MS,
    refetchInterval: 30_000,
  });

  const loadData = useCallback(
    async (_isRefresh = false) => {
      await Promise.all([
        queryClient.refetchQueries({
          queryKey: dashboardQueryKeys.cashierSummary,
          exact: true,
        }),
        queryClient.refetchQueries({
          queryKey: dashboardQueryKeys.todayInvoices,
          exact: true,
        }),
      ]);
    },
    [queryClient],
  );

  useEffect(() => {
    if (!socket) return;
    const handleMessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        // NOTE: invoice_created is already handled by SocketContext -> queryKeys invalidation
        // Only handle events NOT covered by SocketContext
        if (
          msg.event === "appointment_ready_for_payment" ||
          msg.event === "appointment_status_changed"
        ) {
          void loadData(true);
        }
      } catch (err) {
        console.error("WS parse error:", err);
      }
    };
    socket.addEventListener("message", handleMessage);
    return () => socket.removeEventListener("message", handleMessage);
  }, [socket, loadData]);

  const summary = summaryQuery.data ?? null;
  const recentInvoices = invoicesQuery.data ?? [];
  const loading = summaryQuery.isLoading || invoicesQuery.isLoading;
  const refreshing =
    (summaryQuery.isFetching || invoicesQuery.isFetching) && !loading;
  // A failed poll keeps the previous numbers on screen (React Query retains
  // data on background-refetch errors); the banner is what tells the cashier
  // those numbers are stale rather than a quiet till. Boolean by design: the
  // message itself is localized by the page.
  const error = Boolean(summaryQuery.error || invoicesQuery.error);
  const lastRefresh = useMemo(
    () =>
      new Date(
        Math.max(summaryQuery.dataUpdatedAt, invoicesQuery.dataUpdatedAt) ||
          Date.now(),
      ),
    [summaryQuery.dataUpdatedAt, invoicesQuery.dataUpdatedAt],
  );

  const filteredTodayInvoices = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return recentInvoices;
    return recentInvoices.filter(
      (inv) =>
        (inv.invoice_no || "").toLowerCase().includes(term) ||
        (inv.customer_name || "").toLowerCase().includes(term) ||
        (inv.barber_name || "").toLowerCase().includes(term),
    );
  }, [recentInvoices, searchTerm]);

  const handleViewInvoice = (invoice) => {
    setViewInvoice({ open: true, data: invoice });
  };

  const handlePrintInvoice = async (invoice) => {
    try {
      await printThermalReceipt(invoice, settings);
      toast.success(t("cashier.toasts.printSent"));
    } catch (err) {
      console.error(err);
      toast.error(t("cashier.toasts.printFailed"));
    }
  };

  const handleRequestAdjustment = (invoice) => {
    setAdjInvoice({ open: true, data: invoice });
    setAdjForm({ type: "discount", reason: "", newValue: "" });
  };

  const submitAdjustment = async () => {
    if (!adjForm.reason) return toast.error(t("cashier.toasts.reasonRequired"));
    setSubmittingAdj(true);
    try {
      const payload = {
        request_type: adjForm.type,
        reason: adjForm.reason,
        notes: "",
        requested_values:
          adjForm.type === "void"
            ? {}  // void type ignores requested_values on server
            : { new_value: adjForm.newValue },
      };
      await api.post(
        `/invoices/${adjInvoice.data.id}/adjustment-requests`,
        payload,
      );
      toast.success(t("cashier.toasts.adjustmentSent"));
      setAdjInvoice({ open: false, data: null });
      void loadData();
    } catch (err: any) {
      // Pass through server error detail if available
      const detail = err?.response?.data?.detail ?? t("cashier.toasts.adjustmentFailed");
      toast.error(detail);
    } finally {
      setSubmittingAdj(false);
    }
  };

  return {
    user,
    summary,
    recentInvoices,
    filteredTodayInvoices,
    loading,
    refreshing,
    error,
    searchTerm,
    setSearchTerm,
    lastRefresh,
    viewInvoice,
    setViewInvoice,
    adjInvoice,
    setAdjInvoice,
    adjForm,
    setAdjForm,
    submittingAdj,
    loadData,
    handleViewInvoice,
    handlePrintInvoice,
    handleRequestAdjustment,
    submitAdjustment,
  };
}
