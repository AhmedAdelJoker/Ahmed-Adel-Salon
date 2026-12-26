import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import { CalendarDays, Clock, FileText, Plus, ShieldAlert } from "lucide-react";
import { PageShell } from "@/components/shared/PageShell";
import { PageHeader } from "@/components/shared/PremiumUI";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import api from "@/services/api";
import { useAuth } from "@/context/AuthContext";
import { getApiErrorMessage } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import { parseServerStamp } from "@/lib/format/salonTime";
import { formatEmployeeMoney } from "@/features/hr/utils/helpers";

type LeaveRow = {
  id: number;
  type?: string;
  start_date?: string;
  end_date?: string;
  reason?: string | null;
  status?: string;
  created_at?: string;
};

type PenaltyRow = {
  id: number;
  date?: string;
  late_minutes?: number;
  reason?: string | null;
  penalty_amount?: number;
  is_excused?: boolean;
  source?: string;
};

/**
 * Barber self-service: my leave requests (create + track) and my penalties.
 * The backend already scopes both to the caller — leaves by employee, and
 * penalties since the self-scope landed — so this page is a window, not a
 * second permission system.
 */
export default function BarberRequests() {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const { user } = useAuth();
  const employeeId =
    (user as { barber_id?: number | string; employee_id?: number | string } | null)
      ?.barber_id ??
    (user as { barber_id?: number | string; employee_id?: number | string } | null)
      ?.employee_id;

  const [activeTab, setActiveTab] = useState("leaves");
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [penalties, setPenalties] = useState<PenaltyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    type: "vacation",
    start_date: "",
    end_date: "",
    reason: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    const [leavesResult, penaltiesResult] = await Promise.allSettled([
      api.get("/barber-presence/leaves"),
      api.get("/barber-presence/penalties", { params: { scope: "all", limit: 200 } }),
    ]);
    if (leavesResult.status === "fulfilled") {
      setLeaves(Array.isArray(leavesResult.value.data) ? leavesResult.value.data : []);
    }
    if (penaltiesResult.status === "fulfilled") {
      setPenalties(Array.isArray(penaltiesResult.value.data) ? penaltiesResult.value.data : []);
    }
    if (leavesResult.status === "rejected" && penaltiesResult.status === "rejected") {
      setLoadError(true);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activePenaltyTotal = useMemo(
    () =>
      penalties
        .filter((row) => !row.is_excused)
        .reduce((sum, row) => sum + Number(row.penalty_amount || 0), 0),
    [penalties],
  );

  const formatDate = (value?: string | null) => {
    if (!value) return "—";
    const parsed = parseServerStamp(value);
    return parsed ? parsed.toLocaleDateString(locale) : String(value);
  };

  const leaveStatus = (status?: string): { label: string; variant: "success" | "danger" | "warning" } => {
    if (status === "approved") return { label: t("barberSelf.statusApproved"), variant: "success" };
    if (status === "rejected") return { label: t("barberSelf.statusRejected"), variant: "danger" };
    return { label: t("barberSelf.statusPending"), variant: "warning" };
  };

  const submitLeave = async () => {
    if (!employeeId) {
      toast.error(t("barberSelf.noEmployeeRecord"));
      return;
    }
    if (!form.start_date || !form.end_date) {
      toast.error(t("barberSelf.completeFields"));
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/barber-presence/leaves", {
        employee_id: Number(employeeId),
        type: form.type,
        start_date: form.start_date,
        end_date: form.end_date,
        reason: form.reason.trim() || undefined,
      });
      toast.success(t("barberSelf.createSuccess"));
      setForm({ type: "vacation", start_date: "", end_date: "", reason: "" });
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("barberSelf.createFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageShell contained>
      <div className="space-y-5">
        <PageHeader
          title={t("barberSelf.title")}
          subtitle={t("barberSelf.subtitle")}
          badge={t("barberSelf.badge")}
          icon={FileText}
          actions={
            <Button
              variant="outline"
              className="h-11 rounded-xl"
              onClick={() => void load()}
              disabled={loading}
            >
              {t("barberSelf.retry")}
            </Button>
          }
        />

        {loadError ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-danger-line bg-danger-bg p-8 text-center">
            <p className="text-sm font-black text-danger">{t("barberSelf.loadFailed")}</p>
            <Button variant="outline" size="sm" className="rounded-xl" onClick={() => void load()}>
              {t("barberSelf.retry")}
            </Button>
          </div>
        ) : (
          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
            <TabsList className="h-12 w-full justify-start gap-1 rounded-2xl bg-sunken p-1 sm:w-auto">
              <TabsTrigger
                value="leaves"
                className="h-10 gap-2 rounded-xl px-4 text-sm font-bold data-[state=active]:bg-raised data-[state=active]:shadow-elev1"
              >
                <CalendarDays size={15} aria-hidden="true" />
                {t("barberSelf.leavesTab")}
              </TabsTrigger>
              <TabsTrigger
                value="penalties"
                className="h-10 gap-2 rounded-xl px-4 text-sm font-bold data-[state=active]:bg-raised data-[state=active]:shadow-elev1"
              >
                <ShieldAlert size={15} aria-hidden="true" />
                {t("barberSelf.penaltiesTab")}
              </TabsTrigger>
            </TabsList>

            {activeTab === "leaves" && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-line bg-raised p-5">
                  <h2 className="mb-4 flex items-center gap-2 text-sm font-black text-content">
                    <Plus size={15} className="text-accent" aria-hidden="true" />
                    {t("barberSelf.newLeave")}
                  </h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="leave-type" className="text-[11px] font-black uppercase tracking-wide text-content-secondary">
                        {t("attendance.leaveType")}
                      </label>
                      <Select
                        value={form.type}
                        onValueChange={(value) => setForm((prev) => ({ ...prev, type: value }))}
                      >
                        <SelectTrigger id="leave-type" className="h-11 rounded-xl">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="vacation">{t("attendance.vacation")}</SelectItem>
                          <SelectItem value="sick">{t("attendance.sick")}</SelectItem>
                          <SelectItem value="other">{t("attendance.other")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="leave-reason" className="text-[11px] font-black uppercase tracking-wide text-content-secondary">
                        {t("attendance.reason")}
                      </label>
                      <Input
                        id="leave-reason"
                        value={form.reason}
                        onChange={(e) => setForm((prev) => ({ ...prev, reason: e.target.value }))}
                        className="h-11 rounded-xl"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="leave-from" className="text-[11px] font-black uppercase tracking-wide text-content-secondary">
                        {t("attendance.from")}
                      </label>
                      <Input
                        id="leave-from"
                        type="date"
                        value={form.start_date}
                        onChange={(e) => setForm((prev) => ({ ...prev, start_date: e.target.value }))}
                        className="h-11 rounded-xl tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="leave-to" className="text-[11px] font-black uppercase tracking-wide text-content-secondary">
                        {t("attendance.to")}
                      </label>
                      <Input
                        id="leave-to"
                        type="date"
                        value={form.end_date}
                        min={form.start_date || undefined}
                        onChange={(e) => setForm((prev) => ({ ...prev, end_date: e.target.value }))}
                        className="h-11 rounded-xl tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="mt-4 flex justify-end">
                    <Button className="h-11 rounded-xl px-6" onClick={() => void submitLeave()} loading={submitting}>
                      {t("barberSelf.submitLeave")}
                    </Button>
                  </div>
                </div>

                <div className="overflow-hidden rounded-2xl border border-line bg-raised">
                  {loading ? (
                    <div className="space-y-2 p-4" role="status" aria-busy="true">
                      {[1, 2].map((row) => (
                        <div key={row} className="h-12 animate-pulse rounded-xl border border-line bg-sunken" />
                      ))}
                    </div>
                  ) : leaves.length === 0 ? (
                    <p className="px-5 py-14 text-center text-sm font-bold text-content-tertiary">
                      {t("barberSelf.emptyLeaves")}
                    </p>
                  ) : (
                    <ul className="divide-y divide-line-subtle">
                      {leaves.map((leave) => {
                        const status = leaveStatus(leave.status);
                        return (
                          <li key={leave.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-black text-content">
                                  {leave.type === "sick"
                                    ? t("attendance.sick")
                                    : leave.type === "other"
                                      ? t("attendance.other")
                                      : t("attendance.vacation")}
                                </span>
                                <Badge variant={status.variant}>{status.label}</Badge>
                              </div>
                              <p className="mt-0.5 text-xs font-bold tabular-nums text-content-secondary">
                                {formatDate(leave.start_date)} ← {formatDate(leave.end_date)}
                              </p>
                              {leave.reason && (
                                <p className="mt-0.5 truncate text-xs font-medium text-content-tertiary">{leave.reason}</p>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {activeTab === "penalties" && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-line bg-raised p-5">
                  <div className="text-[11px] font-black text-content-tertiary">
                    {t("barberSelf.totalActive")}
                  </div>
                  <div className="mt-1 text-2xl font-black tabular-nums text-content">
                    {formatEmployeeMoney(activePenaltyTotal, locale, i18n.resolvedLanguage || i18n.language)}
                  </div>
                </div>
                <div className="overflow-hidden rounded-2xl border border-line bg-raised">
                  {loading ? (
                    <div className="space-y-2 p-4" role="status" aria-busy="true">
                      {[1, 2].map((row) => (
                        <div key={row} className="h-12 animate-pulse rounded-xl border border-line bg-sunken" />
                      ))}
                    </div>
                  ) : penalties.length === 0 ? (
                    <p className="px-5 py-14 text-center text-sm font-bold text-content-tertiary">
                      {t("barberSelf.emptyPenalties")}
                    </p>
                  ) : (
                    <ul className="divide-y divide-line-subtle">
                      {penalties.map((penalty) => (
                        <li key={penalty.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-content-secondary">
                                <Clock size={12} aria-hidden="true" />
                                {formatDate(penalty.date)}
                              </span>
                              <Badge variant={penalty.is_excused ? "secondary" : "danger"}>
                                {penalty.is_excused ? t("attendance.waived") : t("attendance.applied")}
                              </Badge>
                              <Badge variant={penalty.source === "manual" ? "default" : "secondary"}>
                                {penalty.source === "manual"
                                  ? t("attendance.sourceManual")
                                  : t("attendance.sourceAuto")}
                              </Badge>
                            </div>
                            {penalty.reason && (
                              <p className="mt-1 truncate text-xs font-medium text-content-tertiary">{penalty.reason}</p>
                            )}
                          </div>
                          <span className="text-sm font-black tabular-nums text-content">
                            {formatEmployeeMoney(penalty.penalty_amount, locale, i18n.resolvedLanguage || i18n.language)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </Tabs>
        )}
      </div>
    </PageShell>
  );
}
