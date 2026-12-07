import { useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";

import api from "@/services/api";
import { managerApprovalService } from "@/services/managerApprovalService";
import { formatCurrency as formatCurrencyShared } from "@/lib/core/utils";
import { salonDayKey } from "@/lib/format/salonTime";
import { useTranslation } from "react-i18next";

const DEFAULT_FINANCIAL_RULES = {
  cashierDiscountLimit: 50,
  requireDiscountReason: true,
  requireManagerApprovalAboveLimit: true,
  requireOpenShiftForInvoices: true,
  lockInvoicesAfterShiftClose: true,
  allowNegativeInventory: false,
  enableProductCostTracking: true,
  enableExpenseApproval: true,
  maxCashDiscrepancyWithoutNote: 0,
  // Matches the backend canonical default: a shop that has never set a VAT
  // rate must not silently gain 14% tax from a browser-side fallback.
  taxRate: 0,
  maxInvoiceWithoutApproval: 5000,
  enableSuspiciousDiscountAlerts: true,
  autoLockShiftHours: 24,
  shiftAutoCloseGracePeriod: 30,
  shiftCloseWarningMinutes: 15,
  enableAutoShiftClose: true,
  defaultPaymentMethod: "cash",
  payrollTaxEnabled: false,
  // Egyptian statutory defaults (Law 7/2024 brackets; NOSI 2026 caps).
  // The engine switch stays off until the owner enables it.
  socialInsuranceEmployeeRate: 11,
  socialInsuranceMonthlyCap: 16700,
  socialInsuranceMonthlyMin: 2700,
  incomeTaxAnnualExemption: 20000,
  incomeTaxBrackets: [
    { upTo: 40000, rate: 0 },
    { upTo: 55000, rate: 10 },
    { upTo: 70000, rate: 15 },
    { upTo: 200000, rate: 20 },
    { upTo: 400000, rate: 22.5 },
    { upTo: 1200000, rate: 25 },
    { upTo: null, rate: 27.5 },
  ] as Array<{ upTo: number | null; rate: number }>,
  requireSecondApproverForSensitiveRules: false,
  serviceChargeRate: 0,
  serviceChargeTaxable: false,
  enabledPaymentMethods: {
    cash: true,
    card: true,
    wallet: true,
    instapay: true,
    mada: false,
  },
};

const FINANCIAL_RULES_STORAGE_KEY = "financial.rules.settings";

const DEFAULT_FINANCIAL_SYNC_STATUS = {
  rulesSource: "local",
  invoicesAvailable: true,
  expensesAvailable: true,
  shiftsAvailable: true,
  auditAvailable: true,
  lastMessage: "",
};

export const paymentLabels: Record<string, string> = {
  cash: "finRulesHook.pay.cash",
  card: "finRulesHook.pay.card",
  wallet: "finRulesHook.pay.wallet",
  instapay: "finRulesHook.pay.instapay",
  mada: "finRulesHook.pay.mada",
};

type AnyRecord = Record<string, any>;

function asArray(response: unknown): AnyRecord[] {
  const data = (response as { data?: unknown } | null)?.data ?? response;
  if (Array.isArray(data)) return data as AnyRecord[];
  if (Array.isArray((data as AnyRecord)?.items)) return (data as AnyRecord).items as AnyRecord[];
  if (Array.isArray((data as AnyRecord)?.data)) return (data as AnyRecord).data as AnyRecord[];
  return [];
}

export function formatCurrency(value: number) {
  return formatCurrencyShared(value);
}

export function formatDate(value: string | null | undefined, locale = "ar") {
  if (!value) return "---";
  try {
    return new Date(value).toLocaleString(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch (err) {
    return String(value);
  }
}

function todayKey() {
  // The salon day, not the UTC day: `toISOString()` is a day behind for the
  // hours around midnight in Cairo, which shifted "today's" live figures.
  return salonDayKey(new Date());
}

function toBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "yes", "on"].includes(normalized)) return true;
    if (["false", "0", "no", "off", ""].includes(normalized)) return false;
  }
  return fallback;
}

const BOOLEAN_RULE_KEYS = [
  "requireDiscountReason",
  "requireManagerApprovalAboveLimit",
  "requireOpenShiftForInvoices",
  "lockInvoicesAfterShiftClose",
  "allowNegativeInventory",
  "enableProductCostTracking",
  "enableExpenseApproval",
  "enableSuspiciousDiscountAlerts",
  "enableAutoShiftClose",
  "payrollTaxEnabled",
  "requireSecondApproverForSensitiveRules",
  "serviceChargeTaxable",
] as const;

function sanitizeFinancialRules(input = {}) {
  const merged = {
    ...DEFAULT_FINANCIAL_RULES,
    ...(input && typeof input === "object" ? input : {}),
  };

  const coercedBooleans = Object.fromEntries(
    BOOLEAN_RULE_KEYS.map((key) => [
      key,
      toBool(merged[key], DEFAULT_FINANCIAL_RULES[key]),
    ]),
  );

  return {
    ...merged,
    ...coercedBooleans,
    taxRate: Math.min(
      100,
      Math.max(
        0,
        Number(merged.taxRate ?? DEFAULT_FINANCIAL_RULES.taxRate) || 0,
      ),
    ),
    cashierDiscountLimit: Math.min(
      100,
      Math.max(
        0,
        Number(
          merged.cashierDiscountLimit ??
            DEFAULT_FINANCIAL_RULES.cashierDiscountLimit,
        ) || 0,
      ),
    ),
    maxCashDiscrepancyWithoutNote: Math.max(
      0,
      Number(
        merged.maxCashDiscrepancyWithoutNote ??
          DEFAULT_FINANCIAL_RULES.maxCashDiscrepancyWithoutNote,
      ) || 0,
    ),
    maxInvoiceWithoutApproval: Math.max(
      0,
      Number(
        merged.maxInvoiceWithoutApproval ??
          DEFAULT_FINANCIAL_RULES.maxInvoiceWithoutApproval,
      ) || 0,
    ),
    autoLockShiftHours: Math.max(
      0,
      Number(
        merged.autoLockShiftHours ?? DEFAULT_FINANCIAL_RULES.autoLockShiftHours,
      ) || 0,
    ),
    shiftAutoCloseGracePeriod: Math.max(
      0,
      Number(
        merged.shiftAutoCloseGracePeriod ??
          DEFAULT_FINANCIAL_RULES.shiftAutoCloseGracePeriod,
      ) || 0,
    ),
    shiftCloseWarningMinutes: Math.max(
      0,
      Number(
        merged.shiftCloseWarningMinutes ??
          DEFAULT_FINANCIAL_RULES.shiftCloseWarningMinutes,
      ) || 0,
    ),
    socialInsuranceEmployeeRate: Math.min(
      100,
      Math.max(
        0,
        Number(
          merged.socialInsuranceEmployeeRate ??
            DEFAULT_FINANCIAL_RULES.socialInsuranceEmployeeRate,
        ) || 0,
      ),
    ),
    socialInsuranceMonthlyCap: Math.max(
      0,
      Number(
        merged.socialInsuranceMonthlyCap ??
          DEFAULT_FINANCIAL_RULES.socialInsuranceMonthlyCap,
      ) || 0,
    ),
    serviceChargeRate: Math.min(
      100,
      Math.max(
        0,
        Number(
          merged.serviceChargeRate ?? DEFAULT_FINANCIAL_RULES.serviceChargeRate,
        ) || 0,
      ),
    ),
    incomeTaxBrackets:
      Array.isArray(merged.incomeTaxBrackets) && merged.incomeTaxBrackets.length
        ? merged.incomeTaxBrackets
        : DEFAULT_FINANCIAL_RULES.incomeTaxBrackets,
    socialInsuranceMonthlyMin: Math.max(
      0,
      Number(
        merged.socialInsuranceMonthlyMin ??
          DEFAULT_FINANCIAL_RULES.socialInsuranceMonthlyMin,
      ) || 0,
    ),
    incomeTaxAnnualExemption: Math.max(
      0,
      Number(
        merged.incomeTaxAnnualExemption ??
          DEFAULT_FINANCIAL_RULES.incomeTaxAnnualExemption,
      ) || 0,
    ),
    enabledPaymentMethods: Object.fromEntries(
      Object.entries({
        ...DEFAULT_FINANCIAL_RULES.enabledPaymentMethods,
        ...(merged.enabledPaymentMethods || {}),
      }).map(([key, value]) => [
        key,
        toBool(
          value,
          DEFAULT_FINANCIAL_RULES.enabledPaymentMethods[
            key as keyof typeof DEFAULT_FINANCIAL_RULES.enabledPaymentMethods
          ] ?? false,
        ),
      ]),
    ),
  };
}

function readStoredFinancialRules() {
  try {
    const raw = localStorage.getItem(FINANCIAL_RULES_STORAGE_KEY);
    return raw
      ? sanitizeFinancialRules(JSON.parse(raw))
      : sanitizeFinancialRules(DEFAULT_FINANCIAL_RULES);
  } catch (err) {
    return sanitizeFinancialRules(DEFAULT_FINANCIAL_RULES);
  }
}

interface CapturedSuccess {
  ok: true;
  response: any;
}

interface CapturedFailure {
  ok: false;
  error: { response?: { status?: number; data?: unknown } };
}

async function captureRequest(request: Promise<unknown>): Promise<CapturedSuccess | CapturedFailure> {
  try {
    const response = await request;
    return { ok: true, response };
  } catch (error) {
    return {
      ok: false,
      error: error as CapturedFailure["error"],
    };
  }
}

export default function useFinancialRules() {
  const { t } = useTranslation("owner");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [rules, setRules] = useState(() => readStoredFinancialRules());
  const [savedRules, setSavedRules] = useState(() => readStoredFinancialRules());
  const [rulesVersion, setRulesVersion] = useState(1);
  const [invoices, setInvoices] = useState<AnyRecord[]>([]);
  const [expenses, setExpenses] = useState<AnyRecord[]>([]);
  const [shifts, setShifts] = useState<AnyRecord[]>([]);
  const [auditRows, setAuditRows] = useState<AnyRecord[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [approverUsername, setApproverUsername] = useState("");
  const [approverPassword, setApproverPassword] = useState("");
  const [syncStatus, setSyncStatus] = useState(DEFAULT_FINANCIAL_SYNC_STATUS);

  async function loadData({ background = false } = {}) {
    try {
      if (background) setRefreshing(true);
      else setLoading(true);

      const today = todayKey();
      const [settingsRes, invoicesRes, expensesRes, shiftsRes, auditRes] =
        await Promise.all([
          captureRequest(api.get("/financial-rules")),
          captureRequest(
            api.get("/invoices", {
              params: { from_date: today, to_date: today, limit: 500 },
            }),
          ),
          captureRequest(
            api.get("/expenses", {
              // /expenses caps limit at 200; 500 made the whole load 422.
              params: { date_from: today, date_to: today, limit: 200 },
            }),
          ),
          captureRequest(api.get("/pos-shifts", { params: { limit: 20 } })),
          captureRequest(
            api.get("/activity-logs", {
              params: {
                page: 1,
                page_size: 30,
              },
            }),
          ),
        ]);

      if (settingsRes.ok && typeof settingsRes.response?.data === "object") {
        const payload = settingsRes.response.data as AnyRecord;
        setRulesVersion(Number(payload.version) || 1);
        const sanitized = sanitizeFinancialRules(payload);
        setRules(sanitized);
        setSavedRules(sanitized);
        localStorage.setItem(
          FINANCIAL_RULES_STORAGE_KEY,
          JSON.stringify(sanitized),
        );
      }

      setInvoices(invoicesRes.ok ? asArray(invoicesRes.response) : []);
      setExpenses(expensesRes.ok ? asArray(expensesRes.response) : []);
      setShifts(shiftsRes.ok ? asArray(shiftsRes.response) : []);
      setAuditRows(auditRes.ok ? asArray(auditRes.response) : []);

      let lastMessage = "";
      if (!settingsRes.ok) {
        lastMessage =
          settingsRes.error?.response?.status === 404
            ? t("finRulesHook.localFallback")
            : t("finRulesHook.serverUnreachable");
      } else if (
        !invoicesRes.ok ||
        !expensesRes.ok ||
        !shiftsRes.ok ||
        !auditRes.ok
      ) {
        lastMessage =
          t("finRulesHook.partialLoad");
      }

      setSyncStatus({
        rulesSource: settingsRes.ok ? "server" : "local",
        invoicesAvailable: invoicesRes.ok,
        expensesAvailable: expensesRes.ok,
        shiftsAvailable: shiftsRes.ok,
        auditAvailable: auditRes.ok,
        lastMessage,
      });
    } catch (error) {
      console.error("Financial rules load error:", error);
      toast.error(t("finRulesHook.loadFailedToast"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const metrics = useMemo(() => {
    const today = todayKey();
    const todayInvoices = invoices.filter(
      (invoice) =>
        String(invoice.created_at || invoice.createdAt || "").slice(0, 10) ===
        today,
    );
    const todayExpenses = expenses.filter(
      (expense) =>
        String(
          expense.created_at || expense.createdAt || expense.date || "",
        ).slice(0, 10) === today,
    );

    const revenue = todayInvoices.reduce(
      (sum, invoice) =>
        sum + Number(invoice.total_amount ?? invoice.totalAmount ?? 0),
      0,
    );
    const expenseTotal = todayExpenses.reduce(
      (sum, expense) =>
        sum + Number(expense.amount ?? expense.total_amount ?? 0),
      0,
    );
    const discounts = todayInvoices.reduce(
      (sum, invoice) =>
        sum + Number(invoice.discount_amount ?? invoice.discountAmount ?? 0),
      0,
    );
    const openShifts = shifts.filter((shift) =>
      ["open", "opened", "OPEN", "OPENED"].includes(String(shift.status || "")),
    ).length;

    return {
      revenue,
      expenseTotal,
      net: revenue - expenseTotal,
      discounts,
      openShifts,
    };
  }, [invoices, expenses, shifts]);

  const filteredAuditRows = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    const rows = auditRows.filter((row) =>
      /invoice|discount|expense|shift|payment|refund|cash|financial_rules/i.test(
        `${row.action || ""} ${row.entity_type || ""} ${row.description || ""}`,
      ),
    );
    if (!query) return rows;
    return rows.filter((row) =>
      `${row.action || ""} ${row.entity_type || ""} ${row.description || ""}`
        .toLowerCase()
        .includes(query),
    );
  }, [auditRows, searchTerm]);

  function updateRule(key: string, value: any) {
    setRules((previous) => ({ ...previous, [key]: value }));
  }

  function updatePaymentMethod(key: string, value: boolean) {
    setRules((previous) => ({
      ...previous,
      enabledPaymentMethods: {
        ...(previous.enabledPaymentMethods || {}),
        [key]: value,
      },
    }));
  }

  const isDirty = useMemo(
    () => JSON.stringify(rules) !== JSON.stringify(savedRules),
    [rules, savedRules],
  );

  function discardChanges() {
    setRules(savedRules);
  }

  async function saveRules() {
    try {
      setSaving(true);
      const sanitizedRules = sanitizeFinancialRules(rules);
      setRules(sanitizedRules);
      // Exchange the second approver's credentials for a purpose-bound
      // token first; the rules payload carries only the token.
      let approvalToken: string | undefined;
      if (approverUsername.trim()) {
        const approval = await managerApprovalService.issue(
          approverUsername,
          approverPassword,
          "financial_rules_update",
        );
        approvalToken = approval.approval_token;
      }
      const savedResponse = await api.put("/financial-rules", {
        ...sanitizedRules,
        expectedVersion: rulesVersion,
        ...(changeReason.trim() ? { reason: changeReason.trim() } : {}),
        ...(approvalToken ? { approvalToken } : {}),
      });
      setChangeReason("");
      setApproverUsername("");
      setApproverPassword("");
      setRulesVersion(Number(savedResponse?.data?.version) || rulesVersion + 1);
      // No secondary /business-settings write here: the financial-rules
      // endpoint already fans the grace period (and tax/discount/payment
      // rails) out to the settings row in the same transaction. The extra
      // PUT bumped the shared settings version, so the NEXT save always
      // arrived with a stale expectedVersion and failed with 409.
      setSavedRules(sanitizedRules);
      localStorage.setItem(
        FINANCIAL_RULES_STORAGE_KEY,
        JSON.stringify(sanitizedRules),
      );
      setSyncStatus((current) => ({
        ...current,
        rulesSource: "server",
        lastMessage: "",
      }));
      toast.success(t("finRulesHook.saveSuccess"));
    } catch (error) {
      console.error("Financial rules save error:", error);
      const sanitizedRules = sanitizeFinancialRules(rules);
      setRules(sanitizedRules);
      const status =
        (error as { response?: { status?: number } })?.response?.status;
      if (status === 409) {
        // A version conflict is NOT an offline save: someone else owns the
        // current rules. Keep the edits on screen for review, but never
        // present them as saved and never overwrite the local copy.
        setSyncStatus((current) => ({
          ...current,
          lastMessage: t("finRulesHook.saveConflict"),
        }));
        toast.error(t("finRulesHook.saveConflictToast"));
      } else if (typeof status === "number" && status >= 400) {
        // 403/422/5xx: the server actively refused this payload. Reporting
        // it as "saved locally" would leave the owner believing a tax or
        // payment rule is live when the till never saw it.
        setSyncStatus((current) => ({
          ...current,
          lastMessage: t("finRulesHook.saveRejected"),
        }));
        toast.error(t("finRulesHook.saveRejected"));
      } else {
        // No response at all (network down): the local draft is the honest
        // fallback until sync returns.
        localStorage.setItem(
          FINANCIAL_RULES_STORAGE_KEY,
          JSON.stringify(sanitizedRules),
        );
        setSyncStatus((current) => ({
          ...current,
          rulesSource: "local",
          lastMessage: t("finRulesHook.savedLocally"),
        }));
        toast.error(t("finRulesHook.offlineToast"));
      }
    } finally {
      setSaving(false);
    }
  }

  async function exportRules() {
    try {
      const response = await api.get("/exports/financial-rules", {
        responseType: "blob",
      });
      const file = new globalThis.Blob([response.data], {
        type: (response.headers?.["content-type"] as string | undefined) || "application/octet-stream",
      });
      const url = globalThis.URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `financial_rules_${todayKey()}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      globalThis.URL.revokeObjectURL(url);
      toast.success(t("finRulesHook.exportSuccess"));
    } catch (error) {
      console.error("Financial rules export error:", error);
      toast.error(t("finRulesHook.exportFailed"));
    }
  }

  return {
    loading,
    saving,
    refreshing,
    activeTab,
    setActiveTab,
    rules,
    isDirty,
    searchTerm,
    setSearchTerm,
    changeReason,
    setChangeReason,
    approverUsername,
    setApproverUsername,
    approverPassword,
    setApproverPassword,
    syncStatus,
    metrics,
    filteredAuditRows,
    updateRule,
    updatePaymentMethod,
    discardChanges,
    saveRules,
    exportRules,
    loadData,
  };
}
