import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-hot-toast";
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  Download,
  FileText,
  Percent,
  Printer,
  RefreshCw,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";

import { useAuth } from "@/context/AuthContext";
import api from "@/services/api";
import { getIntlLocale } from "@/lib/format/locale";
import { normalizeRole } from "@/lib/access/roles";
import { cn, getApiErrorMessage } from "@/lib/core/utils";
import { Button } from "@/components/ui/button";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { PageHeader } from "@/components/shared/PremiumUI";
import { downloadDashboardCsv } from "@/components/shared/DashboardKit";
import { StatStrip } from "@/components/shared/StatStrip";
import { TableCard } from "@/components/shared/TableCard";

import {
  ApprovalsToolbar,
  DecisionDialog,
  DetailDrawer,
  QUEUE_IDS,
  QueueTable,
  SIZE,
  SavedViewsMenu,
  ageOf,
  isPendingStage,
  queueLabel,
  toQueueRow,
  useApprovalQueues,
  type ApprovalEvent,
  type ApprovalViewPayload,
  type QueueQuery,
  type QueueSort,
  type DecisionAction,
  type DecisionState,
  type ExpenseEditRow,
  type QueueId,
  type QueueRow,
} from "@/features/approvals";

const QUEUE_ICONS = {
  adjustments: FileText,
  expenses: Wallet,
  payroll: Users,
  expenseEdits: Calendar,
  discounts: Percent,
} as const;

const isTabId = (value: string | null): value is QueueId =>
  value !== null && (QUEUE_IDS as string[]).includes(value);

const QUEUE_SORTS: QueueSort[] = ["oldest", "newest", "amount"];

// Elements whose native keyboard behaviour (Enter/Space activation) must win
// over the page-wide shortcuts.
const INTERACTIVE_SELECTOR =
  "button, a[href], input, textarea, select, summary, [role='button'], [role='menuitem'], [role='tab'], [contenteditable='true']";

const sameUserId = (left: unknown, right: unknown): boolean =>
  left !== null &&
  left !== undefined &&
  right !== null &&
  right !== undefined &&
  String(left) === String(right);

const decisionEndpoint = (queue: QueueId, id: number, action: DecisionAction): string => {
  if (queue === "adjustments") return `/invoice-adjustment-requests/${id}/${action}`;
  if (queue === "expenses") return `/expenses/${id}/${action}`;
  if (queue === "expenseEdits") return `/expense-edit-requests/${id}/${action}`;
  if (queue === "discounts") return `/discount-approvals/${id}/${action}`;
  // Payroll approval is the audit step (draft -> audited); paying stays
  // an owner/admin action on the payroll page.
  return action === "approve" ? `/payroll/${id}/audit` : `/payroll/${id}/cancel`;
};

/**
 * Each queue has its own decision payload today: the discount endpoint reads
 * `decision_note`, everything else reads `manager_note`. The field name is a
 * property of the queue, not of the dialog.
 */
const decisionPayload = (queue: QueueId | undefined, note: string): Record<string, string | undefined> =>
  queue === "discounts"
    ? { decision_note: note || undefined }
    : { manager_note: note || undefined };

const EMPTY_DECISION: DecisionState = { open: false, action: "approve", rows: [] };

export default function ApprovalsPage() {
  const { t, i18n } = useTranslation("owner");
  const { user } = useAuth();
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const isRtl = i18n.dir(i18n.resolvedLanguage || i18n.language) === "rtl";
  const [searchParams, setSearchParams] = useSearchParams();

  // `?tab` is the source of truth for the queue, not just the landing value:
  // back/forward and notification deep links must switch it after mount
  // (APPR-14).
  const tabParam = searchParams.get("tab");
  const urlTab: QueueId = isTabId(tabParam) ? tabParam : "adjustments";

  const [activeTab, setActiveTab] = useState<QueueId>(urlTab);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [staleOnly, setStaleOnly] = useState(false);
  const [sort, setSort] = useState<QueueSort>("oldest");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [activeIndex, setActiveIndex] = useState(0);
  const [detail, setDetail] = useState<QueueRow | null>(null);
  const [timeline, setTimeline] = useState<ApprovalEvent[] | null>(null);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [decision, setDecision] = useState<DecisionState>(EMPTY_DECISION);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const queueStripRef = useRef<HTMLDivElement>(null);
  const probedRef = useRef(false);
  const { tabs, fetchTab, probeCounts, lastUpdatedAt } = useApprovalQueues(t);

  const activeState = tabs[activeTab];
  // The poll reads the current page at tick time; depending on the whole
  // `tabs` object recreated the interval on every state update.
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  useEffect(() => {
    setActiveTab(urlTab);
  }, [urlTab]);

  /* ------------------------------------------------------------ reviewer */
  const currentReviewerId = user?.id ?? user?.user_id;
  const currentReviewerRole = normalizeRole(user?.role);
  const currentReviewerIsOwnerAdmin =
    currentReviewerRole === "OWNER" || currentReviewerRole === "ADMIN";

  const canDecideExpenseEdit = useCallback(
    (request: ExpenseEditRow): boolean => {
      if (currentReviewerId === null || currentReviewerId === undefined) return false;
      if (request?.requested_by_user_id === null || request?.requested_by_user_id === undefined) {
        return false;
      }
      if (sameUserId(currentReviewerId, request.requested_by_user_id)) return false;

      const stage = String(request?.status || "").trim().toLowerCase();
      if (stage === "pending_manager" || stage === "pending") {
        return ["MANAGER", "ADMIN"].includes(currentReviewerRole);
      }
      if (stage === "pending_owner") {
        return (
          currentReviewerIsOwnerAdmin &&
          request.manager_reviewed_by_user_id !== null &&
          request.manager_reviewed_by_user_id !== undefined &&
          !sameUserId(currentReviewerId, request.manager_reviewed_by_user_id)
        );
      }
      return false;
    },
    [currentReviewerId, currentReviewerIsOwnerAdmin, currentReviewerRole],
  );

  const expenseEditBlockReason = useCallback(
    (request: ExpenseEditRow): string => {
      if (canDecideExpenseEdit(request)) return "";
      if (sameUserId(currentReviewerId, request?.requested_by_user_id)) {
        return t("approvals.errCannotReviewOwn");
      }
      if (String(request?.status || "").trim().toLowerCase() === "pending_owner") {
        return currentReviewerIsOwnerAdmin
          ? t("approvals.errDistinctReviewerRequired")
          : t("approvals.errOwnerStageRequired");
      }
      return t("approvals.errReviewNotAllowed");
    },
    [canDecideExpenseEdit, currentReviewerId, currentReviewerIsOwnerAdmin, t],
  );

  /**
   * Who asked for this row -- the server's own maker-checker fields. The
   * payload shapes differ per queue, so the mapping lives here once.
   */
  const requesterOf = useCallback((row: QueueRow): unknown => {
    const raw = row.raw as unknown as Record<string, unknown>;
    if (row.queue === "payroll") return raw.created_by_id;
    if (row.queue === "expenses") return raw.created_by_user_id;
    return raw.requested_by_user_id;
  }, []);

  /**
   * Mirrors the server gates (deps.py): the accountant is read/audit only,
   * payroll decisions are owners-only, discounts/adjustments are management,
   * expenses are owners-only, and nobody reviews their own request.
   */
  const canDecide = useCallback(
    (row: QueueRow): boolean => {
      if (row.queue === "expenseEdits") return canDecideExpenseEdit(row.raw as ExpenseEditRow);
      if (sameUserId(currentReviewerId, requesterOf(row))) return false;
      if (row.queue === "expenses" || row.queue === "payroll") {
        return ["OWNER", "ADMIN"].includes(currentReviewerRole);
      }
      return ["OWNER", "ADMIN", "MANAGER"].includes(currentReviewerRole);
    },
    [canDecideExpenseEdit, currentReviewerId, currentReviewerRole, requesterOf],
  );

  const blockedReason = useCallback(
    (row: QueueRow): string => {
      if (row.queue === "expenseEdits") return expenseEditBlockReason(row.raw as ExpenseEditRow);
      if (sameUserId(currentReviewerId, requesterOf(row))) {
        return t("approvals.errCannotReviewOwn");
      }
      if (!canDecide(row)) return t("approvals.errReviewNotAllowed");
      return "";
    },
    [canDecide, currentReviewerId, expenseEditBlockReason, requesterOf, t],
  );

  const actionable = useCallback((row: QueueRow) => isPendingStage(row.queue, row.status), []);

  const canSelect = useCallback(
    (row: QueueRow) => actionable(row) && canDecide(row),
    [actionable, canDecide],
  );

  /* --------------------------------------------------------------- fetch */
  useEffect(() => {
    if (probedRef.current) return;
    probedRef.current = true;
    void probeCounts();
  }, [probeCounts]);

  // One request per keystroke would hammer five queues; the query settles
  // before it reaches the server.
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(query), 300);
    return () => window.clearTimeout(id);
  }, [query]);

  const queueQuery = useMemo<QueueQuery>(
    () => ({ q: debouncedQuery, sort, overdue: staleOnly }),
    [debouncedQuery, sort, staleOnly],
  );

  // Search, order and the overdue filter are applied by the API over the
  // whole queue, not over this page, so page 1 is the only honest page to
  // load after they change.
  useEffect(() => {
    void fetchTab(activeTab, 1, queueQuery);
  }, [activeTab, fetchTab, queueQuery]);

  // Auto-refresh the queue that is on screen, without interrupting a review
  // or a decision in progress.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible" || detail || decision.open) return;
      void probeCounts();
      void fetchTab(activeTab, tabsRef.current[activeTab].page, queueQuery);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [activeTab, decision.open, detail, fetchTab, probeCounts, queueQuery]);

  /* ------------------------------------------------------------ rows/view */
  const queueRows = useMemo(
    () => activeState.items.map((row) => toQueueRow(activeTab, row, t)),
    [activeState.items, activeTab, t],
  );

  const hasFilters = Boolean(query.trim()) || staleOnly;
  const selectableVisible = useMemo(
    () => queueRows.filter((row) => canSelect(row)),
    [queueRows, canSelect],
  );
  const allVisibleSelected =
    selectableVisible.length > 0 && selectableVisible.every((row) => selected.has(row.key));
  const selectedRows = useMemo(
    () => queueRows.filter((row) => selected.has(row.key)),
    [queueRows, selected],
  );

  useEffect(() => {
    setActiveIndex(0);
    setSelected(new Set());
  }, [activeTab, debouncedQuery, staleOnly, sort]);

  // A row that left the page (decision, poll, pagination) must not keep
  // counting in the bulk bar while the action can no longer reach it
  // (APPR-12).
  useEffect(() => {
    setSelected((prev) => {
      if (!prev.size) return prev;
      const visible = new Set(queueRows.map((row) => row.key));
      const next = new Set([...prev].filter((key) => visible.has(key)));
      return next.size === prev.size ? prev : next;
    });
  }, [queueRows]);

  /* ------------------------------------------------------------- actions */
  const selectTab = useCallback(
    (tab: QueueId) => {
      setActiveTab(tab);
      setSelected(new Set());
      setActiveIndex(0);
      setQuery("");
      setStaleOnly(false);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (tab === "adjustments") next.delete("tab");
          else next.set("tab", tab);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  /**
   * The queue index is a filter group, not a tablist, but it keeps the
   * keyboard model the old Radix tablist had: one tab stop, arrows move
   * between queues following the document direction, Home/End jump to the
   * ends. preventDefault also keeps the page-wide arrow shortcuts from
   * moving the table selection while a filter has focus.
   */
  const onQueueStripKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const index = QUEUE_IDS.indexOf(activeTab);
    if (index < 0) return;
    let nextIndex: number | null = null;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = QUEUE_IDS.length - 1;
    else if (
      event.key === "ArrowDown" ||
      (isRtl ? event.key === "ArrowLeft" : event.key === "ArrowRight")
    )
      nextIndex = (index + 1) % QUEUE_IDS.length;
    else if (
      event.key === "ArrowUp" ||
      (isRtl ? event.key === "ArrowRight" : event.key === "ArrowLeft")
    )
      nextIndex = (index - 1 + QUEUE_IDS.length) % QUEUE_IDS.length;
    if (nextIndex === null) return;
    event.preventDefault();
    selectTab(QUEUE_IDS[nextIndex]);
    queueStripRef.current
      ?.querySelectorAll<HTMLButtonElement>("[data-queue-filter]")
      [nextIndex]?.focus();
  };

  const applyView = useCallback(
    (view: ApprovalViewPayload) => {
      const tab = view.tab && isTabId(view.tab) ? view.tab : activeTab;
      if (tab !== activeTab) selectTab(tab);
      // A saved view is stored JSON, not a typed value: the generic store
      // accepts any payload, so `q` can come back as a number and
      // `query.trim()` would throw on the next render. Normalize instead of
      // trusting the cast (APPR-17).
      const nextQuery =
        typeof view.q === "string" ? view.q : view.q == null ? "" : String(view.q);
      setQuery(nextQuery);
      // Skip the debounce: the view is an explicit, settled choice.
      setDebouncedQuery(nextQuery);
      const nextSort = QUEUE_SORTS.includes(view.sort as QueueSort)
        ? (view.sort as QueueSort)
        : "oldest";
      setSort(nextSort);
      setStaleOnly(Boolean(view.overdue));
    },
    [activeTab, selectTab],
  );

  const refresh = useCallback(() => {
    void probeCounts();
    void fetchTab(activeTab, tabs[activeTab].page, queueQuery);
  }, [activeTab, fetchTab, probeCounts, queueQuery, tabs]);

  const changePage = useCallback(
    (page: number) => {
      // Selection is page-scoped by design; carrying it across pages made the
      // counter say 5 while the bulk action only saw 1 (APPR-12).
      setSelected(new Set());
      setActiveIndex(0);
      void fetchTab(activeTab, page, queueQuery);
    },
    [activeTab, fetchTab, queueQuery],
  );

  // The page already ships `exportCsv`/`print` labels: wire them instead of
  // leaving dead keys behind (APPR-19). The export is the page on screen --
  // the same rows the table shows -- not a silent server-wide dump.
  const exportCsv = useCallback(() => {
    if (!queueRows.length) return;
    downloadDashboardCsv(`approvals-${activeTab}.csv`, [
      [
        t("approvals.thReference"),
        t("approvals.thOperation"),
        t("approvals.thAmount"),
        t("approvals.thStatus"),
        t("approvals.thAge"),
      ],
      ...queueRows.map((row) => [
        row.reference,
        [row.subject, row.context].filter(Boolean).join(" · "),
        row.amount ?? "",
        row.statusLabel,
        ageOf(row.createdAt, t)?.text ?? "",
      ]),
    ]);
  }, [activeTab, queueRows, t]);

  const toggleRow = useCallback((row: QueueRow) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(row.key)) next.delete(row.key);
      else next.add(row.key);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setSelected(
      allVisibleSelected ? new Set() : new Set(selectableVisible.map((row) => row.key)),
    );
  }, [allVisibleSelected, selectableVisible]);

  const openDecision = useCallback(
    (rows: QueueRow[], action: DecisionAction) => {
      const eligible = rows.filter((row) => canSelect(row));
      if (!eligible.length) {
        toast.error(t("approvals.noEligibleRows"));
        return;
      }
      setDetail(null);
      setNote("");
      setDecision({ open: true, action, rows: eligible });
    },
    [canSelect, t],
  );

  const confirmDecision = useCallback(async () => {
    if (!decision.rows.length) return;
    if (decision.action === "reject" && !note.trim()) {
      toast.error(t("approvals.rejectReasonRequired"));
      return;
    }

    setSubmitting(true);
    const results = await Promise.allSettled(
      decision.rows.map(async (row) => {
        await api.post(
          decisionEndpoint(row.queue, row.id, decision.action),
          decisionPayload(row.queue, note.trim()),
        );
      }),
    );
    setSubmitting(false);

    const ok = results.filter((result) => result.status === "fulfilled").length;
    const failed = results.length - ok;
    const firstFailure = results.find((result) => result.status === "rejected") as
      | PromiseRejectedResult
      | undefined;

    if (failed === 0) {
      toast.success(
        decision.rows.length > 1
          ? t("approvals.bulkResult", { ok, failed })
          : decision.action === "approve"
            ? t("approvals.toastApproved")
            : t("approvals.toastRejected"),
      );
    } else if (ok === 0) {
      toast.error(getApiErrorMessage(firstFailure?.reason, t("approvals.toastSaveFailed")));
    } else {
      toast.error(t("approvals.bulkResult", { ok, failed }));
    }

    if (ok > 0) {
      const queues = Array.from(new Set(decision.rows.map((row) => row.queue)));
      setDecision(EMPTY_DECISION);
      setNote("");
      setSelected(new Set());
      await Promise.all(
        queues.map((queue) => fetchTab(queue, tabs[queue].page, queueQuery)),
      );
      void probeCounts();
    }
  }, [decision, fetchTab, note, probeCounts, queueQuery, t, tabs]);

  /* ----------------------------------------------------------- shortcuts */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        Boolean(target.closest("input, textarea, select, [contenteditable='true']"));

      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (typing || decision.open) return;
      // A key already handled by the focused control (or by another handler)
      // is not ours to re-handle.
      if (event.defaultPrevented) return;

      if (detail) {
        if (event.key === "a" || event.key === "A") {
          event.preventDefault();
          openDecision([detail], "approve");
        } else if (event.key === "r" || event.key === "R") {
          event.preventDefault();
          openDecision([detail], "reject");
        }
        return;
      }

      if (!queueRows.length) return;
      if (event.key === "j" || event.key === "J" || event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((index) => {
          const next = Math.min(index + 1, queueRows.length - 1);
          document.getElementById(queueRows[next].key)?.scrollIntoView({ block: "nearest" });
          return next;
        });
      } else if (event.key === "k" || event.key === "K" || event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((index) => {
          const next = Math.max(index - 1, 0);
          document.getElementById(queueRows[next].key)?.scrollIntoView({ block: "nearest" });
          return next;
        });
      } else if (event.key === "Enter") {
        // Enter on a focused button/checkbox/link belongs to that control:
        // preventing its default here made "اعتماد" open the drawer instead.
        const element = event.target instanceof HTMLElement ? event.target : null;
        if (element?.closest(INTERACTIVE_SELECTOR)) return;
        const row = queueRows[Math.min(activeIndex, queueRows.length - 1)];
        if (row) {
          event.preventDefault();
          setDetail(row);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, decision.open, detail, queueRows, openDecision]);

  /* ------------------------------------------------------------ timeline */
  // The row payload carries the request; the decision timeline lives behind
  // the detail endpoint, fetched only when the drawer opens.
  useEffect(() => {
    if (!detail) {
      setTimeline(null);
      return;
    }
    let cancelled = false;
    setTimeline(null);
    setTimelineLoading(true);
    api
      .get(`/approvals/${detail.queue}/${detail.id}`)
      .then((res) => {
        if (!cancelled) setTimeline((res?.data?.timeline ?? []) as ApprovalEvent[]);
      })
      .catch(() => {
        if (!cancelled) setTimeline([]);
      })
      .finally(() => {
        if (!cancelled) setTimelineLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detail]);

  /* ------------------------------------------------------------- summary */
  const totalPending = QUEUE_IDS.reduce((sum, queue) => sum + tabs[queue].total, 0);
  // SLA figures come from the summary endpoint over the WHOLE queue. They
  // used to be derived from the current page of rows, so a late request on
  // page 2 read as "0 overdue".
  const overdueCount = activeState.overdue;
  const oldestAge = ageOf(activeState.oldestAt ?? undefined, t);
  const lastUpdatedLabel = lastUpdatedAt
    ? t("approvals.lastUpdated", {
        time: new Date(lastUpdatedAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }),
      })
    : null;

  const activeRow = queueRows[Math.min(activeIndex, Math.max(queueRows.length - 1, 0))] ?? null;
  const emptyMessage =
    activeTab === "adjustments"
      ? t("approvals.noPendingAdjustments")
      : activeTab === "expenses"
        ? t("approvals.noPendingExpenses")
        : activeTab === "payroll"
          ? t("approvals.noPendingPayroll")
          : activeTab === "discounts"
            ? t("approvals.noPendingDiscounts")
            : t("approvals.noPendingExpenseEdits");
  const emptyTitle = activeState.error
    ? t("approvals.loadFailed")
    : hasFilters
      ? t("approvals.noResultsTitle")
      : emptyMessage;
  const emptyDescription = activeState.error
    ? undefined
    : hasFilters
      ? t("approvals.noResultsHint")
      : t("approvals.emptyHint");
  const emptyAction = activeState.error ? (
    <Button variant="outline" size="sm" onClick={refresh}>
      {t("approvals.refresh")}
    </Button>
  ) : hasFilters ? (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        setQuery("");
        setStaleOnly(false);
      }}
    >
      {t("approvals.clearFilters")}
    </Button>
  ) : (
    <Button variant="outline" size="sm" onClick={refresh}>
      {t("approvals.refresh")}
    </Button>
  );

  return (
    <div className="erp-page-container pb-16 selection:bg-accent/20">
      <PageHeader
        title={t("approvals.title")}
        subtitle={t("approvals.subtitle")}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={exportCsv}
              disabled={!queueRows.length}
              className="gap-1.5"
              aria-label={t("approvals.exportCsv")}
            >
              <Download size={14} aria-hidden="true" />
              <span className="hidden sm:inline">{t("approvals.exportCsv")}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.print()}
              className="gap-1.5"
              aria-label={t("approvals.print")}
            >
              <Printer size={14} aria-hidden="true" />
              <span className="hidden sm:inline">{t("approvals.print")}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={refresh}
              disabled={activeState.loading}
              className="gap-1.5"
            >
              <RefreshCw
                size={14}
                aria-hidden="true"
                className={activeState.loading ? "animate-spin" : ""}
              />
              {t("approvals.refresh")}
            </Button>
          </>
        }
      />

      <StatStrip
        items={[
          {
            label: t("approvals.statTotalPending"),
            value: totalPending,
            icon: ShieldCheck,
          },
          {
            label: t("approvals.statActiveQueue"),
            value: activeState.total,
            icon: QUEUE_ICONS[activeTab],
          },
          {
            label: t("approvals.statSlaOverdue"),
            value: overdueCount,
            icon: AlertTriangle,
            tone: overdueCount > 0 ? "danger" : "default",
          },
          {
            label: t("approvals.statOldest"),
            value: oldestAge?.text ?? "—",
            icon: Clock,
          },
        ]}
      />
      <p className="mt-1.5 text-[10px] font-medium text-content-tertiary">
        {t("approvals.pageScopeHint")}
      </p>

      {/* ------------------------------------------------------ queue index */}
      {/*
        The queues narrow one shared table; they do not switch panels. A
        tablist without tabpanels emits aria-controls that point at nothing
        (axe aria-valid-attr-value), so this is a group of toggle buttons with
        aria-pressed -- the same pattern as SecondarySwitcher.
      */}
      <div
        ref={queueStripRef}
        role="group"
        aria-label={t("approvals.queueFilterLabel")}
        onKeyDown={onQueueStripKeyDown}
        className="mt-5 flex h-auto w-full items-center justify-start gap-1 overflow-x-auto rounded-xl bg-sunken p-1 text-content-secondary sm:w-auto"
      >
        {QUEUE_IDS.map((queue) => {
          const Icon = QUEUE_ICONS[queue];
          const count = tabs[queue].total;
          const isActive = queue === activeTab;
          return (
            <button
              key={queue}
              type="button"
              data-queue-filter
              aria-pressed={isActive}
              tabIndex={isActive ? 0 : -1}
              onClick={() => selectTab(queue)}
              className={cn(
                "inline-flex h-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 text-xs font-bold ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 sm:text-sm",
                isActive
                  ? "bg-raised text-content shadow-sm"
                  : "text-content-secondary hover:bg-raised/50",
              )}
            >
              <Icon size={15} aria-hidden="true" className={isActive ? "text-accent" : ""} />
              {queueLabel(queue, t)}
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums transition-colors",
                  isActive ? "bg-accent/10 text-accent" : "bg-canvas text-content-tertiary",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* --------------------------------------------------------- toolbar */}
      <ApprovalsToolbar
        query={query}
        onQueryChange={setQuery}
        staleOnly={staleOnly}
        onStaleOnlyChange={setStaleOnly}
        sort={sort}
        onSortChange={setSort}
        shown={queueRows.length}
        total={activeState.resultTotal}
        lastUpdatedLabel={lastUpdatedLabel}
        searchRef={searchRef}
        trailing={
          <SavedViewsMenu
            current={{ tab: activeTab, q: query, sort, overdue: staleOnly }}
            onApply={applyView}
            t={t}
          />
        }
        t={t}
      />

      {/* ----------------------------------------------------- bulk actions */}
      {selectedRows.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-accent/30 bg-accent/[0.06] px-3 py-2">
          <span className="text-xs font-extrabold tabular-nums text-content">
            {t("approvals.selectedCount", { count: selectedRows.length })}
          </span>
          <Button
            size="sm"
            className="h-8 min-h-0"
            onClick={() => openDecision(selectedRows, "approve")}
          >
            <Check size={14} aria-hidden="true" />
            {t("approvals.bulkApprove")}
          </Button>
          <Button
            size="sm"
            variant="dangerSoft"
            className="h-8 min-h-0"
            onClick={() => openDecision(selectedRows, "reject")}
          >
            <X size={14} aria-hidden="true" />
            {activeTab === "payroll" ? t("approvals.bulkCancelPayroll") : t("approvals.bulkReject")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="ms-auto h-8 min-h-0"
            onClick={() => setSelected(new Set())}
          >
            {t("approvals.clearSelection")}
          </Button>
        </div>
      )}

      {activeState.error && activeState.items.length > 0 && (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-bg px-3 py-2 text-xs font-bold text-danger"
        >
          <span>{t("approvals.loadFailed")}</span>
          <Button variant="outline" size="sm" onClick={refresh}>
            {t("approvals.refresh")}
          </Button>
        </div>
      )}

      <TableCard
        title={queueLabel(activeTab, t)}
        description={activeTab === "expenseEdits" ? t("approvals.expenseEditsHint") : undefined}
        count={activeState.resultTotal}
        loading={!activeState.loaded}
        empty={activeState.loaded && !activeState.loading && queueRows.length === 0}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
        emptyAction={emptyAction}
        footer={
          activeState.resultTotal > SIZE ? (
            <Pagination
              paginator={createPaginationState({
                page: activeState.page,
                size: SIZE,
                total: activeState.resultTotal,
              })}
              onPageChange={changePage}
              showSizeChanger={false}
              locale={locale.startsWith("ar") ? "ar" : "en"}
            />
          ) : undefined
        }
      >
        <QueueTable
          rows={queueRows}
          selected={selected}
          activeKey={activeRow?.key ?? null}
          canSelect={canSelect}
          canDecide={canDecide}
          blockedReason={blockedReason}
          onToggle={toggleRow}
          onToggleAll={toggleAll}
          onOpen={setDetail}
          onApprove={(row) => openDecision([row], "approve")}
          onReject={(row) => openDecision([row], "reject")}
          t={t}
        />
      </TableCard>

      <p className="mt-3 text-[11px] font-bold text-content-tertiary">
        {t("approvals.shortcutsHint")}
      </p>

      <DetailDrawer
        row={detail}
        onClose={() => setDetail(null)}
        onApprove={(row) => openDecision([row], "approve")}
        onReject={(row) => openDecision([row], "reject")}
        canDecide={canDecide}
        blockedReason={blockedReason}
        actionable={actionable}
        timeline={timeline}
        timelineLoading={timelineLoading}
        t={t}
        locale={locale}
      />

      <DecisionDialog
        open={decision.open}
        action={decision.action}
        rows={decision.rows}
        note={note}
        onNoteChange={setNote}
        onOpenChange={(open) => !submitting && setDecision((prev) => ({ ...prev, open }))}
        onConfirm={() => void confirmDecision()}
        submitting={submitting}
        t={t}
      />
    </div>
  );
}
