import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePOS, usePOSQueue } from "@/pages/cashier/POS/POSContext";
import { useSalon } from "@/context/SalonContext";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import {
  Zap,
  Wallet,
  Clock,
  CheckCircle2,
  Activity,
  LogOut,
  Printer,
  FileText,
  AlertCircle,
  User,
  RefreshCw,
} from "lucide-react";
import { formatCurrency, cn } from "@/lib/core/utils";
import { parseBackendStamp } from "@/lib/format/date";
import api from "@/services/api";
import { posShiftService } from "@/services/posShiftService";
import { managerApprovalService } from "@/services/managerApprovalService";
import { isOpenShiftStatus } from "@/features/pos/utils";
import { useShiftStats } from "@/features/pos/hooks/useShiftStats";
import type { POSRecord, ShiftRecord } from "@/features/pos/types";
import { printShiftReport as printShiftReportUtil } from "@/features/pos/shiftReport";
import { toast } from "react-hot-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { currencyLabel } from "@/lib/core/currency";
import { useIntlLocale } from "@/hooks/useAppLocale";

const ShiftSidebar = () => {
  const { t } = useTranslation("pos");
  const locale = useIntlLocale();
  const {
    currentShift,
    fetchShift,
    isShopOpen,
    businessSettings,
  } = usePOS();
  const { readyAppointments } = usePOSQueue();
  const { drawerBalance, valutBalance, vaultCashBalance, refreshBalance } = useSalon();
  const { user } = useAuth();
  // Supervisors may open the shift outside official hours with a documented
  // reason (the server enforces the same list in POST /pos-shifts/open) and
  // may close the salon's shift even when it belongs to another operator.
  const SUPERVISORY_ROLES = ["manager", "owner", "admin"];
  const normalizedRole = String(user?.role || "").trim().toLowerCase();
  const canOverrideHours = SUPERVISORY_ROLES.includes(normalizedRole);
  const isOwnShift =
    !currentShift?.user_id ||
    String(currentShift.user_id) === String(user?.id ?? user?.user_id ?? "");
  // A manager/owner/admin closing their own shift is trusted with the figure:
  // the server only asks a cashier for a co-signature.
  const needsManagerCoSignature = !SUPERVISORY_ROLES.includes(normalizedRole);

  const [openingCash, setOpeningCash] = useState("0");
  const [overrideReason, setOverrideReason] = useState("");
  const [isOpeningShift, setIsOpeningShift] = useState(false);
  const [showCloseShift, setShowCloseShift] = useState(false);
  const [closingCash, setClosingCash] = useState("0");
  const [isClosingShift, setIsClosingShift] = useState(false);
  // High-variance close policy: the server asks for an explanatory note and,
  // for cashiers, a manager co-signature once the counted cash drifts beyond
  // financial_rules.maxCashDiscrepancyWithoutNote.
  const [closingNote, setClosingNote] = useState("");
  const [approverName, setApproverName] = useState("");
  const [approverPassword, setApproverPassword] = useState("");
  const [approvalToken, setApprovalToken] = useState("");
  const [needsApproval, setNeedsApproval] = useState(false);
  // Shift history (own closed shifts; supervisory roles see everyone's).
  const [showHistory, setShowHistory] = useState(false);
  const [historyShifts, setHistoryShifts] = useState<ShiftRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const manualCloseRef = React.useRef(false);

  // Live money-grade stats + lifecycle toasts (polling, auto-close warning).
  const { liveStats, fetchStats } = useShiftStats({
    currentShift,
    fetchShift,
    manualCloseRef,
  });

  // Refresh once when the close dialog opens so the cashier counts against a
  // figure that includes invoices issued in the last minute.
  React.useEffect(() => {
    if (showCloseShift) void fetchStats();
  }, [showCloseShift, fetchStats]);

  const hasOpenShift = isOpenShiftStatus(currentShift);
  // Outside official hours only a supervisor may try, and only with a reason.
  const canAttemptOpen = isShopOpen || canOverrideHours;
  const overrideReasonMissing = !isShopOpen && canOverrideHours && !overrideReason.trim();
  const openDisabled = !canAttemptOpen || overrideReasonMissing || isOpeningShift;

  const handleOpenShift = async () => {
    const outsideHours = !isShopOpen;
    if (outsideHours && !canOverrideHours) {
      toast.error(t("shift_sidebar.toasts.shop_closed"));
      return;
    }
    if (outsideHours && canOverrideHours && !overrideReason.trim()) {
      toast.error(
        t("shift_sidebar.override_reason_required", {
          defaultValue: "اذكر سبب فتح الوردية خارج ساعات العمل",
        }),
      );
      return;
    }
    try {
      setIsOpeningShift(true);
      // Req B4 salon-wide: can't open if ANY shift in the salon is already
      // open (not just my own). Backend enforces too; pre-check for a clean
      // message. (`hasOpenShift` only reflects the shift the API returned.)
      const allShifts = await posShiftService.list();
      const salonHasOpen = Array.isArray(allShifts) && allShifts.some(isOpenShiftStatus);
      if (salonHasOpen) {
        toast.error(t("shift_sidebar.toasts.open_failed"));
        return;
      }
      if (outsideHours) {
        // posShiftService.open() only forwards the cash amount; the override
        // fields are part of the endpoint contract, so they are posted here.
        await api.post("/pos-shifts/open", {
          opening_cash: Number(openingCash || 0),
          override_hours: true,
          override_reason: overrideReason.trim(),
        });
      } else {
        await posShiftService.open({ openingCash });
      }
      setOverrideReason("");
      manualCloseRef.current = false;
      await fetchShift();
      await refreshBalance();
      toast.success(t("shift_sidebar.toasts.open_success"));
    } catch (error) {
       
      const apiErr = error as { response?: { data?: { detail?: unknown } } };
      toast.error((apiErr.response?.data?.detail as string) || t("shift_sidebar.toasts.open_failed"));
    } finally {
      setIsOpeningShift(false);
    }
  };

  const handleCloseShift = async () => {
    try {
      setIsClosingShift(true);
      manualCloseRef.current = true;
      // Exchange the co-signer's credentials for a purpose-bound token
      // first; the close payload carries only the token.
      let approvalTokenValue = approvalToken;
      if (showCoSignature && !approvalTokenValue) {
        try {
          const approval = await managerApprovalService.issue(
            approverName,
            approverPassword,
            "shift_close",
          );
          approvalTokenValue = approval.approval_token;
          setApprovalToken(approvalTokenValue);
          setApproverPassword("");
        } catch {
          toast.error(t("approval.issue_failed"));
          return;
        }
      }
      const shiftId = currentShift?.id ?? currentShift?.shift_id;
      if (shiftId == null) {
        toast.error(t("shift_sidebar.toasts.close_failed"));
        return;
      }
      const response = await posShiftService.close(shiftId, {
        closingCash,
        closing_note: closingNote,
        approval_token: approvalTokenValue || null,
      });

      const closedData: POSRecord =
        (response as { data?: POSRecord } | null)?.data ??
        (response as POSRecord | null) ??
        {};
      await fetchShift();
      await refreshBalance();
      setShowCloseShift(false);
      setNeedsApproval(false);
      toast.success(t("shift_sidebar.toasts.close_success"));

      // Print enriched report
      printShiftReport(closedData);
    } catch (error) {
      console.error("Close shift error:", error);
      const err = error as {
        response?: { status?: number; data?: { detail?: unknown } };
      };
      const detail = err?.response?.data?.detail;
      const status = err?.response?.status;
      // The variance gate: over-limit drift from a cashier needs an
      // explanatory note and a manager's co-signature — keep the dialog open
      // and surface the approval fields instead of making the cashier guess
      // what the refusal wanted.
      if (status === 403) {
        setNeedsApproval(true);
      } else if (
        status === 400 &&
        typeof detail === "string" &&
        detail.includes("ملاحظة")
      ) {
        setNeedsApproval(true);
      }
      toast.error(
        typeof detail === "string" && detail.trim()
          ? detail
          : t("shift_sidebar.toasts.close_failed"),
      );
    } finally {
      manualCloseRef.current = false;
      setIsClosingShift(false);
    }
  };

  const openCloseDialog = () => {
    setClosingCash("0");
    setClosingNote("");
    setApproverName("");
    setApproverPassword("");
    setApprovalToken("");
    setNeedsApproval(false);
    setShowCloseShift(true);
    fetchStats();
  };

  const openHistory = async () => {
    setShowHistory(true);
    setHistoryLoading(true);
    try {
      const { items } = await posShiftService.list({});
      setHistoryShifts(
        (items || [])
          .filter((s) => s.status === "closed")
          .slice(0, 6),
      );
    } catch {
      toast.error(t("shift_sidebar.toasts.history_load_failed"));
    } finally {
      setHistoryLoading(false);
    }
  };

  // Reprint an archived shift with its stored-window aggregates so the paper
  // always reconciles with what close_shift stamped.
  const printHistoricShift = async (shift: ShiftRecord) => {
    try {
      const shiftId = shift.id;
      if (shiftId == null) return;
      const stats = await posShiftService.shiftStats(shiftId);
      printShiftReport({
        shift,
        stats: {
          ...stats,
          cashier_name:
            shift.user?.full_name || shift.user?.username || "—",
        },
      });
    } catch {
      toast.error(t("shift_sidebar.toasts.report_collect_failed"));
    }
  };

  // Server-computed expected closing cash (opening + cash sales - cash
  // expenses - cash refunds) is the source of truth. The local arithmetic is
  // only a fallback for a stats payload that arrived without that figure — it
  // subtracts cash expenses and cash refunds too, so a returned sale never
  // reads as a deficit that is not there. When no stats have arrived at all
  // the expected figure is unknown, and an unknown figure must not be shown
  // as a deficit.
  const expectedAmount =
    liveStats?.expected_closing_cash != null
      ? Number(liveStats.expected_closing_cash)
      : liveStats
        ? Number(currentShift?.opening_cash || 0) +
          Number(liveStats.cash_sales ?? 0) -
          Number(liveStats.cash_expenses ?? 0) -
          Number((liveStats as { cash_refunds?: number }).cash_refunds ?? 0)
        : null;
  const difference =
    expectedAmount == null ? 0 : Number(closingCash) - expectedAmount;

  // The server's own variance limit, so the note and the manager's
  // co-signature can be asked for in one pass instead of after a refusal.
  const discrepancyLimit = Number(liveStats?.discrepancy_limit ?? 0);
  const overDiscrepancyLimit =
    discrepancyLimit > 0 && Math.abs(difference) > discrepancyLimit;
  const showCoSignature =
    needsManagerCoSignature && (needsApproval || overDiscrepancyLimit);

  const printShiftReport = (data: POSRecord) =>
    printShiftReportUtil(data, { t, locale, businessSettings });

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      {/* Shift Control Card */}
      {/* bg-raised (no backdrop-blur): persistent surface — blur behind a
          near-opaque background is a visual no-op but a constant per-frame
          compositor cost on integrated GPUs. */}
      <Card className="p-4 sm:p-5 rounded-2xl border border-line/50 bg-raised shadow-sm relative overflow-hidden group shrink-0">
        <div className="absolute top-0 start-0 w-24 h-24 bg-accent/5 rounded-full blur-2xl -ms-12 -mt-12 group-hover:bg-accent/10 transition-all duration-700" />

        <div className="flex items-center justify-between mb-3 sm:mb-4 relative z-10">
          <div className="flex items-center gap-2">
            <div className="p-1.5 sm:p-2 rounded-lg bg-accent/10 text-accent border border-accent/10">
              <Activity size={14} className="sm:size-4" />
            </div>
            <h2 className="text-sm sm:text-base font-black text-content tracking-tight">
              {t("shift_sidebar.title")}
            </h2>
          </div>
          <Badge
            className={cn(
              "rounded-lg px-2 sm:px-2.5 py-0.5 font-black text-label-sm sm:text-label-sm border-none",
              hasOpenShift
                ? "bg-success text-white shadow-sm shadow-success/10"
                : "bg-warning text-white shadow-sm shadow-warning/10",
            )}
          >
            {hasOpenShift ? t("shift_sidebar.status_open") : t("shift_sidebar.status_closed")}
          </Badge>
        </div>

        {hasOpenShift && (
          <div className="mb-3 sm:mb-4 p-2 sm:p-2.5 rounded-xl bg-sunken/50 border border-line/50 relative z-10">
            <div className="flex items-center gap-1.5 text-label-sm sm:text-label-sm font-black text-content-secondary mb-0.5 pe-1">
              <User size={13} className="text-accent" /> {t("shift_sidebar.responsible")}
            </div>
            <div className="text-[11px] sm:text-xs font-black text-content truncate">
              {currentShift?.user?.full_name ||
                currentShift?.user?.username ||
                t("shift_sidebar.loading")}
            </div>
            {hasOpenShift && !isOwnShift && (
              <p className="mt-1 text-label-sm font-bold text-warning leading-tight">
                {t("shift_sidebar.other_operator_hint", {
                  defaultValue:
                    "وردية موظف آخر مفتوحة — يمكن للمدير أو المالك إغلاقها من هنا.",
                })}
              </p>
            )}
          </div>
        )}

        {!hasOpenShift ? (
          <div className="space-y-3 sm:space-y-4 relative z-10">
            {!isShopOpen && (
              <div className="p-3 rounded-xl bg-warning-bg border border-warning-line flex gap-2 items-start">
                <AlertCircle
                  size={14}
                  className="text-warning shrink-0 mt-0.5"
                />
                <p className="text-label-sm font-bold text-warning leading-tight">
                  {canOverrideHours
                    ? t("shift_sidebar.outside_hours_override_notice", {
                        defaultValue:
                          "المحل خارج ساعات العمل الرسمية — يمكنك فتح الوردية بسبب موثّق يُسجَّل في سجل النشاط.",
                      })
                    : t("shift_sidebar.outside_hours_notice")}
                </p>
              </div>
            )}
            <div className="space-y-1.5 sm:space-y-2">
              <label
                htmlFor="opening-cash"
                className="text-[11px] font-black uppercase tracking-wide text-content-secondary me-1"
              >
                {t("shift_sidebar.opening_cash_label")}
              </label>
              <div className="relative">
                <Input
                  id="opening-cash"
                  type="number"
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  disabled={!canAttemptOpen}
                  className="h-10 sm:h-12 rounded-xl bg-raised border border-line/60 font-black text-base sm:text-lg px-3 focus:border-accent/40 transition-all shadow-sm disabled:opacity-50 touch-target"
                />
                <span className="absolute start-3 top-1/2 -translate-y-1/2 text-[11px] font-black text-content-secondary">{currencyLabel()}</span>
              </div>
            </div>
            {!isShopOpen && canOverrideHours && (
              <div className="space-y-1.5 sm:space-y-2">
                <label
                  htmlFor="override-reason"
                  className="text-[11px] font-black uppercase tracking-wide text-content-secondary me-1"
                >
                  {t("shift_sidebar.override_reason_label", {
                    defaultValue: "سبب الفتح خارج الدوام",
                  })}
                </label>
                <Input
                  id="override-reason"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder={t("shift_sidebar.override_reason_ph", {
                    defaultValue: "مثال: جرد أو مناسبة خاصة",
                  })}
                  className="h-10 sm:h-11 rounded-xl bg-raised border border-warning-line/60 font-bold text-xs px-3 focus:border-warning/40 transition-all shadow-sm touch-target"
                />
              </div>
            )}
            <Button
              className={cn(
                "w-full h-10 sm:h-11 rounded-xl font-black text-xs sm:text-sm shadow-md transition-all flex gap-2",
                canAttemptOpen && !overrideReasonMissing
                  ? "bg-accent text-primary-foreground hover:bg-accent-strong hover:scale-[1.02] active:scale-95"
                  : "bg-sunken text-content-secondary cursor-not-allowed shadow-none",
              )}
              onClick={handleOpenShift}
              disabled={openDisabled}
              loading={isOpeningShift}
            >
              <Zap size={14} className="sm:size-4" fill="currentColor" />
              {isShopOpen
                ? t("shift_sidebar.open_button")
                : canOverrideHours
                  ? t("shift_sidebar.override_open_button", {
                      defaultValue: "فتح الوردية رغم خارج الدوام",
                    })
                  : t("shift_sidebar.shop_closed_button")}
            </Button>
          </div>
        ) : (
          <div className="space-y-2 sm:space-y-3 relative z-10">
            <div className="flex justify-between items-center p-2 sm:p-3 rounded-xl bg-success-bg border border-success-line">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <Clock size={14} className="text-success sm:size-4" />
                <span className="text-label-sm sm:text-label-sm font-black text-success">
                  {t("shift_sidebar.started")}
                </span>
              </div>
              <span className="text-[11px] sm:text-xs font-black text-content tabular-nums">
                {(() => {
                  const openedAt = currentShift!.opened_at;
                  if (!openedAt) return "--:--";
                  const dateObj = new Date(
                    openedAt.includes("Z") || openedAt.includes("+")
                      ? openedAt
                      : openedAt.replace(" ", "T") + "Z",
                  );
                  return dateObj.toLocaleTimeString(locale, {
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: true,
                  });
                })()}
              </span>
            </div>
            <Button
              variant="outline"
              className="w-full h-9 sm:h-10 border-danger-line text-danger hover:bg-danger hover:text-white rounded-xl font-black text-label-sm sm:text-xs transition-all flex gap-2"
              onClick={() => openCloseDialog()}
            >
              <LogOut size={14} className="sm:size-4" />
              {t("shift_sidebar.close_button")}
            </Button>
          </div>
        )}

        <Button
          variant="ghost"
          className="w-full h-8 rounded-lg font-black text-label-sm sm:text-label-sm text-content-secondary hover:text-accent hover:bg-accent/5 flex gap-1.5 relative z-10"
          onClick={openHistory}
        >
          <Printer size={12} />
          {t("shift_sidebar.history_title")}
        </Button>
      </Card>

      {/* Quick Summary Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-1 gap-2 sm:gap-3">
        {[
          {
            label: t("shift_sidebar.tiles.ready_sessions"),
            value: readyAppointments.length,
            icon: Clock,
            bgClass: "bg-accent/10",
            textClass: "text-accent",
            iconBg: "bg-accent text-primary-foreground",
          },
          {
            label: t("shift_sidebar.tiles.shift_sales"),
            value: formatCurrency(liveStats?.total_sales || 0),
            icon: Wallet,
            bgClass: "bg-success-bg",
            textClass: "text-success",
            iconBg: "bg-success text-white",
          },
          {
            label: t("shift_sidebar.tiles.invoice_count"),
            value: liveStats?.invoice_count || 0,
            icon: FileText,
            bgClass: "bg-info-bg",
            textClass: "text-info",
            iconBg: "bg-info text-white",
          },
          {
            label: t("shift_sidebar.tiles.vault_linked"),
            value: formatCurrency(vaultCashBalance || drawerBalance),
            icon: Wallet,
            bgClass: "bg-success-bg",
            textClass: "text-success",
            iconBg: "bg-success text-white",
          },
          {
            label: t("shift_sidebar.tiles.vault_total"),
            value: formatCurrency(valutBalance || drawerBalance),
            icon: Wallet,
            bgClass: "bg-sunken",
            textClass: "text-content",
            iconBg: "bg-content text-canvas",
          },
        ].map((tile, i) => (
          <Card
            key={i}
            className={cn(
              "p-3 sm:p-4 rounded-2xl border border-line/40 bg-raised shadow-sm flex items-center justify-between group hover:shadow-md transition-all duration-300 cursor-default overflow-hidden relative",
              i === 1 && "col-span-2 lg:col-span-1",
            )}
          >
            <div
              className={cn(
                "absolute top-0 start-0 w-12 h-12 sm:w-16 sm:h-16 rounded-full blur-xl -ms-6 sm:-ms-8 -mt-6 sm:-mt-8 transition-all duration-700 group-hover:scale-150",
                tile.bgClass,
              )}
            />

            <div className="relative z-10 min-w-0">
              <p className="text-[11px] font-black text-content-secondary mb-0.5 pe-1 truncate">
                {tile.label}
              </p>
              <p
                className={cn(
                  "text-sm sm:text-lg font-black tabular-nums tracking-tighter truncate",
                  tile.textClass,
                )}
              >
                {tile.value}
              </p>
            </div>
            <div
              className={cn(
                "h-8 w-8 sm:h-10 sm:w-10 rounded-xl flex items-center justify-center transition-all duration-300 group-hover:scale-110 shadow-sm border border-white/10 shrink-0",
                tile.iconBg,
              )}
            >
              <tile.icon size={14} className="sm:size-[18px]" />
            </div>
          </Card>
        ))}
      </div>

      {/* Close Shift Dialog */}
      <Dialog open={showCloseShift} onOpenChange={setShowCloseShift}>
        <DialogContent
          className="max-w-md rounded-[2.5rem] p-8 border-none shadow-2xl"
        >
          <DialogHeader className="mb-6">
            <DialogTitle className="text-3xl font-black tracking-tight">
              {t("shift_sidebar.close_dialog_title")}
            </DialogTitle>
            <DialogDescription className="font-bold text-content-secondary text-base">
              {t("shift_sidebar.close_dialog_desc")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4">
              <div className="p-5 rounded-premium bg-sunken/50 border border-line/50 backdrop-blur-sm">
                <div className="flex justify-between items-center text-sm font-bold">
                  <span className="text-content-secondary">{t("shift_sidebar.expected_label")}</span>
                  <span className="text-xl font-black text-content">
                    {expectedAmount == null ? "—" : formatCurrency(expectedAmount)}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <label className="text-xs font-black text-content me-1">
                  {t("shift_sidebar.counted_cash_label")}
                </label>
                <div className="relative">
                  <Input
                    type="number"
                    value={closingCash}
                    onChange={(e) => setClosingCash(e.target.value)}
                    placeholder="0.00"
                    className="h-16 rounded-2xl font-black text-2xl border-2 border-accent/10 focus:border-accent/40 bg-raised pe-4 ps-12 transition-all shadow-sm touch-target"
                  />
                  <div className="absolute start-4 top-1/2 -translate-y-1/2 text-content-secondary font-bold text-sm">{currencyLabel()}</div>
                </div>
              </div>

              {(difference !== 0 || closingNote || overDiscrepancyLimit) && (
                <div className="space-y-3">
                  <label className="text-label-sm font-black text-content-secondary me-1">
                    {t("shift_sidebar.closing_note_label")}
                    {(difference !== 0 || overDiscrepancyLimit) &&
                      t("shift_sidebar.note_required_hint")}
                  </label>
                  <Input
                    value={closingNote}
                    onChange={(e) => setClosingNote(e.target.value)}
                    placeholder={t("shift_sidebar.note_placeholder")}
                    className="h-11 rounded-xl bg-raised border border-line/60 font-bold text-xs px-3"
                  />
                </div>
              )}

              {showCoSignature && (
                <div className="p-4 rounded-xl bg-warning-bg border border-warning-line space-y-3">
                  <p className="text-label-sm font-black text-warning leading-relaxed">
                    {t("shift_sidebar.cosign_hint")}
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    <Input
                      value={approverName}
                      onChange={(e) => setApproverName(e.target.value)}
                      placeholder={t("shift_sidebar.approver_name_ph")}
                      className="h-11 rounded-xl bg-raised border border-line/60 font-bold text-xs px-3"
                      autoComplete="username"
                    />
                    <Input
                      type="password"
                      value={approverPassword}
                      onChange={(e) => setApproverPassword(e.target.value)}
                      placeholder={t("shift_sidebar.approver_password_ph")}
                      className="h-11 rounded-xl bg-raised border border-line/60 font-bold text-xs px-3"
                      autoComplete="current-password"
                    />
                  </div>
                </div>
              )}

              {/* Difference Indicator - The "Red Line" logic */}
              <div
                className={cn(
                  "p-5 rounded-premium border-2 transition-all duration-500 flex justify-between items-center",
                  expectedAmount == null
                    ? "bg-sunken/50 border-line text-content-secondary"
                    : difference === 0
                      ? "bg-success/5 border-success/20 text-success"
                      : difference > 0
                        ? "bg-info-bg border-info-line text-info"
                        : "bg-danger-bg border-danger-line text-danger",
                )}
              >
                <div className="flex items-center gap-2">
                  {difference < 0 ? (
                    <AlertCircle size={20} />
                  ) : (
                    <CheckCircle2 size={20} />
                  )}
                  <span className="text-sm font-black uppercase">
                    {expectedAmount == null
                      ? t("shift_sidebar.figures_not_loaded")
                      : t("shift_sidebar.variance_label")}
                  </span>
                </div>
                {expectedAmount == null ? (
                  <span className="text-xl font-black tabular-nums">—</span>
                ) : (
                  <span className="text-xl font-black tabular-nums">
                    {difference > 0 ? "+" : ""}
                    {formatCurrency(difference)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <DialogFooter className="mt-8 gap-3 flex-row-reverse">
            <Button
              variant="danger"
              className="rounded-2xl h-14 font-black text-lg flex-1 shadow-accent transition-all hover:-translate-y-0.5"
              onClick={handleCloseShift}
              loading={isClosingShift}
            >
              <Printer size={20} className="ms-2" />
              {t("shift_sidebar.close_and_print")}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setShowCloseShift(false)}
              className="rounded-2xl h-14 px-8 font-black text-content-secondary hover:bg-sunken transition-all"
            >
              {t("shift_sidebar.cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Shift History Dialog — reprint archived reports */}
      <Dialog open={showHistory} onOpenChange={setShowHistory}>
        <DialogContent className="max-w-md rounded-[2rem] p-6">
          <DialogHeader className="mb-4">
            <DialogTitle className="text-xl font-black tracking-tight">
              {t("shift_sidebar.history_title")}
            </DialogTitle>
            <DialogDescription className="font-bold text-content-secondary text-xs">
              {t("shift_sidebar.history_desc")}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[50vh] overflow-y-auto no-scrollbar space-y-2">
            {historyLoading ? (
              <div className="py-10 flex items-center justify-center text-content-secondary">
                <RefreshCw className="animate-spin" size={20} />
              </div>
            ) : historyShifts.length === 0 ? (
              <div className="py-10 text-center text-xs font-bold text-content-secondary">
                {t("shift_sidebar.history_empty")}
              </div>
            ) : (
              historyShifts.map((s) => {
                const actual = Number(s.actual_closing_cash || 0);
                const expected = Number(s.expected_closing_cash || 0);
                const variance = Math.round((actual - expected) * 100) / 100;
                const closedAt = parseBackendStamp(s.closed_at);
                return (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 p-3 rounded-xl border border-line/50 bg-sunken/40"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-black text-content truncate">
                        #{s.id} • {s.user?.full_name || s.user?.username || "—"}
                      </p>
                      <p className="text-label-sm font-bold text-content-secondary">
                        {closedAt ? closedAt.toLocaleString(locale) : "—"} •{" "}
                        {formatCurrency(Number(s.total_sales || 0))}
                      </p>
                      <p
                        className={cn(
                          "text-label-sm font-black",
                          variance === 0
                            ? "text-success"
                            : variance > 0
                              ? "text-info"
                              : "text-danger",
                        )}
                      >
                        {variance === 0
                          ? t("shift_sidebar.variance_exact")
                          : variance > 0
                            ? t("shift_sidebar.variance_over", { amount: formatCurrency(variance) })
                            : t("shift_sidebar.variance_short", { amount: formatCurrency(variance) })}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 px-3 rounded-lg font-black text-label-sm shrink-0"
                      onClick={() => printHistoricShift(s)}
                    >
                      <Printer size={12} className="me-1" />
                      {t("shift_sidebar.print")}
                    </Button>
                  </div>
                );
              })
            )}
          </div>

          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setShowHistory(false)}
              className="h-10 w-full rounded-xl font-black text-content-secondary hover:bg-sunken"
            >
              {t("shift_sidebar.close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ShiftSidebar;
