import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";

import api from "@/services/api";

export type ScheduleFrequency = "daily" | "weekly" | "monthly";
export type ScheduleChannel = "notification" | "whatsapp" | "both";

export interface ReportSchedule {
  id: number;
  name: string;
  frequency: ScheduleFrequency;
  channel: ScheduleChannel;
  targetPhone: string | null;
  isActive: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastStatus: string;
  lastSummary: string | null;
}

export interface SchedulePayload {
  name: string;
  frequency: ScheduleFrequency;
  channel: ScheduleChannel;
  targetPhone: string | null;
  isActive: boolean;
}

type AnyRecord = Record<string, unknown>;

function mapSchedule(row: AnyRecord): ReportSchedule {
  return {
    id: Number(row.id),
    name: String(row.name ?? ""),
    frequency: (row.frequency as ScheduleFrequency) ?? "daily",
    channel: (row.channel as ScheduleChannel) ?? "notification",
    targetPhone: (row.target_phone as string | null) ?? null,
    isActive: Boolean(row.is_active),
    lastRunAt: (row.last_run_at as string | null) ?? null,
    nextRunAt: (row.next_run_at as string | null) ?? null,
    lastStatus: String(row.last_status ?? "never"),
    lastSummary: (row.last_summary as string | null) ?? null,
  };
}

function toApi(payload: SchedulePayload) {
  return {
    name: payload.name,
    frequency: payload.frequency,
    channel: payload.channel,
    target_phone: payload.channel === "notification" ? null : payload.targetPhone || null,
    is_active: payload.isActive,
  };
}

const QUERY_KEY = ["report-schedules"] as const;

/**
 * Scheduled-report delivery, wired to the page from day one.
 *
 * The backend engine (APScheduler + PDF generation + notification/WhatsApp
 * channels) already existed with zero UI; this hook is its only client.
 */
export function useReportSchedules() {
  const { t } = useTranslation("owner");
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await api.get("/report-schedules");
      const rows = Array.isArray(res.data) ? (res.data as AnyRecord[]) : [];
      return rows.map(mapSchedule);
    },
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  const createMutation = useMutation({
    mutationFn: async (payload: SchedulePayload) => {
      const res = await api.post("/report-schedules", toApi(payload));
      return mapSchedule(res.data as AnyRecord);
    },
    onSuccess: () => {
      toast.success(t("opRep.schedules.saved"));
      void invalidate();
    },
    onError: () => toast.error(t("opRep.schedules.saveError")),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: number; payload: Partial<SchedulePayload> }) => {
      const res = await api.put(`/report-schedules/${id}`, {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.frequency !== undefined ? { frequency: payload.frequency } : {}),
        ...(payload.channel !== undefined ? { channel: payload.channel } : {}),
        ...(payload.targetPhone !== undefined
          ? { target_phone: payload.targetPhone || null }
          : {}),
        ...(payload.isActive !== undefined ? { is_active: payload.isActive } : {}),
      });
      return mapSchedule(res.data as AnyRecord);
    },
    onSuccess: () => {
      toast.success(t("opRep.schedules.saved"));
      void invalidate();
    },
    onError: () => toast.error(t("opRep.schedules.saveError")),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/report-schedules/${id}`);
    },
    onSuccess: () => {
      toast.success(t("opRep.schedules.deleted"));
      void invalidate();
    },
    onError: () => toast.error(t("opRep.schedules.saveError")),
  });

  const runNowMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await api.post(`/report-schedules/${id}/run-now`);
      return res.data as AnyRecord;
    },
    onSuccess: () => {
      toast.success(t("opRep.schedules.ranOk"));
      void invalidate();
    },
    onError: () => toast.error(t("opRep.schedules.runError")),
  });

  return {
    schedules: query.data ?? [],
    loading: query.isLoading,
    createSchedule: (payload: SchedulePayload) => createMutation.mutateAsync(payload),
    updateSchedule: (id: number, payload: Partial<SchedulePayload>) =>
      updateMutation.mutateAsync({ id, payload }),
    deleteSchedule: (id: number) => deleteMutation.mutateAsync(id),
    runScheduleNow: (id: number) => runNowMutation.mutateAsync(id),
    saving:
      createMutation.isPending || updateMutation.isPending || deleteMutation.isPending,
    runningId: runNowMutation.isPending ? runNowMutation.variables : null,
  };
}
