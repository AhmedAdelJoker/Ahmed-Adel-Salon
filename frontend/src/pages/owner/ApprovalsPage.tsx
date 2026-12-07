import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";
import { normalizeRole, roleTranslationKey } from "@/lib/access/roles";
import { parseServerStamp } from "@/lib/format/salonTime";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import api from "@/services/api";
import { adaptList } from "@/services/apiAdapter";
import { formatCurrency, getApiErrorMessage } from "@/lib/core/utils";
import { expenseCatLabelFor } from "@/features/financial-reports/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TableCard } from "@/components/shared/TableCard";
import { PageHeader } from "@/components/shared/PremiumUI";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import {
  RefreshCw,
  FileText,
  ShieldCheck,
  Wallet,
  Users,
  Calendar,
  Clock,
  Inbox,
} from "lucide-react";

type TabId = "adjustments" | "expenses" | "payroll" | "expenseEdits";

interface ApprovalRowBase {
  id: number;
  status?: string;
  created_at?: string | null;
  reason?: string | null;
  notes?: string | null;
  description?: string | null;
}

interface AdjustmentRow extends ApprovalRowBase {
  invoice_id?: number;
  invoice_no?: string | null;
  request_type?: string;
  requested_by_name?: string | null;
  requested_values?: Record<string, unknown> | null;
  old_values?: Record<string, unknown> | null;
  requested_discount_amount?: number | string | null;
}

interface ExpenseRow extends ApprovalRowBase {
  recipient_name?: string | null;
  amount?: number | string | null;
  category?: string | null;
  expense_date?: string | null;
}

interface ExpenseEditRow extends ApprovalRowBase {
  expense_id?: number;
  expense_title?: string | null;
  requested_by_user_id?: number | string | null;
  requested_by_name?: string | null;
  requested_by_role?: string | null;
  requested_values?: Record<string, unknown> | null;
  old_values?: Record<string, unknown> | null;
  manager_reviewed_by_user_id?: number | string | null;
  manager_reviewed_by_name?: string | null;
  manager_reviewed_at?: string | null;
  manager_decision_note?: string | null;
}

interface PayrollRow extends ApprovalRowBase {
  employee_name?: string | null;
  period_month?: number | string;
  period_year?: number | string;
  net_salary?: number | string | null;
  base_salary?: number | string | null;
}

type ApprovalRow = AdjustmentRow | ExpenseRow | ExpenseEditRow | PayrollRow;

type DecisionDialog = {
  open: boolean;
  action: "approve" | "reject";
  tab: TabId;
  request: ApprovalRow | null;
};

type TabState<Row extends ApprovalRowBase = ApprovalRow> = {
  items: Row[];
  total: number;
  page: number;
  loaded: boolean;
  loading: boolean;
  error: boolean;
};

type TabStates = {
  adjustments: TabState<AdjustmentRow>;
  expenses: TabState<ExpenseRow>;
  payroll: TabState<PayrollRow>;
  expenseEdits: TabState<ExpenseEditRow>;
};

const SIZE = 20;
const TAB_IDS: TabId[] = ["adjustments", "expenses", "payroll", "expenseEdits"];
const emptyTab = <Row extends ApprovalRowBase>(): TabState<Row> => ({
  items: [],
  total: 0,
  page: 1,
  loaded: false,
  loading: false,
  error: false,
});

function isTabId(value: string | null): value is TabId {
  return value !== null && (TAB_IDS as string[]).includes(value);
}

export default function ApprovalsPage() {
  const { t, i18n } = useTranslation("owner");
  const { t: tCommon } = useTranslation("common");
  const { user } = useAuth();
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = useMemo(() => {
    const fromUrl = searchParams.get("tab");
    return isTabId(fromUrl) ? fromUrl : "adjustments";
    // Only the landing value matters; later param changes are ours.
  }, []);

  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const [tabs, setTabs] = useState<TabStates>({
    adjustments: emptyTab<AdjustmentRow>(),
    expenses: emptyTab<ExpenseRow>(),
    payroll: emptyTab<PayrollRow>(),
    expenseEdits: emptyTab<ExpenseEditRow>(),
  });
  const [detailItem, setDetailItem] = useState<ApprovalRow | null>(null);
  const [detailTab, setDetailTab] = useState<TabId>("adjustments");
  const [detailOpen, setDetailOpen] = useState(false);
  const [decisionDialog, setDecisionDialog] = useState<DecisionDialog>({
    open: false,
    action: "approve",
    tab: "adjustments",
    request: null,
  });
  const [managerNote, setManagerNote] = useState("");
  const [submittingId, setSubmittingId] = useState<string | number | null>(null);
  const probedRef = useRef(false);

  const patchTab = useCallback((tab: TabId, patch: Partial<TabState<ApprovalRow>>) => {
    setTabs((prev) => ({ ...prev, [tab]: { ...prev[tab], ...patch } }) as TabStates);
  }, []);

  const selectTab = useCallback(
    (tab: TabId) => {
      setActiveTab(tab);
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

  /* ---------------------------------------------------------------- helpers */
  const monthName = (n: number | string | undefined): string => {
    const m = Number(n);
    if (n === undefined || n === null || Number.isNaN(m)) return "—";
    return m >= 1 && m <= 12 ? t(`payroll.months.m${m}`) : String(n);
  };

  const statusLabel = (status?: string | null): string => {
    const s = String(status || "").toLowerCase();
    if (s === "paid") return t("payroll.statusPaid");
    if (s === "cancelled") return t("payroll.statusCancelled");
    if (s === "audited") return t("payroll.statusAudited");
    if (s === "calculated") return t("payroll.statusCalculated");
    if (s === "pending") return t("approvals.statusPending");
    if (s === "pending_manager") return t("approvals.stagePendingManager");
    if (s === "pending_owner") return t("approvals.stagePendingOwner");
    if (s === "approved") return t("approvals.statusApproved");
    if (s === "rejected") return t("approvals.statusRejected");
    return s ? s : t("approvals.statusCancelled");
  };

  const methodLabel = (v: unknown): string => {
    const k = String(v || "").trim().toLowerCase();
    if (k === "cash") return t("expensesArch.methodCash");
    if (k === "card") return t("expensesArch.methodCard");
    if (k === "bank_transfer") return t("expensesArch.methodBankTransfer");
    if (k === "wallet") return t("expensesArch.methodWallet");
    return k ? k : "—";
  };

  const rowStatusLabel = (r: ApprovalRowBase, tab: TabId): string => {
    const s = String(r.status || "").toLowerCase();
    if (tab === "expenses") {
      if (s === "pending_audit") return t("approvals.statusPending");
      if (s === "approved") return t("approvals.statusApproved");
      if (s === "rejected") return t("approvals.statusRejected");
      return s ? s : t("approvals.statusCancelled");
    }
    return statusLabel(s);
  };

  const rowStatusVariant = (r: ApprovalRowBase): "success" | "danger" | "secondary" | "warning" => {
    const s = String(r.status || "").toLowerCase();
    if (s === "approved") return "success";
    if (s === "rejected" || s === "cancelled") return "danger";
    if (s === "audited" || s === "recorded") return "warning";
    return "secondary";
  };

  const typeLabel = (type?: string | null): string => {
    if (type === "discount") return t("approvals.typeDiscount");
    if (type === "payment_method") return t("approvals.typePaymentMethod");
    if (type === "void") return t("approvals.typeVoid");
    return type || "—";
  };

  const adjustmentAmount = (r: AdjustmentRow): string => {
    const raw =
      r.requested_values?.new_value ??
      r.requested_values?.amount ??
      r.requested_discount_amount ??
      "";
    const num = Number(raw);
    return Number.isFinite(num) ? formatCurrency(num) : String(raw || "—");
  };

  const formatDateTime = (value?: string | null, includeTime = false): string => {
    if (!value) return "—";
    const parsed = parseServerStamp(value);
    if (!parsed) return String(value);
    return includeTime
      ? parsed.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })
      : parsed.toLocaleDateString(locale);
  };

  // How long a request has been waiting — the queue's most actionable fact.
  const ageOf = (value?: string | null): { text: string; stale: boolean } | null => {
    if (!value) return null;
    const parsed = parseServerStamp(value);
    if (!parsed) return null;
    const minutes = Math.max(0, Math.floor((Date.now() - parsed.getTime()) / 60000));
    if (minutes < 60) return { text: t("approvals.ageMinutes", { count: Math.max(1, minutes) }), stale: false };
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return { text: t("approvals.ageHours", { count: hours }), stale: hours >= 12 };
    return { text: t("approvals.ageDays", { count: Math.floor(hours / 24) }), stale: true };
  };

  const getRequestId = (
    request: ApprovalRow | null | undefined,
  ): string | number | null => request?.id ?? null;

  const getInvoiceNo = (request: ApprovalRow | null | undefined): string => {
    const invoiceNo = (request as AdjustmentRow | undefined)?.invoice_no;
    if (invoiceNo) return invoiceNo;
    const id = getRequestId(request);
    return id === null ? "—" : String(id);
  };

  const sameUserId = (left: unknown, right: unknown): boolean =>
    left !== null && left !== undefined && right !== null && right !== undefined &&
    String(left) === String(right);

  const currentReviewerId = user?.id ?? user?.user_id;
  const currentReviewerRole = normalizeRole(user?.role);
  const currentReviewerIsOwnerAdmin =
    currentReviewerRole === "OWNER" || currentReviewerRole === "ADMIN";

  const canDecide = (request: ExpenseEditRow): boolean => {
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
      return currentReviewerIsOwnerAdmin &&
        request.manager_reviewed_by_user_id !== null &&
        request.manager_reviewed_by_user_id !== undefined &&
        !sameUserId(currentReviewerId, request.manager_reviewed_by_user_id);
    }
    return false;
  };

  const expenseEditDecisionBlockReasonKey = (request: ExpenseEditRow): string => {
    if (canDecide(request)) return "";
    if (sameUserId(currentReviewerId, request?.requested_by_user_id)) {
      return "approvals.errCannotReviewOwn";
    }
    if (String(request?.status || "").trim().toLowerCase() === "pending_owner") {
      return currentReviewerIsOwnerAdmin
        ? "approvals.errDistinctReviewerRequired"
        : "approvals.errOwnerStageRequired";
    }
    return "approvals.errReviewNotAllowed";
  };

  const isExpenseEditOpenStage = (status: unknown): boolean =>
    ["pending_manager", "pending_owner", "pending"].includes(String(status || "").trim().toLowerCase());

  /* ------------------------------------------------------------------ fetch */
  const headerTotal = (res: any, fallback: number): number => {
    const total = Number(res?.headers?.["x-total-count"]);
    return Number.isFinite(total) ? total : fallback;
  };

  const fetchTab = useCallback(
    async (tab: TabId, page: number) => {
      patchTab(tab, { loading: true, error: false });
      try {
        let data: any[];
        let total: number;
        if (tab === "adjustments") {
          const res = await api.get("/invoice-adjustment-requests", {
            params: { status: "pending", limit: SIZE, offset: (page - 1) * SIZE },
          });
          data = adaptList(res);
          total = headerTotal(res, data.length);
        } else if (tab === "expenses") {
          const res = await api.get("/expenses", {
            params: { status: "pending_audit", page, size: SIZE },
          });
          data = adaptList(res);
          total = headerTotal(res, data.length);
        } else if (tab === "expenseEdits") {
          const res = await api.get("/expense-edit-requests", {
            params: { status: "open", limit: SIZE, offset: (page - 1) * SIZE },
          });
          data = adaptList(res);
          total = headerTotal(res, data.length);
        } else {
          // Server-side status filter: draft is the pending-approval state
          // the audit endpoint accepts. (Paging over every record and
          // filtering in the browser buried pending drafts beyond page 1.)
          const res = await api.get("/payroll", {
            params: { status: "draft", page, size: SIZE },
          });
          data = adaptList(res);
          total = headerTotal(res, data.length);
        }
        patchTab(tab, { items: data, total, page, loaded: true, loading: false });
      } catch {
        patchTab(tab, { items: [], total: 0, loaded: true, loading: false, error: true });
        toast.error(t("approvals.loadFailed"));
      }
    },
    [patchTab, t],
  );

  // Badge counts for every tab without downloading every queue: one-row
  // probes read only the X-Total-Count header.
  const probeCounts = useCallback(async () => {
    const probes: Array<[TabId, string, Record<string, unknown>]> = [
      ["adjustments", "/invoice-adjustment-requests", { status: "pending", limit: 1, offset: 0 }],
      ["expenses", "/expenses", { status: "pending_audit", page: 1, size: 1 }],
      ["expenseEdits", "/expense-edit-requests", { status: "open", limit: 1, offset: 0 }],
      ["payroll", "/payroll", { status: "draft", page: 1, size: 1 }],
    ];
    await Promise.allSettled(
      probes.map(async ([tab, url, params]) => {
        try {
          const res = await api.get(url, { params });
          patchTab(tab, { total: headerTotal(res, adaptList(res).length) });
        } catch {
          // A failed probe leaves the last known count; the tab itself
          // reports its own error when opened.
        }
      }),
    );
  }, [patchTab]);

  useEffect(() => {
    if (!probedRef.current) {
      probedRef.current = true;
      void probeCounts();
    }
    const state = tabs[activeTab];
    if (!state.loaded && !state.loading) {
      void fetchTab(activeTab, state.page);
    }
    // tabs intentionally read for `loaded/loading/page` of the active tab.
  }, [activeTab, fetchTab, probeCounts]);

  const refreshActive = useCallback(() => {
    void fetchTab(activeTab, tabs[activeTab].page);
  }, [activeTab, fetchTab, tabs]);

  /* ---------------------------------------------------------------- actions */
  const openDecision = (request: ApprovalRow, action: "approve" | "reject", tab: TabId = activeTab) => {
    if (tab === "expenseEdits" && !canDecide(request as ExpenseEditRow)) {
      toast.error(t(expenseEditDecisionBlockReasonKey(request as ExpenseEditRow)));
      return;
    }
    setDecisionDialog({ open: true, action, tab, request });
    setManagerNote("");
  };

  const submitDecision = async () => {
    const request = decisionDialog.request;
    const requestId = getRequestId(request);
    if (!requestId) {
      toast.error(t("approvals.errRequestNotFound"));
      return;
    }
    if (decisionDialog.tab === "expenseEdits" && !canDecide(request as ExpenseEditRow)) {
      toast.error(t(expenseEditDecisionBlockReasonKey(request as ExpenseEditRow)));
      return;
    }
    if (decisionDialog.action === "reject" && !managerNote.trim()) {
      toast.error(t("approvals.rejectReasonRequired"));
      return;
    }
    setSubmittingId(requestId);
    const actionPath = decisionDialog.action === "approve" ? "approve" : "reject";
    const managerStage = ["pending_manager", "pending"].includes(
      String(request?.status || "").trim().toLowerCase(),
    );
    let successMessage =
      decisionDialog.action === "approve"
        ? t("approvals.toastApproved")
        : t("approvals.toastRejected");
    if (decisionDialog.tab === "expenseEdits" && decisionDialog.action === "approve") {
      successMessage = managerStage
        ? t("approvals.toastManagerApproved")
        : t("approvals.toastOwnerApproved");
    }
    let endpoint: string;
    if (decisionDialog.tab === "adjustments") {
      endpoint = `/invoice-adjustment-requests/${requestId}/${actionPath}`;
    } else if (decisionDialog.tab === "expenses") {
      endpoint = `/expenses/${requestId}/${actionPath}`;
    } else if (decisionDialog.tab === "expenseEdits") {
      endpoint = `/expense-edit-requests/${requestId}/${actionPath}`;
    } else {
      // Payroll approval is the audit step (draft -> audited); paying stays
      // an owner/admin action on the payroll page.
      endpoint =
        decisionDialog.action === "approve"
          ? `/payroll/${requestId}/audit`
          : `/payroll/${requestId}/cancel`;
    }
    try {
      await api.post(endpoint, { manager_note: managerNote.trim() || undefined });
      toast.success(successMessage);
      setDecisionDialog({
        open: false,
        action: "approve",
        tab: decisionDialog.tab,
        request: null,
      });
      setManagerNote("");
      void fetchTab(decisionDialog.tab, tabs[decisionDialog.tab].page);
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("approvals.toastSaveFailed")));
    } finally {
      setSubmittingId(null);
    }
  };

  const openDetail = (row: ApprovalRow, tab: TabId) => {
    setDetailItem(row);
    setDetailTab(tab);
    setDetailOpen(true);
  };

  const tabLabel = (tab: TabId): string => {
    if (tab === "adjustments") return t("approvals.tabAdjustments");
    if (tab === "expenses") return t("approvals.tabExpenses");
    if (tab === "expenseEdits") return t("approvals.tabExpenseEdits");
    return t("approvals.tabPayroll");
  };

  const tabIcon = (tab: TabId) => {
    if (tab === "adjustments") return FileText;
    if (tab === "expenses") return Wallet;
    if (tab === "expenseEdits") return Calendar;
    return Users;
  };

  const totalPending = TAB_IDS.reduce((sum, tab) => sum + tabs[tab].total, 0);
  const activeState = tabs[activeTab];
  const decisionManagerStage = ["pending_manager", "pending"].includes(
    String(decisionDialog.request?.status || "").trim().toLowerCase(),
  );
  const decisionRejecting = decisionDialog.action === "reject";
  const decisionSubmitting =
    submittingId !== null && submittingId === getRequestId(decisionDialog.request);

  /* -------------------------------------------------------------- rendering */
  const ageChip = (r: ApprovalRowBase) => {
    const age = ageOf(r.created_at);
    if (!age) return null;
    return (
      <span
        className={
          age.stale
            ? "inline-flex items-center gap-1 rounded-md border border-warning-line bg-warning-bg px-1.5 py-0.5 text-[10px] font-semibold text-warning-content"
            : "inline-flex items-center gap-1 text-[11px] font-semibold text-content-tertiary"
        }
      >
        <Clock size={13} aria-hidden="true" />
        {age.text}
      </span>
    );
  };

  const diffChips = (r: AdjustmentRow | ExpenseEditRow) => {
    const changes = Object.keys(r.requested_values || {});
    if (!changes.length) return <span className="text-content-tertiary">—</span>;
    return (
      <div className="flex flex-wrap gap-1.5">
        {changes.map((field) => (
          <span
            key={field}
            className="rounded-full border border-line bg-sunken px-2 py-0.5 text-[11px] font-semibold text-content-secondary"
          >
            {field}:{" "}
            <span className="text-danger line-through">
              {String(r.old_values?.[field] ?? "—").slice(0, 24)}
            </span>{" "}
            →{" "}
            <span className="text-success">
              {String(r.requested_values?.[field] ?? "—").slice(0, 24)}
            </span>
          </span>
        ))}
      </div>
    );
  };

  const paginationFooter = (tab: TabId) => {
    const state = tabs[tab];
    if (state.total <= SIZE) return undefined;
    return (
      <div className="border-t border-line bg-sunken/40 px-2 py-3">
        <Pagination
          paginator={createPaginationState({ page: state.page, size: SIZE, total: state.total })}
          onPageChange={(page) => void fetchTab(tab, page)}
          showSizeChanger={false}
          locale={locale.startsWith("ar") ? "ar" : "en"}
        />
      </div>
    );
  };

  const emptyRow = (tab: TabId, colSpan: number) => (
    <tr>
      <td colSpan={colSpan} className="px-5 py-14">
        <div className="flex flex-col items-center justify-center gap-2 text-center">
          <Inbox size={28} className="text-content-tertiary" aria-hidden="true" />
          <p className="text-sm font-bold text-content-secondary">
            {tab === "adjustments" && t("approvals.noPendingAdjustments")}
            {tab === "expenses" && t("approvals.noPendingExpenses")}
            {tab === "payroll" && t("approvals.noPendingPayroll")}
            {tab === "expenseEdits" && t("approvals.noPendingExpenseEdits")}
          </p>
        </div>
      </td>
    </tr>
  );

  const tableHead =
    "border-b border-line bg-sunken px-5 py-3 text-start text-xs font-bold text-content-secondary";

  const renderAdjustments = () => (
    <TableCard title={tabLabel("adjustments")} count={tabs.adjustments.total} footer={paginationFooter("adjustments")}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-sm">
          <thead>
            <tr>
              <th className={tableHead}>{t("approvals.thRequestNo")}</th>
              <th className={tableHead}>{t("approvals.thInvoice")}</th>
              <th className={tableHead}>{t("approvals.thType")}</th>
              <th className={tableHead}>{t("approvals.thAmount")}</th>
              <th className={tableHead}>{t("approvals.thReason")}</th>
              <th className={tableHead}>{t("approvals.thStatus")}</th>
              <th className={tableHead}>{t("approvals.thDate")}</th>
              <th className={tableHead + " sticky left-0 z-10 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.18)]"}>{t("approvals.thAction")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {tabs.adjustments.items.length ? (
              tabs.adjustments.items.map((r) => (
                <tr key={getRequestId(r)} className="transition-colors hover:bg-sunken/60">
                  <td className="px-5 py-3.5 font-extrabold tabular-nums text-content">#{getRequestId(r)}</td>
                  <td className="px-5 py-3.5 font-extrabold tabular-nums text-content">#{getInvoiceNo(r)}</td>
                  <td className="px-5 py-3.5 font-bold text-content">{typeLabel(r.request_type)}</td>
                  <td className="px-5 py-3.5 font-extrabold tabular-nums text-content">{adjustmentAmount(r)}</td>
                  <td className="max-w-[240px] truncate px-5 py-3.5 font-bold text-content-secondary">{r.reason || "—"}</td>
                  <td className="px-5 py-3.5">
                    <Badge variant={rowStatusVariant(r)}>{statusLabel(r.status)}</Badge>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-bold tabular-nums text-content-secondary">{formatDateTime(r.created_at)}</span>
                      {ageChip(r)}
                    </div>
                  </td>
                  <td className="sticky left-0 z-10 bg-raised px-5 py-3.5 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.18)]">
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" onClick={() => openDetail(r, "adjustments")}>
                        {t("approvals.btnViewDetails")}
                      </Button>
                      {r.status === "pending" && (
                        <>
                          <Button size="sm" onClick={() => openDecision(r, "approve", "adjustments")} disabled={submittingId === getRequestId(r)}>
                            {t("approvals.btnApprove")}
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => openDecision(r, "reject", "adjustments")} disabled={submittingId === getRequestId(r)}>
                            {t("approvals.btnReject")}
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              emptyRow("adjustments", 8)
            )}
          </tbody>
        </table>
      </div>
    </TableCard>
  );

  const renderExpenses = () => (
    <TableCard title={tabLabel("expenses")} count={tabs.expenses.total} footer={paginationFooter("expenses")}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr>
              <th className={tableHead}>{t("approvals.thRequestNo")}</th>
              <th className={tableHead}>{t("approvals.thEmployee")}</th>
              <th className={tableHead}>{t("approvals.thAmount")}</th>
              <th className={tableHead}>{t("approvals.thReason")}</th>
              <th className={tableHead}>{t("approvals.thStatus")}</th>
              <th className={tableHead}>{t("approvals.thDate")}</th>
              <th className={tableHead + " sticky left-0 z-10 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.18)]"}>{t("approvals.thAction")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {tabs.expenses.items.length ? (
              tabs.expenses.items.map((r) => (
                <tr key={getRequestId(r)} className="transition-colors hover:bg-sunken/60">
                  <td className="px-5 py-3.5 font-extrabold tabular-nums text-content">#{getRequestId(r)}</td>
                  <td className="max-w-[200px] truncate px-5 py-3.5 font-bold text-content">{r.recipient_name || "—"}</td>
                  <td className="px-5 py-3.5 font-extrabold tabular-nums text-content">{formatCurrency(r.amount)}</td>
                  <td className="max-w-[200px] truncate px-5 py-3.5 font-bold text-content-secondary">{expenseCatLabelFor(r.category, t)}</td>
                  <td className="px-5 py-3.5">
                    <Badge variant={rowStatusVariant(r)}>{rowStatusLabel(r, "expenses")}</Badge>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-bold tabular-nums text-content-secondary">{formatDateTime(r.expense_date || r.created_at)}</span>
                      {ageChip(r)}
                    </div>
                  </td>
                  <td className="sticky left-0 z-10 bg-raised px-5 py-3.5 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.18)]">
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" onClick={() => openDetail(r, "expenses")}>
                        {t("approvals.btnViewDetails")}
                      </Button>
                      {r.status === "pending_audit" && (
                        <>
                          <Button size="sm" onClick={() => openDecision(r, "approve", "expenses")} disabled={submittingId === getRequestId(r)}>
                            {t("approvals.btnApprove")}
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => openDecision(r, "reject", "expenses")} disabled={submittingId === getRequestId(r)}>
                            {t("approvals.btnReject")}
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              emptyRow("expenses", 7)
            )}
          </tbody>
        </table>
      </div>
    </TableCard>
  );

  const renderPayroll = () => (
    <TableCard title={tabLabel("payroll")} count={tabs.payroll.total} footer={paginationFooter("payroll")}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr>
              <th className={tableHead}>{t("approvals.thRequestNo")}</th>
              <th className={tableHead}>{t("approvals.thEmployee")}</th>
              <th className={tableHead}>{t("approvals.thPeriod")}</th>
              <th className={tableHead}>{t("approvals.thNetSalary")}</th>
              <th className={tableHead}>{t("approvals.thStatus")}</th>
              <th className={tableHead}>{t("approvals.thDate")}</th>
              <th className={tableHead + " sticky left-0 z-10 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.18)]"}>{t("approvals.thAction")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {tabs.payroll.items.length ? (
              tabs.payroll.items.map((r) => (
                <tr key={getRequestId(r)} className="transition-colors hover:bg-sunken/60">
                  <td className="px-5 py-3.5 font-extrabold tabular-nums text-content">#{getRequestId(r)}</td>
                  <td className="max-w-[200px] truncate px-5 py-3.5 font-bold text-content">{r.employee_name || "—"}</td>
                  <td className="px-5 py-3.5 text-sm font-bold tabular-nums text-content-secondary">
                    {monthName(r.period_month)} {r.period_year}
                  </td>
                  <td className="px-5 py-3.5 font-extrabold tabular-nums text-content">{formatCurrency(r.net_salary)}</td>
                  <td className="px-5 py-3.5">
                    <Badge variant={rowStatusVariant(r)}>{rowStatusLabel(r, "payroll")}</Badge>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-bold tabular-nums text-content-secondary">{formatDateTime(r.created_at)}</span>
                      {ageChip(r)}
                    </div>
                  </td>
                  <td className="sticky left-0 z-10 bg-raised px-5 py-3.5 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.18)]">
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" onClick={() => openDetail(r, "payroll")}>
                        {t("approvals.btnViewDetails")}
                      </Button>
                      <Button size="sm" onClick={() => openDecision(r, "approve", "payroll")} disabled={submittingId === getRequestId(r)}>
                        {t("approvals.btnApprove")}
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => openDecision(r, "reject", "payroll")} disabled={submittingId === getRequestId(r)}>
                        {t("approvals.btnReject")}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              emptyRow("payroll", 7)
            )}
          </tbody>
        </table>
      </div>
    </TableCard>
  );

  const renderExpenseEdits = () => (
    <TableCard
      title={tabLabel("expenseEdits")}
      description={t("approvals.expenseEditsHint")}
      count={tabs.expenseEdits.total}
      footer={paginationFooter("expenseEdits")}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1280px] text-sm">
          <thead>
            <tr>
              <th className={tableHead}>{t("approvals.thRequestNo")}</th>
              <th className={tableHead}>{t("approvals.thExpense")}</th>
              <th className={tableHead}>{t("approvals.editRequestedBy")}</th>
              <th className={tableHead}>{t("approvals.thReason")}</th>
              <th className={tableHead}>{t("approvals.thChanges")}</th>
              <th className={tableHead}>{t("approvals.thStage")}</th>
              <th className={tableHead}>{t("approvals.thManagerReview")}</th>
              <th className={tableHead}>{t("approvals.thDate")}</th>
              <th className={tableHead + " sticky left-0 z-10 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.18)]"}>{t("approvals.thAction")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {tabs.expenseEdits.items.length ? (
              tabs.expenseEdits.items.map((r) => {
                const requestId = getRequestId(r);
                const decisionAllowed = canDecide(r);
                const decisionBlockReason = decisionAllowed
                  ? ""
                  : t(expenseEditDecisionBlockReasonKey(r));
                const decisionExplanationId = `expense-edit-review-blocked-${requestId ?? "unknown"}`;
                const hasManagerReview = Boolean(
                  r.manager_reviewed_by_user_id ||
                    r.manager_reviewed_by_name ||
                    r.manager_reviewed_at ||
                    r.manager_decision_note,
                );
                return (
                  <tr key={r.id} className="transition-colors hover:bg-sunken/60">
                    <td className="px-5 py-3.5 font-extrabold tabular-nums text-content">#{r.id}</td>
                    <td className="max-w-[220px] truncate px-5 py-3.5 font-bold text-content">{r.expense_title || `#${r.expense_id}`}</td>
                    <td className="px-5 py-3.5 text-sm font-bold text-content-secondary">
                      <div>{r.requested_by_name || "—"}</div>
                      {r.requested_by_role && (
                        <div className="mt-1 text-[11px] text-content-tertiary">
                          {tCommon(roleTranslationKey(r.requested_by_role))}
                        </div>
                      )}
                    </td>
                    <td className="max-w-[240px] truncate px-5 py-3.5 font-bold text-content-secondary">{r.reason || "—"}</td>
                    <td className="px-5 py-3.5">{diffChips(r)}</td>
                    <td className="px-5 py-3.5">
                      <Badge variant="warning">{statusLabel(r.status)}</Badge>
                    </td>
                    <td className="px-5 py-3.5 text-sm text-content-secondary">
                      {hasManagerReview ? (
                        <div className="space-y-1">
                          <div className="font-bold text-content">
                            {r.manager_reviewed_by_name ||
                              (r.manager_reviewed_by_user_id !== null &&
                              r.manager_reviewed_by_user_id !== undefined
                                ? `#${r.manager_reviewed_by_user_id}`
                                : "—")}
                          </div>
                          {r.manager_reviewed_at && (
                            <div className="text-[11px] tabular-nums text-content-tertiary">
                              {formatDateTime(r.manager_reviewed_at, true)}
                            </div>
                          )}
                          {r.manager_decision_note && (
                            <p className="max-w-[260px] whitespace-pre-wrap break-words text-xs font-bold leading-relaxed">
                              {r.manager_decision_note}
                            </p>
                          )}
                        </div>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs font-bold tabular-nums text-content-secondary">{formatDateTime(r.created_at)}</span>
                        {ageChip(r)}
                      </div>
                    </td>
                    <td className="sticky left-0 z-10 bg-raised px-5 py-3.5 shadow-[-8px_0_12px_-8px_rgba(0,0,0,0.18)]">
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" onClick={() => openDetail(r, "expenseEdits")}>
                          {t("approvals.btnViewDetails")}
                        </Button>
                        {isExpenseEditOpenStage(r.status) && (
                          <>
                            <Button
                              size="sm"
                              onClick={() => openDecision(r, "approve", "expenseEdits")}
                              disabled={!decisionAllowed || submittingId === requestId}
                              title={!decisionAllowed ? decisionBlockReason : undefined}
                              aria-describedby={!decisionAllowed ? decisionExplanationId : undefined}
                            >
                              {t("approvals.btnApprove")}
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => openDecision(r, "reject", "expenseEdits")}
                              disabled={!decisionAllowed || submittingId === requestId}
                              title={!decisionAllowed ? decisionBlockReason : undefined}
                              aria-describedby={!decisionAllowed ? decisionExplanationId : undefined}
                            >
                              {t("approvals.btnReject")}
                            </Button>
                            {!decisionAllowed && (
                              <p
                                id={decisionExplanationId}
                                className="basis-full text-[11px] font-bold leading-relaxed text-danger"
                              >
                                {decisionBlockReason}
                              </p>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              emptyRow("expenseEdits", 9)
            )}
          </tbody>
        </table>
      </div>
    </TableCard>
  );

  const renderActiveTab = () => {
    if (activeState.loading && activeState.items.length === 0) {
      return (
        <div className="space-y-2" role="status" aria-busy="true">
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-14 animate-pulse rounded-xl border border-line bg-sunken" />
          ))}
        </div>
      );
    }
    if (activeState.error && activeState.items.length === 0) {
      return (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-danger-line bg-danger-bg p-8 text-center">
          <p className="text-sm font-bold text-danger">{t("approvals.loadFailed")}</p>
          <Button variant="outline" size="sm" className="rounded-xl" onClick={refreshActive}>
            {t("approvals.refresh")}
          </Button>
        </div>
      );
    }
    if (activeTab === "adjustments") return renderAdjustments();
    if (activeTab === "expenses") return renderExpenses();
    if (activeTab === "payroll") return renderPayroll();
    return renderExpenseEdits();
  };

  const detailFields = (): Array<[string, string]> => {
    if (!detailItem) return [];
    const r = detailItem as AdjustmentRow & ExpenseRow & ExpenseEditRow & PayrollRow;
    if (detailTab === "adjustments") {
      return [
        [t("approvals.detailsRequestNo"), `#${getRequestId(r)}`],
        [t("approvals.thInvoice"), `#${getInvoiceNo(r)}`],
        [t("approvals.thType"), typeLabel(r.request_type)],
        [t("approvals.thAmount"), adjustmentAmount(r)],
        [t("approvals.thStatus"), rowStatusLabel(r, detailTab)],
        [t("approvals.thDate"), formatDateTime(r.created_at, true)],
        [t("approvals.editRequestedBy"), r.requested_by_name || "—"],
      ];
    }
    if (detailTab === "expenses") {
      return [
        [t("approvals.detailsRequestNo"), `#${getRequestId(r)}`],
        [t("approvals.thEmployee"), r.recipient_name || "—"],
        [t("approvals.thAmount"), formatCurrency(r.amount)],
        [t("approvals.thReason"), expenseCatLabelFor(r.category, t)],
        [t("approvals.thStatus"), rowStatusLabel(r, detailTab)],
        [t("approvals.thDate"), formatDateTime(r.expense_date || r.created_at, true)],
      ];
    }
    if (detailTab === "payroll") {
      const fields: Array<[string, string]> = [
        [t("approvals.detailsRequestNo"), `#${getRequestId(r)}`],
        [t("approvals.thEmployee"), r.employee_name || "—"],
        [t("approvals.thPeriod"), `${monthName(r.period_month)} ${r.period_year}`],
        [t("approvals.thNetSalary"), formatCurrency(r.net_salary)],
        [t("approvals.thStatus"), rowStatusLabel(r, detailTab)],
        [t("approvals.thDate"), formatDateTime(r.created_at, true)],
      ];
      if (r.base_salary != null) fields.push([t("approvals.thAmount"), formatCurrency(r.base_salary)]);
      return fields;
    }
    return [
      [t("approvals.detailsRequestNo"), `#${getRequestId(r)}`],
      [t("approvals.thExpense"), r.expense_title || `#${r.expense_id}`],
      [t("approvals.editRequestedBy"), r.requested_by_name || "—"],
      [t("approvals.thStage"), statusLabel(r.status)],
      [t("approvals.thDate"), formatDateTime(r.created_at, true)],
    ];
  };

  return (
    <div className="erp-page-container space-y-5 pb-16">
      {/* ---------------------------------------------------------- decision */}
      <Dialog
        open={decisionDialog.open}
        onOpenChange={(open) => {
          if (!decisionSubmitting) {
            setDecisionDialog((prev) => ({ ...prev, open }));
          }
        }}
      >
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-extrabold">
              {decisionRejecting
                ? t("approvals.confirmRejectTitle")
                : t("approvals.confirmApproveTitle")}
            </DialogTitle>
            <DialogDescription className="text-xs font-bold leading-relaxed text-content-secondary">
              {decisionDialog.tab === "expenseEdits"
                ? decisionManagerStage
                  ? t("approvals.confirmManagerStageNote")
                  : t("approvals.confirmOwnerStageNote")
                : decisionDialog.tab === "expenses"
                  ? t("approvals.confirmNoteExpense")
                  : t("approvals.confirmNote")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5 overflow-y-auto px-5 py-5 sm:px-8">
            {decisionDialog.tab === "expenseEdits" && (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-sunken px-4 py-3">
                <span className="text-xs font-bold text-content-secondary">
                  {t("approvals.thStage")}
                </span>
                <Badge variant={decisionManagerStage ? "warning" : "secondary"}>
                  {statusLabel(String(decisionDialog.request?.status || ""))}
                </Badge>
              </div>
            )}
            <div className="space-y-2">
              <label
                htmlFor="decision-note"
                className="block text-sm font-bold text-content"
              >
                {decisionRejecting
                  ? t("approvals.rejectReasonLabel")
                  : t("approvals.detailsDecisionNote")}
                {decisionRejecting && (
                  <span className="text-danger" aria-hidden="true"> *</span>
                )}
              </label>
              <textarea
                id="decision-note"
                value={managerNote}
                onChange={(event) => setManagerNote(event.target.value)}
                placeholder={
                  decisionRejecting
                    ? t("approvals.rejectReasonPlaceholder")
                    : t("approvals.decisionNotePlaceholder")
                }
                rows={3}
                maxLength={2000}
                required={decisionRejecting}
                aria-required={decisionRejecting}
                aria-describedby="decision-note-hint"
                disabled={decisionSubmitting}
                className="w-full resize-none rounded-xl border border-line bg-raised px-3 py-2 text-sm font-bold text-content outline-none placeholder:text-content-tertiary focus:border-accent focus:ring-2 focus:ring-accent/10 disabled:opacity-60"
              />
              <p
                id="decision-note-hint"
                className="text-[11px] font-bold leading-relaxed text-content-secondary"
              >
                {decisionRejecting
                  ? t("approvals.rejectReasonRequired")
                  : t("approvals.decisionNoteHint")}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDecisionDialog((prev) => ({ ...prev, open: false }))}
              disabled={decisionSubmitting}
            >
              {t("approvals.btnCancel")}
            </Button>
            <Button
              variant={decisionRejecting ? "danger" : "primary"}
              onClick={() => void submitDecision()}
              disabled={decisionSubmitting || (decisionRejecting && !managerNote.trim())}
              loading={decisionSubmitting}
            >
              {decisionRejecting
                ? t("approvals.btnConfirmReject")
                : t("approvals.btnConfirmApprove")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PageHeader
        title={t("approvals.title")}
        subtitle={t("approvals.subtitle")}
        badge={t("approvals.badge")}
        icon={ShieldCheck}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="h-11 rounded-xl border-line px-5 font-extrabold tabular-nums">
              <ShieldCheck size={16} className="ms-1.5" aria-hidden="true" />
              {t("approvals.statTotalPending")}: {totalPending}
            </Badge>
            <Button
              variant="outline"
              onClick={() => void probeCounts().then(refreshActive)}
              disabled={activeState.loading}
              className="h-11 rounded-xl gap-1.5"
            >
              <RefreshCw size={14} className={activeState.loading ? "animate-spin" : ""} aria-hidden="true" />
              {t("approvals.refresh")}
            </Button>
          </div>
        }
      />

      <Tabs value={activeTab} onValueChange={(value) => selectTab(value as TabId)}>
        <TabsList className="h-12 w-full justify-start gap-1 overflow-x-auto rounded-2xl bg-sunken p-1 sm:w-auto">
          {TAB_IDS.map((tab) => {
            const Icon = tabIcon(tab);
            const count = tabs[tab].total;
            return (
              <TabsTrigger
                key={tab}
                value={tab}
                className="h-10 gap-2 rounded-xl px-4 text-sm font-bold data-[state=active]:bg-raised data-[state=active]:shadow-elev1"
              >
                <Icon size={15} aria-hidden="true" />
                {tabLabel(tab)}
                <span
                  className={
                    count > 0
                      ? "rounded-full bg-warning-bg px-2 py-0.5 text-[10px] font-extrabold tabular-nums text-warning-content"
                      : "rounded-full bg-sunken px-2 py-0.5 text-[10px] font-extrabold tabular-nums text-content-tertiary"
                  }
                >
                  {count}
                </span>
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      {renderActiveTab()}

      {/* ------------------------------------------------------------- detail */}
      <Dialog open={detailOpen} onOpenChange={(open) => !open && setDetailItem(null)}>
        <DialogContent className="max-w-2xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-extrabold">{t("approvals.detailsTitle")}</DialogTitle>
            <DialogDescription className="text-xs font-bold text-content-secondary">
              {t("approvals.detailsSubtitle")}
            </DialogDescription>
          </DialogHeader>
          {detailItem && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {detailFields().map(([label, value]) => (
                  <div key={label} className="rounded-2xl border border-line bg-sunken px-4 py-3">
                    <div className="text-[11px] font-bold text-content-tertiary">{label}</div>
                    <div className="mt-1 break-words font-extrabold tabular-nums text-content">{value}</div>
                  </div>
                ))}
              </div>
              {(detailTab === "adjustments" || detailTab === "expenseEdits") && (
                <div className="rounded-2xl border border-line bg-sunken px-4 py-3">
                  <div className="text-[11px] font-bold text-content-tertiary">
                    {t("approvals.thChanges")}
                  </div>
                  <div className="mt-2">{diffChips(detailItem)}</div>
                </div>
              )}
              {detailItem.reason && (
                <div className="rounded-2xl border border-line bg-sunken px-4 py-3">
                  <div className="text-[11px] font-bold text-content-tertiary">{t("approvals.thReason")}</div>
                  <div className="mt-2 whitespace-pre-wrap text-sm font-bold leading-relaxed text-content">
                    {detailItem.reason}
                  </div>
                </div>
              )}
              {(detailItem.notes || detailItem.description) && (
                <div className="rounded-2xl border border-line bg-sunken px-4 py-3">
                  <div className="text-[11px] font-bold text-content-tertiary">{t("approvals.detailsNotes")}</div>
                  <div className="mt-2 whitespace-pre-wrap text-sm font-bold leading-relaxed text-content">
                    {detailItem.notes || detailItem.description}
                  </div>
                </div>
              )}
              {detailTab === "expenseEdits" && (detailItem as ExpenseEditRow).manager_decision_note && (
                <div className="rounded-2xl border border-line bg-sunken px-4 py-3">
                  <div className="text-[11px] font-bold text-content-tertiary">
                    {t("approvals.thManagerReview")}
                  </div>
                  <div className="mt-1 font-bold text-content">
                    {(detailItem as ExpenseEditRow).manager_reviewed_by_name || "—"}
                  </div>
                  <div className="mt-1 whitespace-pre-wrap text-sm font-bold leading-relaxed text-content">
                    {(detailItem as ExpenseEditRow).manager_decision_note}
                  </div>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            {detailItem && detailTab === "adjustments" && detailItem.status === "pending" && (
              <>
                <Button onClick={() => { const item = detailItem; setDetailOpen(false); openDecision(item, "approve", "adjustments"); }}>
                  {t("approvals.btnApprove")}
                </Button>
                <Button variant="danger" onClick={() => { const item = detailItem; setDetailOpen(false); openDecision(item, "reject", "adjustments"); }}>
                  {t("approvals.btnReject")}
                </Button>
              </>
            )}
            {detailItem && detailTab === "expenses" && detailItem.status === "pending_audit" && (
              <>
                <Button onClick={() => { const item = detailItem; setDetailOpen(false); openDecision(item, "approve", "expenses"); }}>
                  {t("approvals.btnApprove")}
                </Button>
                <Button variant="danger" onClick={() => { const item = detailItem; setDetailOpen(false); openDecision(item, "reject", "expenses"); }}>
                  {t("approvals.btnReject")}
                </Button>
              </>
            )}
            {detailItem && detailTab === "payroll" && (
              <>
                <Button onClick={() => { const item = detailItem; setDetailOpen(false); openDecision(item, "approve", "payroll"); }}>
                  {t("approvals.btnApprove")}
                </Button>
                <Button variant="danger" onClick={() => { const item = detailItem; setDetailOpen(false); openDecision(item, "reject", "payroll"); }}>
                  {t("approvals.btnReject")}
                </Button>
              </>
            )}
            {detailItem && detailTab === "expenseEdits" && isExpenseEditOpenStage(detailItem.status) && (
              canDecide(detailItem as ExpenseEditRow) ? (
                <>
                  <Button onClick={() => { const item = detailItem; setDetailOpen(false); openDecision(item, "approve", "expenseEdits"); }}>
                    {t("approvals.btnApprove")}
                  </Button>
                  <Button variant="danger" onClick={() => { const item = detailItem; setDetailOpen(false); openDecision(item, "reject", "expenseEdits"); }}>
                    {t("approvals.btnReject")}
                  </Button>
                </>
              ) : (
                <p className="text-xs font-bold text-danger">
                  {t(expenseEditDecisionBlockReasonKey(detailItem as ExpenseEditRow))}
                </p>
              )
            )}
            <Button variant="outline" onClick={() => setDetailOpen(false)}>
              {t("approvals.btnCancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
