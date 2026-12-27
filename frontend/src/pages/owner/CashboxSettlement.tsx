import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import {
  AlertTriangle,
  Archive,
  ArrowRightLeft,
  BadgeCheck,
  Banknote,
  Clock3,
  Download,
  Eye,
  Printer,
  RefreshCw,
  Search,
  WalletCards,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";


import { EmptyState } from "@/components/shared/EmptyState";
import { PageShell } from "@/components/shared/PageShell";
import { PageHeader } from "@/components/shared/PremiumUI";
import { SavedViewsMenu } from "@/features/operational-reports";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { getTypeLabel, getPaymentLabel } from "@/features/cashbox/utils/cashboxHelpers";
import { DateCommandBar } from "@/features/daily-summary/DateCommandBar";
import { KpiTile } from "@/features/daily-summary/KpiTile";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  aggregateSettlementStatus,
  buildSettlementSearchIndex,
  countSettlementApprovals,
  countSettlementStatuses,
  filterSettlementShifts,
  formatSettlementVariance,
  getSettlementApprovalStatus,
  getSettlementStatus,
  isShiftCounted,
  settlementProgress,
  settlementStatusLabel,
  sortSettlementShifts,
  type SettlementSort,
  type SettlementStatus,
  type SettlementStatusFilter,
} from "@/features/daily-summary/settlement";
import { printCashSettlement } from "@/features/daily-summary/settlementPrint";
import type {
  CashSettlementRead,
  CashSettlementShiftRead,
} from "@/features/daily-summary/types";
import { todayKey } from "@/features/daily-summary/utils";
import { approveCashSettlement, fetchCashSettlement, fetchCashSettlementExport, reopenCashSettlement, settleShift, useCashSettlement } from "@/hooks/useApi";
import { cn, formatMoneyExact, getApiErrorMessage } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import { salonTime, shiftDayKey } from "@/lib/format/salonTime";
import { readDayParam, writeDayParam } from "@/lib/reporting/dayParam";

import {
  ApprovalBadge,
  DayArchive,
  Money,
  SettlementAction,
  SettlementDialog,
  ApprovalDialog,
  ReopenDialog,
  SettlementSkeleton,
  ShiftDetails,
  ShiftIdentity,
  StatusBadge,
} from "@/features/cash-settlement";

export function CashboxSettlement() {
  const { t, i18n } = useTranslation("owner");
  const language = i18n.resolvedLanguage || i18n.language || "ar";
  const isAr = language.toLowerCase().startsWith("ar");
  const locale = getIntlLocale(language);
  const labels = getDailySummaryLabels(isAr, t);
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [date, setDate] = useState(() => readDayParam(searchParams) ?? todayKey());
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const deferredQuery = useDeferredValue(query);
  const [status, setStatus] = useState<SettlementStatusFilter>(() => {
    const requested = searchParams.get("status");
    return requested === "unsettled" || requested === "shortage" || requested === "overage" || requested === "settled"
      ? requested
      : "all";
  });
  const [sort, setSort] = useState<SettlementSort>(() => {
    const requested = searchParams.get("sort");
    return requested === "shortage" || requested === "overage" ? requested : "latest";
  });
  const [selectedShiftId, setSelectedShiftId] = useState<number | null>(() => {
    const requested = Number(searchParams.get("shift"));
    return Number.isInteger(requested) && requested > 0 ? requested : null;
  });
  const [settleShiftId, setSettleShiftId] = useState<number | null>(null);
  const [approvalShiftId, setApprovalShiftId] = useState<number | null>(null);
  const [reopenShiftId, setReopenShiftId] = useState<number | null>(null);
  const [view, setView] = useState<"day" | "archive">(() =>
    searchParams.get("view") === "archive" ? "archive" : "day",
  );
  const [archiveMonth, setArchiveMonth] = useState(() => {
    const requested = searchParams.get("archiveMonth");
    return requested && /^\d{4}-\d{2}$/.test(requested) ? requested : date.slice(0, 7);
  });

  const { data, isLoading, isFetching, isError, refetch } = useCashSettlement(date);
  const report: CashSettlementRead | undefined = data;
  const isCurrentReport = report?.date === date;
  // Phase 2: a background refetch (stale-while-revalidate keeps the
  // current day's report on screen) no longer freezes every action —
  // the settle/approve mutations track their own pending state and
  // the server re-checks shift status (409 on a double settle).
  const actionsEnabled = isCurrentReport && !isError;
  const shifts = useMemo(() => report?.shifts || [], [report]);
  const searchIndex = useMemo(() => buildSettlementSearchIndex(shifts), [shifts]);
  const counts = useMemo(() => countSettlementStatuses(shifts), [shifts]);
  const approvalCounts = useMemo(() => countSettlementApprovals(shifts), [shifts]);
  const progress = useMemo(() => settlementProgress(shifts), [shifts]);
  const visibleShifts = useMemo(
    () =>
      sortSettlementShifts(
        filterSettlementShifts(shifts, deferredQuery, status, searchIndex),
        sort,
      ),
    [shifts, deferredQuery, status, sort, searchIndex],
  );
  const selectedShift =
    visibleShifts.find((shift) => shift.id === selectedShiftId) || visibleShifts[0] || null;
  const mobileShift = visibleShifts.find((shift) => shift.id === selectedShiftId) || null;
  const settlementShift = shifts.find((shift) => shift.id === settleShiftId) || null;
  const approvalShift = shifts.find((shift) => shift.id === approvalShiftId) || null;
  const reopenShift = shifts.find((shift) => shift.id === reopenShiftId) || null;
  const summary = report?.summary;
  const totalVariance = Number(summary?.total_variance || 0);
  const aggregateStatus: SettlementStatus = aggregateSettlementStatus(shifts, totalVariance);
  const hasFilters = Boolean(query.trim()) || status !== "all";

  const typeLabel = (type: string) =>
    type === "settlement_correction" ? t("cashbox.typeCorrection") : getTypeLabel(type, t);
  const paymentLabel = (method?: string | null) => getPaymentLabel(method, t);

  useEffect(() => {
    const next = writeDayParam(new URLSearchParams(window.location.search), date);
    next.set("view", view);
    next.set("archiveMonth", archiveMonth);
    if (query) next.set("q", query);
    else next.delete("q");
    if (status !== "all") next.set("status", status);
    else next.delete("status");
    if (sort !== "latest") next.set("sort", sort);
    else next.delete("sort");
    if (selectedShiftId != null) next.set("shift", String(selectedShiftId));
    else next.delete("shift");
    setSearchParams(next, { replace: true });
  }, [date, view, archiveMonth, query, status, sort, selectedShiftId, setSearchParams]);

  // Back/forward navigation: re-apply URL state whenever it diverges from
  // component state (the writer above converges it back to equality).
  useEffect(() => {
    const pDate = readDayParam(searchParams);
    if (pDate && pDate !== date) setDate(pDate);
    const pView = searchParams.get("view") === "archive" ? "archive" : "day";
    if (pView !== view) setView(pView);
    const pMonth = searchParams.get("archiveMonth");
    if (pMonth && /^\d{4}-\d{2}$/.test(pMonth) && pMonth !== archiveMonth) setArchiveMonth(pMonth);
    const pQuery = searchParams.get("q") ?? "";
    if (pQuery !== query) setQuery(pQuery);
    const pStatusRaw = searchParams.get("status");
    const pStatus: SettlementStatusFilter =
      pStatusRaw === "unsettled" || pStatusRaw === "shortage" || pStatusRaw === "overage" || pStatusRaw === "settled"
        ? pStatusRaw
        : "all";
    if (pStatus !== status) setStatus(pStatus);
    const pSortRaw = searchParams.get("sort");
    const pSort: SettlementSort =
      pSortRaw === "shortage" || pSortRaw === "overage" ? pSortRaw : "latest";
    if (pSort !== sort) setSort(pSort);
    const pShiftRaw = Number(searchParams.get("shift"));
    const pShift = Number.isInteger(pShiftRaw) && pShiftRaw > 0 ? pShiftRaw : null;
    if (pShift !== selectedShiftId) setSelectedShiftId(pShift);
    // State setters above are the point; deps stay searchParams-only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Day-view keyboard shortcuts (advertised by settlementKeyboardHint):
  // arrows move days (mirrored in RTL), T jumps to today. Typing fields win.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (view !== "day" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const prevKey = isAr ? "ArrowRight" : "ArrowLeft";
      const nextKey = isAr ? "ArrowLeft" : "ArrowRight";
      if (event.key === prevKey) {
        event.preventDefault();
        changeDate(shiftDayKey(date, -1));
      } else if (event.key === nextKey) {
        event.preventDefault();
        changeDate(shiftDayKey(date, 1));
      } else if (event.key.toLowerCase() === "t") {
        changeDate(todayKey());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, date, isAr]);

  const changeDate = (next: string) => {
    if (!next || next === date) return;
    setDate(next);
    setQuery("");
    setStatus("all");
    setSelectedShiftId(null);
    setSettleShiftId(null);
    setApprovalShiftId(null);
    setReopenShiftId(null);
  };

  const applySettlementView = useCallback((payload: Record<string, unknown>) => {
    setView(payload.view === "archive" ? "archive" : "day");
    const nextStatus = payload.status;
    setStatus(
      nextStatus === "unsettled" || nextStatus === "shortage" || nextStatus === "overage" || nextStatus === "settled"
        ? nextStatus
        : "all",
    );
    const nextSort = payload.sort;
    setSort(nextSort === "shortage" || nextSort === "overage" ? nextSort : "latest");
    setQuery(typeof payload.q === "string" ? payload.q : "");
    const nextShift = Number(payload.shift);
    setSelectedShiftId(Number.isInteger(nextShift) && nextShift > 0 ? nextShift : null);
    const nextMonth = payload.archiveMonth;
    if (typeof nextMonth === "string" && /^\d{4}-\d{2}$/.test(nextMonth)) setArchiveMonth(nextMonth);
  }, []);

  const openArchiveDay = (next: string) => {
    setView("day");
    if (next !== date) changeDate(next);
  };

  const openSettlement = (shift: CashSettlementShiftRead) => {
    if (!actionsEnabled) {
      toast.error(labels.archiveLoading);
      return;
    }
    if (isShiftCounted(shift)) {
      toast.error(labels.settlementAlreadyCounted);
      return;
    }
    if (!report?.can_settle) {
      toast.error(labels.settlementPermissionDenied);
      return;
    }
    setSettleShiftId(shift.id);
  };

  const openApproval = (shift: CashSettlementShiftRead) => {
    if (!actionsEnabled) {
      toast.error(labels.archiveLoading);
      return;
    }
    if (getSettlementApprovalStatus(shift) === "approved") {
      toast.error(labels.settlementAlreadyApproved);
      return;
    }
    if (!report?.can_approve) {
      toast.error(labels.settlementPermissionDenied);
      return;
    }
    setApprovalShiftId(shift.id);
  };

  const openReopen = (shift: CashSettlementShiftRead) => {
    if (!actionsEnabled) {
      toast.error(labels.archiveLoading);
      return;
    }
    if (!report?.can_reopen) {
      toast.error(labels.settlementPermissionDenied);
      return;
    }
    setReopenShiftId(shift.id);
  };

  const settlementMutation = useMutation({
    mutationFn: ({ id, countedCash, note, denominationsJson, varianceReason }: { id: number; countedCash: number; note: string; denominationsJson?: string; varianceReason?: string }) =>
      settleShift(id, {
        counted_cash: countedCash,
        settlement_note: note || undefined,
        variance_reason: varianceReason,
        denominations_json: denominationsJson,
      }),
    onSuccess: () => {
      toast.success(labels.settlementSaved);
      setSettleShiftId(null);
      void queryClient.invalidateQueries({ queryKey: ["reports", "daily-summary"] });
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, labels.settlementSaveError));
    },
  });

  const approvalMutation = useMutation({
    mutationFn: ({ id, note }: { id: number; note: string }) =>
      approveCashSettlement(id, { review_note: note || undefined }),
    onSuccess: () => {
      toast.success(labels.settlementApprovalSaved);
      setApprovalShiftId(null);
      void queryClient.invalidateQueries({ queryKey: ["reports", "daily-summary"] });
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, labels.settlementApprovalSaveError));
    },
  });

  const reopenMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) =>
      reopenCashSettlement(id, { reason }),
    onSuccess: () => {
      toast.success(labels.settlementReopened);
      setReopenShiftId(null);
      void queryClient.invalidateQueries({ queryKey: ["reports", "daily-summary"] });
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, labels.settlementReopenSaveError));
    },
  });

  const exportReport = async () => {
    if (!actionsEnabled) {
      toast.error(labels.archiveLoading);
      return;
    }
    if (!report || shifts.length === 0) {
      toast.error(labels.settlementExportEmpty);
      return;
    }
    try {
      const blob = await fetchCashSettlementExport(date);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `cash_settlement_${date}.xlsx`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(labels.settlementExportSuccess);
    } catch {
      toast.error(labels.settlementExportError);
    }
  };

  const printReport = async () => {
    if (!actionsEnabled) {
      toast.error(labels.archiveLoading);
      return;
    }
    if (!report || shifts.length === 0) {
      toast.error(labels.settlementExportEmpty);
      return;
    }
    try {
      // The desk list runs on the light summary payload; the printed
      // sheet needs every movement, so fetch the full day on demand.
      const fullReport = await fetchCashSettlement(date, "full");
      printCashSettlement(fullReport, labels, {
        locale: isAr ? "ar" : "en",
        direction: isAr ? "rtl" : "ltr",
        typeLabel,
      });
    } catch {
      toast.error(labels.settlementPrintError);
    }
  };

  if (view === "day" && isLoading && !report) return <SettlementSkeleton title={labels.settlementTitle} />;

  if (view === "day" && isError && !report) {
    return (
      <PageShell>
        <div
          role="alert"
          className="mx-auto mt-12 flex max-w-lg flex-col items-center gap-4 rounded-2xl border border-danger-line bg-danger-bg p-8 text-center"
        >
          <span aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-2xl bg-raised text-danger-content">
            <AlertTriangle size={25} />
          </span>
          <h1 className="text-lg font-black text-content">{labels.settlementLoadErrorTitle}</h1>
          <p className="text-sm font-bold leading-relaxed text-content-secondary">{labels.loadErrorHint}</p>
          <Button onClick={() => void refetch()}>
            <RefreshCw size={16} aria-hidden="true" />
            {labels.retry}
          </Button>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <PageHeader
        title={labels.settlementTitle}
        subtitle={labels.settlementSubtitle}
        badge={labels.settlementEyebrow}
        icon={WalletCards}
        className="mb-5 print:hidden"
        actions={
          <>
            <div className="inline-flex rounded-xl border border-line bg-sunken/50 p-1" role="group" aria-label={labels.settlementTitle}>
              <button
                type="button"
                aria-pressed={view === "day"}
                onClick={() => setView("day")}
                className={[
                  "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  view === "day" ? "bg-raised text-content-accent shadow-soft" : "text-content-secondary hover:text-content",
                ].join(" ")}
              >
                <WalletCards size={13} aria-hidden />
                {labels.settlementDayView}
              </button>
              <button
                type="button"
                aria-pressed={view === "archive"}
                onClick={() => {
                  setArchiveMonth(date.slice(0, 7));
                  setView("archive");
                }}
                className={[
                  "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  view === "archive" ? "bg-raised text-content-accent shadow-soft" : "text-content-secondary hover:text-content",
                ].join(" ")}
              >
                <Archive size={13} aria-hidden />
                {labels.settlementArchiveView}
              </button>
            </div>
            <Button variant="outline" size="sm" onClick={exportReport} disabled={view !== "day" || !actionsEnabled || !shifts.length}>
              <Download size={15} aria-hidden="true" />
              {labels.settlementExport}
            </Button>
            <Button variant="outline" size="sm" onClick={printReport} disabled={view !== "day" || !actionsEnabled || !shifts.length}>
              <Printer size={15} aria-hidden="true" />
              {labels.settlementPrint}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => void refetch()}
              loading={isFetching}
              aria-label={labels.refresh}
              title={labels.refresh}
            >
              <RefreshCw size={17} aria-hidden="true" />
            </Button>
          </>
        }
      />

      {view === "day" ? (
        <div className="sticky top-0 z-sticky -mx-4 border-b border-line bg-canvas/95 px-4 py-3 backdrop-blur-md print:hidden sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <DateCommandBar
              date={date}
              onDateChange={changeDate}
              labels={labels}
              locale={locale}
              isAr={isAr}
              isToday={date === todayKey()}
              todayKeyValue={todayKey()}
            />
          </div>
        </div>
      ) : null}

      {view === "day" && isError && report ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-line bg-warning-bg px-4 py-3 print:hidden"
        >
          <p className="text-xs font-bold leading-relaxed text-warning-content">
            {labels.settlementStaleUpdateFailed}
          </p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            <RefreshCw size={14} aria-hidden="true" />
            {labels.retry}
          </Button>
        </div>
      ) : view === "day" && isFetching && report?.date !== date ? (
        <p
          role="status"
          className="rounded-xl border border-line bg-sunken px-4 py-3 text-xs font-bold leading-relaxed text-content-secondary print:hidden"
        >
          {labels.settlementStalePreviousDayData}
        </p>
      ) : null}

      {view === "archive" ? (
        <DayArchive
          month={archiveMonth}
          onMonthChange={setArchiveMonth}
          onOpenDay={openArchiveDay}
          labels={labels}
          locale={locale}
          today={todayKey()}
        />
      ) : (
      <div aria-busy={isFetching} className="space-y-5 print:space-y-0">
        <section aria-label={labels.settlementDaySummary} className="rounded-2xl border border-line bg-raised p-4 shadow-soft print:hidden">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-widest text-content-accent">
                {labels.settlementDaySummary}
              </p>
              <p className="mt-1 font-display text-lg font-bold text-content">
                {labels.settlementProgress(progress.counted, progress.total)}
              </p>
              <p className="mt-0.5 text-xs font-bold text-content-secondary">
                {counts.unsettled > 0
                  ? labels.settlementPending(counts.unsettled)
                  : progress.total > 0
                    ? labels.settlementRecordedHint
                    : labels.settlementNoShiftsHint}
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
              <p className="flex items-center gap-1.5 text-xs font-bold text-content-accent">
                <BadgeCheck size={14} aria-hidden="true" />
                {labels.settlementApprovalSummary(approvalCounts.approved, progress.counted)}
                {approvalCounts.pending > 0 ? ` · ${labels.settlementPendingApproval}: ${approvalCounts.pending}` : ""}
              </p>
              <div className="w-full sm:w-48">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold">
                  <span className="text-content-secondary">{labels.settlementCountedProgress}</span>
                  <span className="tabular-nums text-content-accent">{progress.percent}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label={labels.settlementCountedProgress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress.percent}
                  className="h-2 overflow-hidden rounded-full bg-sunken"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-500"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
            {(["all", "unsettled", "shortage", "overage", "settled"] as const).map((key) => {
              const count = key === "all" ? shifts.length : counts[key];
              const text = key === "all" ? labels.settlementAllStatuses : settlementStatusLabel(key, labels);
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={status === key}
                  onClick={() => setStatus(key)}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    status === key
                      ? "border-accent/30 bg-accent/15 text-content-accent"
                      : "border-line bg-raised text-content-secondary hover:border-line-strong hover:text-content",
                  )}
                >
                  {text}
                  <span className="rounded-md bg-sunken px-1.5 py-0.5 tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiTile
            label={labels.settlementExpected}
            value={formatMoneyExact(summary?.total_expected)}
            icon={Banknote}
            tint="info"
            context={labels.settlementArchiveShifts(shifts.length)}
          />
          <KpiTile
            label={labels.settlementActual}
            value={formatMoneyExact(summary?.total_actual)}
            icon={WalletCards}
            tint="neutral"
            context={labels.settlementProgress(progress.counted, progress.total)}
          />
          <KpiTile
            label={labels.settlementVariance}
            value={progress.counted === 0 ? "—" : formatSettlementVariance(summary?.total_variance)}
            icon={ArrowRightLeft}
            tint={progress.counted === 0 ? "neutral" : aggregateStatus === "shortage" ? "danger" : aggregateStatus === "overage" ? "warning" : "success"}
            context={settlementStatusLabel(aggregateStatus, labels)}
          />
          <KpiTile
            label={labels.settlementNetFlow}
            value={formatMoneyExact(summary?.net_flow)}
            icon={ArrowRightLeft}
            tint="neutral"
            context={`${labels.settlementCashIn} ${formatMoneyExact(summary?.total_in)} − ${labels.settlementCashOut} ${formatMoneyExact(summary?.total_out)}`}
          />
        </section>

        <section aria-label={labels.shiftDetailsTitle} className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-lg font-black text-content">{labels.shiftDetailsTitle}</h2>
              <p className="mt-0.5 text-[11px] font-bold text-content-secondary">
                {labels.settlementDetailsHint}
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 sm:w-72">
                <Search
                  size={15}
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-secondary"
                />
                <Label htmlFor="settlement-search" className="sr-only">{labels.settlementSearchPlaceholder}</Label>
                <Input
                  id="settlement-search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={labels.settlementSearchPlaceholder}
                  className="h-11 ps-9 pe-9 text-xs"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label={labels.settlementClearFilters}
                    className="absolute end-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-content-secondary hover:bg-sunken hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <div>
                <Label htmlFor="settlement-sort" className="sr-only">{labels.settlementSort}</Label>
                <select
                  id="settlement-sort"
                  value={sort}
                  onChange={(event) => setSort(event.target.value as SettlementSort)}
                  className="h-11 w-full rounded-xl border border-line bg-raised px-3 text-xs font-bold text-content outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-48"
                >
                  <option value="latest">{labels.settlementSortLatest}</option>
                  <option value="shortage">{labels.settlementSortVarianceDesc}</option>
                  <option value="overage">{labels.settlementSortVarianceAsc}</option>
                </select>
              </div>
              <SavedViewsMenu
                kind="cashbox_settlement"
                current={{ view, status, sort, q: query, shift: selectedShiftId, archiveMonth }}
                onApply={applySettlementView}
              />
            </div>
          </div>

          <div
            aria-busy={query !== deferredQuery}
            className="flex min-h-8 items-center justify-between gap-3"
          >
            <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold tabular-nums text-content-secondary">
              <span>{labels.settlementResults(visibleShifts.length, shifts.length)}</span>
              <span className="hidden font-medium text-content-tertiary lg:inline">
                {labels.settlementKeyboardHint}
              </span>
            </p>
            {hasFilters ? (
              <Button
                variant="ghost"
                size="sm"
                className="min-h-8 px-2 text-[11px]"
                onClick={() => {
                  setQuery("");
                  setStatus("all");
                }}
              >
                <X size={13} aria-hidden="true" />
                {labels.settlementClearFilters}
              </Button>
            ) : null}
          </div>

          {shifts.length === 0 ? (
            <EmptyState
              variant="table"
              icon={Banknote}
              title={labels.settlementNoShifts}
              message={labels.settlementNoShiftsHint}
            />
          ) : visibleShifts.length === 0 ? (
            <EmptyState
              variant="table"
              icon={Search}
              title={labels.settlementNoMatch}
              message={labels.settlementNoMatchHint}
              action={
                <Button variant="outline" size="sm" onClick={() => { setQuery(""); setStatus("all"); }}>
                  {labels.settlementClearFilters}
                </Button>
              }
            />
          ) : (
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(21rem,0.8fr)]">
              <div className="min-w-0 space-y-3 xl:hidden">
                {visibleShifts.map((shift) => {
                  const shiftStatus = getSettlementStatus(shift);
                  return (
                    <article key={shift.id} className="rounded-2xl border border-line bg-raised p-4 shadow-soft">
                      <div className="flex items-start justify-between gap-3">
                        <ShiftIdentity shift={shift} labels={labels} />
                        <div className="flex flex-wrap justify-end gap-2">
                          <StatusBadge status={shiftStatus} labels={labels} />
                          <ApprovalBadge status={getSettlementApprovalStatus(shift)} labels={labels} />
                        </div>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-line bg-sunken/60 p-3 text-center">
                        <div>
                          <p className="text-[11px] font-bold text-content-secondary">{labels.settlementExpected}</p>
                          <Money value={shift.expected_closing_cash} className="mt-1 block text-xs font-black" />
                        </div>
                        <div>
                          <p className="text-[11px] font-bold text-content-secondary">{labels.settlementActual}</p>
                          {shift.actual_closing_cash == null ? (
                            <span className="mt-1 block text-xs font-black">—</span>
                          ) : (
                            <Money value={shift.actual_closing_cash} className="mt-1 block text-xs font-black" />
                          )}
                        </div>
                        <div>
                          <p className="text-[11px] font-bold text-content-secondary">{labels.settlementVariance}</p>
                          {shift.variance == null ? (
                            <span className="mt-1 block text-xs font-black">—</span>
                          ) : (
                            <Money
                              value={shift.variance} exact
                              className={cn(
                                "mt-1 block text-xs font-black",
                                shiftStatus === "shortage" && "text-danger-content",
                                shiftStatus === "overage" && "text-warning-content",
                              )}
                            />
                          )}
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2 text-[11px] font-bold text-content-secondary">
                        <span className="flex items-center gap-1.5"><Clock3 size={13} aria-hidden="true" />{salonTime(shift.opened_at)} — {salonTime(shift.closed_at)}</span>
                        <span>{shift.invoice_count} {labels.settlementInvoices}</span>
                      </div>
                      <div className="mt-4 flex gap-2">
                        <Button variant="outline" size="sm" className="flex-1" onClick={() => setSelectedShiftId(shift.id)}>
                          <Eye size={14} aria-hidden="true" />
                          {labels.showDetails}
                        </Button>
                        <SettlementAction
                          shift={shift}
                          labels={labels}
                          canSettle={actionsEnabled && Boolean(report?.can_settle)}
                          canApprove={actionsEnabled && Boolean(report?.can_approve)}
                          pending={
                            (settlementMutation.isPending && settleShiftId === shift.id) ||
                            (approvalMutation.isPending && approvalShiftId === shift.id)
                          }
                          onSettle={openSettlement}
                          onApprove={openApproval}
                          className="flex-1"
                        />
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="hidden min-w-0 overflow-hidden rounded-2xl border border-line bg-raised shadow-soft xl:block">
                <Table className="min-w-[760px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="whitespace-nowrap px-2 text-[11px] sm:px-3">{labels.settlementEmployee}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-[11px] sm:px-3">{labels.settlementOpened} / {labels.settlementClosed}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-end text-[11px] sm:px-3">{labels.settlementExpected}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-end text-[11px] sm:px-3">{labels.settlementActual}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-end text-[11px] sm:px-3">{labels.settlementVariance}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-[11px] sm:px-3">{labels.settlementApproval}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-[11px] sm:px-3">{labels.settlementStatus}</TableHead>
                      <TableHead className="whitespace-nowrap px-2 text-end text-[11px] sm:px-3">{labels.showDetails}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleShifts.map((shift) => {
                      const shiftStatus = getSettlementStatus(shift);
                      const selected = selectedShift?.id === shift.id;
                      return (
                        <TableRow key={shift.id} className={cn(selected && "bg-accent/5")}>
                          <TableCell className="px-2 sm:px-3">
                            <button
                              type="button"
                              onClick={() => setSelectedShiftId(shift.id)}
                              className="rounded-xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              aria-pressed={selected}
                            >
                              <ShiftIdentity shift={shift} labels={labels} />
                            </button>
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-2 text-[11px] font-bold tabular-nums text-content-secondary sm:px-3" dir="ltr">
                            {salonTime(shift.opened_at)} — {salonTime(shift.closed_at)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-2 text-end text-xs font-bold sm:px-3"><Money value={shift.expected_closing_cash} /></TableCell>
                          <TableCell className="whitespace-nowrap px-2 text-end text-xs font-black sm:px-3">
                            {shift.actual_closing_cash == null ? "—" : <Money value={shift.actual_closing_cash} />}
                          </TableCell>
                          <TableCell className={cn("whitespace-nowrap px-2 text-end text-xs font-black sm:px-3", shiftStatus === "shortage" && "text-danger-content", shiftStatus === "overage" && "text-warning-content")}>
                            {shift.variance == null ? "—" : <Money value={shift.variance} exact />}
                          </TableCell>
                          <TableCell className="px-2 sm:px-3">
                            <ApprovalBadge status={getSettlementApprovalStatus(shift)} labels={labels} />
                          </TableCell>
                          <TableCell className="px-2 sm:px-3"><StatusBadge status={shiftStatus} labels={labels} /></TableCell>
                          <TableCell className="px-2 sm:px-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9"
                                onClick={() => setSelectedShiftId(shift.id)}
                                aria-label={`${labels.showDetails}: ${labels.settlementShift(shift.id)}`}
                                title={labels.showDetails}
                              >
                                <Eye size={15} aria-hidden="true" />
                              </Button>
                              <SettlementAction
                                shift={shift}
                                labels={labels}
                                canSettle={actionsEnabled && Boolean(report?.can_settle)}
                                canApprove={actionsEnabled && Boolean(report?.can_approve)}
                                pending={
                                  (settlementMutation.isPending && settleShiftId === shift.id) ||
                                  (approvalMutation.isPending && approvalShiftId === shift.id)
                                }
                                onSettle={openSettlement}
                                onApprove={openApproval}
                                className="w-36"
                              />
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {selectedShift ? (
                <div className="hidden xl:block">
                  <ShiftDetails
                    shift={selectedShift}
                    labels={labels}
                    typeLabel={typeLabel}
                    paymentLabel={paymentLabel}
                    canSettle={actionsEnabled && Boolean(report?.can_settle)}
                    canApprove={actionsEnabled && Boolean(report?.can_approve)}
                    canReopen={actionsEnabled && Boolean(report?.can_reopen)}
                    actionPending={
                      (settlementMutation.isPending && settleShiftId === selectedShift.id) ||
                      (approvalMutation.isPending && approvalShiftId === selectedShift.id)
                    }
                    onSettle={openSettlement}
                    onApprove={openApproval}
                    onReopen={openReopen}
                  />
                </div>
              ) : null}
            </div>
          )}

          <Sheet
            open={mobileShift !== null}
            onOpenChange={(open) => {
              if (!open) setSelectedShiftId(null);
            }}
          >
            <SheetContent
              side="bottom"
              showCloseButton={false}
              className="h-[92dvh] gap-0 rounded-t-[1.5rem] p-0 xl:hidden"
            >
              <SheetTitle className="sr-only">{labels.settlementDetailsTitle}</SheetTitle>
              {mobileShift ? (
                <ShiftDetails
                  shift={mobileShift}
                  labels={labels}
                  typeLabel={typeLabel}
                  paymentLabel={paymentLabel}
                  canSettle={actionsEnabled && Boolean(report?.can_settle)}
                  canApprove={actionsEnabled && Boolean(report?.can_approve)}
                  canReopen={actionsEnabled && Boolean(report?.can_reopen)}
                  actionPending={
                    (settlementMutation.isPending && settleShiftId === mobileShift.id) ||
                    (approvalMutation.isPending && approvalShiftId === mobileShift.id)
                  }
                  onSettle={openSettlement}
                  onApprove={openApproval}
                  onReopen={openReopen}
                  onClose={() => setSelectedShiftId(null)}
                  mobile
                />
              ) : null}
            </SheetContent>
          </Sheet>
        </section>
      </div>
      )}

      {settlementShift ? (
        <SettlementDialog
          shift={settlementShift}
          labels={labels}
          pending={settlementMutation.isPending}
          onClose={() => setSettleShiftId(null)}
          onSubmit={async (countedCash, note, denominationsJson, varianceReason) => {
            await settlementMutation.mutateAsync({ id: settlementShift.id, countedCash, note, denominationsJson, varianceReason });
          }}
        />
      ) : null}

      {approvalShift ? (
        <ApprovalDialog
          shift={approvalShift}
          labels={labels}
          pending={approvalMutation.isPending}
          onClose={() => setApprovalShiftId(null)}
          onSubmit={async (note) => {
            await approvalMutation.mutateAsync({ id: approvalShift.id, note });
          }}
        />
      ) : null}

      {reopenShift ? (
        <ReopenDialog
          shift={reopenShift}
          labels={labels}
          pending={reopenMutation.isPending}
          onClose={() => setReopenShiftId(null)}
          onSubmit={async (reason) => {
            await reopenMutation.mutateAsync({ id: reopenShift.id, reason });
          }}
        />
      ) : null}
    </PageShell>
  );
}

export default CashboxSettlement;
