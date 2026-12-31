import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import {
  AlertTriangle,
  Archive,
  Banknote,
  Download,
  Printer,
  RefreshCw,
  Search,
  WalletCards,
} from "lucide-react";
import { Button } from "@/components/ui/button";


import { EmptyState } from "@/components/shared/EmptyState";
import { PageShell } from "@/components/shared/PageShell";
import { PageHeader } from "@/components/shared/PremiumUI";


import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { getTypeLabel, getPaymentLabel } from "@/features/cashbox/utils/cashboxHelpers";
import { DateCommandBar } from "@/features/daily-summary/DateCommandBar";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  aggregateSettlementStatus,
  buildSettlementSearchIndex,
  countSettlementApprovals,
  countSettlementStatuses,
  filterSettlementShifts,
  getSettlementApprovalStatus,
  isShiftCounted,
  settlementProgress,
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
<<<<<<< Updated upstream
import { approveCashSettlement, fetchCashSettlementExport, reopenCashSettlement, settleShift, useCashSettlement } from "@/hooks/useApi";
import { cn, formatMoneyExact, getApiErrorMessage } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import { salonTime, shiftDayKey } from "@/lib/format/salonTime";
=======
import { approveCashSettlement, fetchCashSettlement, fetchCashSettlementExport, reopenCashSettlement, settleShift, useCashSettlement } from "@/hooks/useApi";
import { getApiErrorMessage } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import { shiftDayKey } from "@/lib/format/salonTime";
import { readDayParam, writeDayParam } from "@/lib/reporting/dayParam";
>>>>>>> Stashed changes

import {
  DayArchive,
  SettlementDialog,
  ApprovalDialog,
  ReopenDialog,
  SettlementSkeleton,
  SettlementDaySummary,
  SettlementKpiTiles,
  SettlementShiftToolbar,
  SettlementShiftCards,
  SettlementShiftTable,
  ShiftDetails,
} from "@/features/cash-settlement";

export function CashboxSettlement() {
  const { t, i18n } = useTranslation("owner");
  const language = i18n.resolvedLanguage || i18n.language || "ar";
  const isAr = language.toLowerCase().startsWith("ar");
  const locale = getIntlLocale(language);
  const labels = getDailySummaryLabels(isAr, t);
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [date, setDate] = useState(() => {
    const requested = searchParams.get("date");
    return requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : todayKey();
  });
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
    const next = new URLSearchParams(window.location.search);
    next.set("date", date);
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
    const pDate = searchParams.get("date");
    if (pDate && /^\d{4}-\d{2}-\d{2}$/.test(pDate) && pDate !== date) setDate(pDate);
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

  const printReport = () => {
    if (!actionsEnabled) {
      toast.error(labels.archiveLoading);
      return;
    }
    if (!report || shifts.length === 0) {
      toast.error(labels.settlementExportEmpty);
      return;
    }
    try {
      printCashSettlement(report, labels, {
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
        <SettlementDaySummary
          progress={progress}
          counts={counts}
          approvalCounts={approvalCounts}
          shiftCount={shifts.length}
          status={status}
          onStatusChange={setStatus}
          labels={labels}
        />

        <SettlementKpiTiles
          summary={summary}
          progress={progress}
          aggregateStatus={aggregateStatus}
          shiftCount={shifts.length}
          labels={labels}
        />

        <section aria-label={labels.shiftDetailsTitle} className="space-y-3">
          <SettlementShiftToolbar
            query={query}
            onQueryChange={setQuery}
            sort={sort}
            onSortChange={setSort}
            status={status}
            onStatusChange={setStatus}
            view={view}
            archiveMonth={archiveMonth}
            selectedShiftId={selectedShiftId}
            onApplyView={applySettlementView}
            resultCount={visibleShifts.length}
            totalCount={shifts.length}
            isFiltering={query !== deferredQuery}
            hasFilters={hasFilters}
            labels={labels}
          />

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
              <SettlementShiftCards
                shifts={visibleShifts}
                labels={labels}
                canSettle={actionsEnabled && Boolean(report?.can_settle)}
                canApprove={actionsEnabled && Boolean(report?.can_approve)}
                settlePending={settlementMutation.isPending}
                settleShiftId={settleShiftId}
                approvalPending={approvalMutation.isPending}
                approvalShiftId={approvalShiftId}
                onSettle={openSettlement}
                onApprove={openApproval}
                onSelectShiftId={setSelectedShiftId}
              />

              <SettlementShiftTable
                shifts={visibleShifts}
                labels={labels}
                canSettle={actionsEnabled && Boolean(report?.can_settle)}
                canApprove={actionsEnabled && Boolean(report?.can_approve)}
                settlePending={settlementMutation.isPending}
                settleShiftId={settleShiftId}
                approvalPending={approvalMutation.isPending}
                approvalShiftId={approvalShiftId}
                onSettle={openSettlement}
                onApprove={openApproval}
                onSelectShiftId={setSelectedShiftId}
                selectedShift={selectedShift}
              />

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
