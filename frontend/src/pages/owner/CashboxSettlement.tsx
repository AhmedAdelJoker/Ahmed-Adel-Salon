import { useDeferredValue, useEffect, useMemo, useState } from "react";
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
  FileText,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
  WalletCards,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";


import { EmptyState } from "@/components/shared/EmptyState";
import { PageShell } from "@/components/shared/PageShell";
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
import { getTypeLabel, getPaymentLabel } from "@/features/cashbox/utils/cashboxHelpers";
import { DateCommandBar } from "@/features/daily-summary/DateCommandBar";
import { KpiTile } from "@/features/daily-summary/KpiTile";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  buildCashSettlementCsv,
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
import {
  downloadCsv,
  todayKey,
} from "@/features/daily-summary/utils";
import { approveCashSettlement, settleShift, useCashSettlement } from "@/hooks/useApi";
import { cn, formatCurrency, getApiErrorMessage } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import { salonTime } from "@/lib/format/salonTime";

import {
  ApprovalBadge,
  DayArchive,
  Money,
  SettlementAction,
  SettlementDialog,
  ApprovalDialog,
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
  const [date, setDate] = useState(() => {
    const requested = searchParams.get("date");
    return requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : todayKey();
  });
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [status, setStatus] = useState<SettlementStatusFilter>("all");
  const [sort, setSort] = useState<SettlementSort>("latest");
  const [selectedShiftId, setSelectedShiftId] = useState<number | null>(null);
  const [settleShiftId, setSettleShiftId] = useState<number | null>(null);
  const [approvalShiftId, setApprovalShiftId] = useState<number | null>(null);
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
  const summary = report?.summary;
  const totalVariance = Number(summary?.total_variance || 0);
  const aggregateStatus: SettlementStatus =
    shifts.length === 0
      ? "unsettled"
      : totalVariance > 0.01 + 1e-9
        ? "shortage"
        : totalVariance < -0.01 - 1e-9
          ? "overage"
          : "settled";
  const hasFilters = Boolean(query.trim()) || status !== "all";

  const typeLabel = (type: string) =>
    type === "settlement_correction" ? t("cashbox.typeCorrection") : getTypeLabel(type, t);
  const paymentLabel = (method?: string | null) => getPaymentLabel(method, t);

  useEffect(() => {
    const next = new URLSearchParams(window.location.search);
    next.set("date", date);
    next.set("view", view);
    next.set("archiveMonth", archiveMonth);
    setSearchParams(next, { replace: true });
  }, [date, view, archiveMonth, setSearchParams]);

  const changeDate = (next: string) => {
    if (!next || next === date) return;
    setDate(next);
    setQuery("");
    setStatus("all");
    setSelectedShiftId(null);
    setSettleShiftId(null);
    setApprovalShiftId(null);
  };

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

  const settlementMutation = useMutation({
    mutationFn: ({ id, countedCash, note, denominationsJson }: { id: number; countedCash: number; note: string; denominationsJson?: string }) =>
      settleShift(id, {
        counted_cash: countedCash,
        settlement_note: note || undefined,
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

  const exportReport = () => {
    if (!actionsEnabled) {
      toast.error(labels.archiveLoading);
      return;
    }
    if (!report || shifts.length === 0) {
      toast.error(labels.settlementExportEmpty);
      return;
    }
    try {
      downloadCsv(
        `cash_settlement_${date}.csv`,
        buildCashSettlementCsv(report, labels, typeLabel),
      );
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
      <header className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between print:hidden">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-accent/20 bg-accent/10 text-content-accent shadow-soft"
          >
            <WalletCards size={23} strokeWidth={1.8} />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-black uppercase tracking-[0.16em] text-content-accent">
              {labels.settlementEyebrow}
            </p>
            <h1 className="mt-1 font-display text-2xl font-black tracking-tight text-content sm:text-3xl">
              {labels.settlementTitle}
            </h1>
            <p className="mt-1 max-w-2xl text-xs font-bold leading-relaxed text-content-secondary sm:text-sm">
              {labels.settlementSubtitle}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-line bg-sunken/50 p-1" role="group" aria-label={labels.settlementTitle}>
            <button
              type="button"
              aria-pressed={view === "day"}
              onClick={() => setView("day")}
              className={[
                "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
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
                "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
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
        </div>
      </header>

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
            <p className="flex items-center gap-2 text-[11px] font-bold text-content-secondary xl:justify-end">
              <FileText size={14} aria-hidden="true" />
              {labels.settlementProgress(progress.counted, progress.total)}
            </p>
          </div>
        </div>
      ) : null}

      {isFetching && report?.date !== date ? (
        <p role="status" className="text-xs font-bold text-content-secondary">
          {labels.archiveLoading}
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
        <section>
          <div className="relative overflow-hidden rounded-2xl border border-accent/15 bg-gradient-to-br from-accent/10 via-raised to-raised p-5 shadow-soft">
            <div aria-hidden="true" className="absolute -end-10 -top-14 h-40 w-40 rounded-full bg-accent/5" />
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[11px] font-black uppercase tracking-widest text-content-accent">
                  {labels.settlementDaySummary}
                </p>
                <p className="mt-1 font-display text-xl font-black text-content">
                  {labels.settlementProgress(progress.counted, progress.total)}
                </p>
                <p className="mt-1 text-xs font-bold text-content-secondary">
                  {counts.unsettled > 0
                    ? labels.settlementPending(counts.unsettled)
                    : progress.total > 0
                      ? labels.settlementRecordedHint
                      : labels.settlementNoShiftsHint}
                </p>
                <p className="mt-2 flex items-center gap-1.5 text-[11px] font-black text-content-accent">
                  <BadgeCheck size={14} aria-hidden="true" />
                  {labels.settlementApprovalSummary(approvalCounts.approved, progress.counted)}
                  {approvalCounts.pending > 0 ? ` · ${labels.settlementPendingApproval}: ${approvalCounts.pending}` : ""}
                </p>
              </div>
              <div className="w-full sm:max-w-56">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-black">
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
            <div className="relative mt-4 flex flex-wrap gap-2 print:hidden">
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
                      "inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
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
          </div>

        </section>

        <section aria-label={labels.settlementDaySummary} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiTile
            label={labels.settlementExpected}
            value={formatCurrency(summary?.total_expected)}
            icon={Banknote}
            tint="info"
            context={labels.settlementProgress(shifts.length, shifts.length)}
          />
          <KpiTile
            label={labels.settlementActual}
            value={formatCurrency(summary?.total_actual)}
            icon={WalletCards}
            tint="neutral"
            context={labels.settlementProgress(progress.counted, progress.total)}
          />
          <KpiTile
            label={labels.settlementVariance}
            value={formatSettlementVariance(summary?.total_variance)}
            icon={ArrowRightLeft}
            tint={aggregateStatus === "shortage" ? "danger" : aggregateStatus === "overage" ? "warning" : "success"}
            context={settlementStatusLabel(aggregateStatus, labels)}
          />
          <KpiTile
            label={labels.settlementNetFlow}
            value={formatCurrency(summary?.net_flow)}
            icon={ArrowRightLeft}
            tint="neutral"
            context={`${labels.settlementCashIn} ${formatCurrency(summary?.total_in)} − ${labels.settlementCashOut} ${formatCurrency(summary?.total_out)}`}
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
                    className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-content-secondary hover:bg-sunken hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <div className="relative">
                <SlidersHorizontal size={14} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-secondary" />
                <Label htmlFor="settlement-status" className="sr-only">{labels.settlementFilterStatus}</Label>
                <select
                  id="settlement-status"
                  value={status}
                  onChange={(event) => setStatus(event.target.value as SettlementStatusFilter)}
                  className="h-11 w-full appearance-none rounded-xl border border-line bg-raised ps-9 pe-8 text-xs font-bold text-content outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-44"
                >
                  <option value="all">{labels.settlementAllStatuses}</option>
                  <option value="unsettled">{labels.settlementUnsettled}</option>
                  <option value="shortage">{labels.settlementShortage}</option>
                  <option value="overage">{labels.settlementOverage}</option>
                  <option value="settled">{labels.settlementSettled}</option>
                </select>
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
            </div>
          </div>

          <div
            aria-busy={query !== deferredQuery}
            className="flex min-h-8 items-center justify-between gap-3"
          >
            <p role="status" className="text-[11px] font-bold tabular-nums text-content-secondary">
              {labels.settlementResults(visibleShifts.length, shifts.length)}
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
                    actionPending={
                      (settlementMutation.isPending && settleShiftId === selectedShift.id) ||
                      (approvalMutation.isPending && approvalShiftId === selectedShift.id)
                    }
                    onSettle={openSettlement}
                    onApprove={openApproval}
                  />
                </div>
              ) : null}
            </div>
          )}

          {mobileShift ? (
            <div className="xl:hidden">
              <ShiftDetails
                shift={mobileShift}
                labels={labels}
                typeLabel={typeLabel}
                paymentLabel={paymentLabel}
                canSettle={actionsEnabled && Boolean(report?.can_settle)}
                canApprove={actionsEnabled && Boolean(report?.can_approve)}
                actionPending={
                  (settlementMutation.isPending && settleShiftId === mobileShift.id) ||
                  (approvalMutation.isPending && approvalShiftId === mobileShift.id)
                }
                onSettle={openSettlement}
                onApprove={openApproval}
                onClose={() => setSelectedShiftId(null)}
                mobile
              />
            </div>
          ) : null}
        </section>
      </div>
      )}

      {settlementShift ? (
        <SettlementDialog
          shift={settlementShift}
          labels={labels}
          pending={settlementMutation.isPending}
          onClose={() => setSettleShiftId(null)}
          onSubmit={async (countedCash, note, denominationsJson) => {
            await settlementMutation.mutateAsync({ id: settlementShift.id, countedCash, note, denominationsJson });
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
    </PageShell>
  );
}

export default CashboxSettlement;
