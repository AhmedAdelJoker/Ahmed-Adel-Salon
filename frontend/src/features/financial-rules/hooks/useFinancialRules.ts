import { useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";

import api from "@/services/api";
import { managerApprovalService } from "@/services/managerApprovalService";
import {
  DEFAULT_FINANCIAL_RULES,
  DEFAULT_FINANCIAL_SYNC_STATUS,
  FIELD_META,
  FINANCIAL_RULE_SECTIONS,
  FINANCIAL_RULES_STORAGE_KEY,
  PAYMENT_METHOD_ORDER,
  SENSITIVE_RULE_KEYS,
  type FinancialRuleSectionId,
} from "@/features/financial-rules/constants";
import {
  asArray,
  captureRequest,
  diffRuleKeys,
  errorCodeOf,
  sanitizeFinancialRules,
  sensitiveRulesChanged,
  validateRulesForSave,
} from "@/features/financial-rules/schema";
import {
  downloadFinancialRulesExport,
  getFinancialRules,
  saveFinancialRules,
} from "@/features/financial-rules/services/financialRulesService";
import { todayKey } from "@/features/financial-rules/utils/format";
import { useInvalidateFinancialRulesHistory } from "./useFinancialRulesQuery";
import type { AnyRecord, FinancialRules } from "@/features/financial-rules/types";

export { paymentLabels } from "@/features/financial-rules/constants";
export { formatCurrency, formatDate } from "@/features/financial-rules/utils/format";

interface StoredFinancialRules {
  saved: FinancialRules;
  draft: FinancialRules | null;
  version: number;
}

/**
 * Storage v2 keeps the last server-saved document separate from an
 * offline draft, so a reload can restore the draft AS UNSAVED instead
 * of silently presenting (and then overwriting) it as saved. Legacy
 * v1 payloads (the bare document) read as an empty-draft cache.
 */
function scopedStorageKey(userId: string | number | null | undefined): string {
  return userId === null || userId === undefined || String(userId) === ""
    ? FINANCIAL_RULES_STORAGE_KEY
    : `${FINANCIAL_RULES_STORAGE_KEY}.u${userId}`;
}

function readStoredFinancialRules(
  userId?: string | number | null,
): StoredFinancialRules {
  const fallback: StoredFinancialRules = {
    saved: sanitizeFinancialRules(DEFAULT_FINANCIAL_RULES),
    draft: null,
    version: 1,
  };
  try {
    // Scoped drafts are per user (a shared terminal must never hand one
    // cashier's unsaved sensitive draft to another); the legacy shared
    // key is still read once so existing drafts survive the change.
    const scoped = scopedStorageKey(userId);
    let raw = localStorage.getItem(scoped);
    if (scoped !== FINANCIAL_RULES_STORAGE_KEY) {
      const legacy = localStorage.getItem(FINANCIAL_RULES_STORAGE_KEY);
      if (legacy) {
        if (!raw) {
          // One-time migration: the legacy shared key must not stay
          // readable forever on a shared terminal, or one user's unsaved
          // sensitive draft gets adopted by the next user.
          raw = legacy;
          localStorage.setItem(scoped, legacy);
        }
        // Even when a scoped draft already won, the shared key is stale.
        localStorage.removeItem(FINANCIAL_RULES_STORAGE_KEY);
      }
    }
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && "saved" in parsed) {
      return {
        saved: sanitizeFinancialRules(parsed.saved),
        draft: parsed.draft ? sanitizeFinancialRules(parsed.draft) : null,
        version: Number(parsed.version) || 1,
      };
    }
    return { saved: sanitizeFinancialRules(parsed), draft: null, version: 1 };
  } catch {
    return fallback;
  }
}

function writeStoredFinancialRules(
  saved: FinancialRules,
  draft: FinancialRules | null,
  version: number,
  userId?: string | number | null,
): void {
  try {
    localStorage.setItem(
      scopedStorageKey(userId),
      JSON.stringify({ saved, draft, version }),
    );
  } catch {
    // Storage full/blocked: the in-memory state remains authoritative.
  }
}

export default function useFinancialRules({
  storageUserId,
}: { storageUserId?: string | number | null } = {}) {
  const { t } = useTranslation("owner");
  const invalidateHistory = useInvalidateFinancialRulesHistory();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingSection, setSavingSection] =
    useState<FinancialRuleSectionId | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [initialStored] = useState(() => readStoredFinancialRules(storageUserId));
  const [rules, setRules] = useState<FinancialRules>(
    () => initialStored.draft ?? initialStored.saved,
  );
  const [savedRules, setSavedRules] = useState<FinancialRules>(
    () => initialStored.saved,
  );
  const [rulesVersion, setRulesVersion] = useState(
    () => initialStored.version,
  );
  const [invoices, setInvoices] = useState<AnyRecord[]>([]);
  const [expenses, setExpenses] = useState<AnyRecord[]>([]);
  const [shifts, setShifts] = useState<AnyRecord[]>([]);
  const [changeReason, setChangeReason] = useState("");
  const [approverUsername, setApproverUsername] = useState("");
  const [approverPassword, setApproverPassword] = useState("");
  const [syncStatus, setSyncStatus] = useState(DEFAULT_FINANCIAL_SYNC_STATUS);

  async function loadData({ background = false } = {}) {
    try {
      if (background) setRefreshing(true);
      else setLoading(true);

      const today = todayKey();
      const [settingsRes, invoicesRes, expensesRes, shiftsRes] =
        await Promise.all([
          captureRequest(getFinancialRules()),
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
        ]);

      let draftPreserved = false;
      if (settingsRes.ok) {
        const payload = settingsRes.response;
        const serverVersion = Number(payload.version) || 1;
        const sanitized = sanitizeFinancialRules(payload);
        // An offline draft from a previous session survives the reload:
        // it stays on screen as unsaved work against the fresh server
        // copy instead of being silently overwritten by it.
        const storedNow = readStoredFinancialRules(storageUserId);
        const preservedDraft =
          storedNow.draft &&
          diffRuleKeys(storedNow.draft, sanitized).length > 0
            ? storedNow.draft
            : null;
        draftPreserved = preservedDraft !== null;
        setRulesVersion(serverVersion);
        setSavedRules(sanitized);
        setRules(preservedDraft ?? sanitized);
        writeStoredFinancialRules(
          sanitized,
          preservedDraft,
          serverVersion,
          storageUserId,
        );
      }

      setInvoices(invoicesRes.ok ? asArray(invoicesRes.response) : []);
      setExpenses(expensesRes.ok ? asArray(expensesRes.response) : []);
      setShifts(shiftsRes.ok ? asArray(shiftsRes.response) : []);

      let lastMessage = "";
      if (!settingsRes.ok) {
        lastMessage =
          settingsRes.error?.response?.status === 404
            ? t("finRulesHook.localFallback")
            : t("finRulesHook.serverUnreachable");
      } else if (!invoicesRes.ok || !expensesRes.ok || !shiftsRes.ok) {
        lastMessage = t("finRulesHook.partialLoad");
      } else if (draftPreserved) {
        lastMessage = t("finRulesHook.draftRestored");
      }

      setSyncStatus({
        rulesSource: settingsRes.ok ? "server" : "local",
        invoicesAvailable: invoicesRes.ok,
        expensesAvailable: expensesRes.ok,
        shiftsAvailable: shiftsRes.ok,
        lastMessage,
        lastMessageTone: lastMessage ? "warning" : "info",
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

    // A failed leg means "unknown", never zero: the page renders null
    // metrics as an em dash instead of a confident-looking 0.00.
    const revenueValue = syncStatus.invoicesAvailable ? revenue : null;
    const expenseValue = syncStatus.expensesAvailable ? expenseTotal : null;

    return {
      revenue: revenueValue,
      expenseTotal: expenseValue,
      net:
        revenueValue !== null && expenseValue !== null
          ? revenueValue - expenseValue
          : null,
      discounts: syncStatus.invoicesAvailable ? discounts : null,
      openShifts: syncStatus.shiftsAvailable ? openShifts : null,
      // Fetch caps are honest limits, not the whole day: surface them
      // instead of silently undercounting when the cap is reached.
      capped:
        invoices.length >= 500 ||
        expenses.length >= 200 ||
        shifts.length >= 20,
    };
  }, [
    invoices,
    expenses,
    shifts,
    syncStatus.invoicesAvailable,
    syncStatus.expensesAvailable,
    syncStatus.shiftsAvailable,
  ]);

  function updateRule(key: string, value: unknown) {
    setRules((previous) => ({ ...previous, [key]: value }) as FinancialRules);
  }

  function updatePaymentMethod(key: string, value: boolean) {
    setRules((previous) => {
      const enabledPaymentMethods = {
        ...previous.enabledPaymentMethods,
        [key]: value,
      };
      // Never leave an all-off tender set in the draft: the till cannot
      // take a payment, and the sanitizer would repair it later anyway.
      if (!Object.values(enabledPaymentMethods).some(Boolean)) {
        enabledPaymentMethods.cash = true;
      }
      // A disabled channel can never stay the default tender: if the
      // default is not enabled after this change (turned off, or it was
      // already pointing at a disabled one), move it to an enabled
      // channel so the draft is always coherent in both directions.
      let defaultPaymentMethod = previous.defaultPaymentMethod;
      if (!enabledPaymentMethods[defaultPaymentMethod]) {
        defaultPaymentMethod =
          (value ? key : undefined) ||
          PAYMENT_METHOD_ORDER.find(
            (method) => enabledPaymentMethods[method],
          ) ||
          "cash";
      }
      return { ...previous, enabledPaymentMethods, defaultPaymentMethod };
    });
  }

  const isDirty = useMemo(
    () => diffRuleKeys(rules, savedRules).length > 0,
    [rules, savedRules],
  );

  // The backend gates on BOTH the stored flag and the incoming one, so
  // the approver fields must show in either case — keying them off the
  // draft alone hid them exactly when a bundled switch-off needed them.
  const secondApproverRequired = useMemo(
    () =>
      Boolean(savedRules.requireSecondApproverForSensitiveRules) ||
      Boolean(rules.requireSecondApproverForSensitiveRules),
    [rules, savedRules],
  );

  const hasSensitiveChanges = useMemo(
    () => sensitiveRulesChanged(rules, savedRules),
    [rules, savedRules],
  );

  // Persist the draft on edit (debounced): a crash or accidental close
  // restores unsaved work visibly instead of losing it. The saved copy
  // and version ride along so the restore is exact.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      writeStoredFinancialRules(
        savedRules,
        diffRuleKeys(rules, savedRules).length > 0 ? rules : null,
        rulesVersion,
        storageUserId,
      );
    }, 600);
    return () => window.clearTimeout(timer);
  }, [rules, savedRules, rulesVersion, storageUserId]);

  function discardChanges() {
    setRules(savedRules);
    setChangeReason("");
    setApproverUsername("");
    setApproverPassword("");
    writeStoredFinancialRules(savedRules, null, rulesVersion, storageUserId);
  }

  /** Revert one field to its saved value, keeping every other draft. */
  function revertField(key: string) {
    setRules((previous) => ({
      ...previous,
      [key]: (savedRules as unknown as AnyRecord)[key],
    }));
  }

  async function executeSave(sectionKeys?: readonly string[]) {
    try {
      setSaving(true);
      const sanitizedRules = sanitizeFinancialRules(rules);
      // Repair is never silent: values outside their range are clamped, and
      // the owner is told which fields moved. Scoped saves only write back
      // their own slice, so an unrelated invalid section can never rewrite
      // (or block) the draft being saved.
      const adjustedKeys = diffRuleKeys(rules, sanitizedRules).filter(
        (key) => !sectionKeys || sectionKeys.includes(key),
      );
      setRules((previous) =>
        sectionKeys
          ? {
              ...previous,
              ...Object.fromEntries(
                sectionKeys.map((key) => [
                  key,
                  (sanitizedRules as unknown as AnyRecord)[key],
                ]),
              ),
            }
          : sanitizedRules,
      );
      // Coherence gate: invalid brackets / inverted social range /
      // all-channels-off block the save instead of being silently
      // repaired by sanitization. Scoped saves only validate their slice.
      const validationErrors = validateRulesForSave(
        sanitizedRules,
        sectionKeys,
      );
      if (validationErrors.length > 0) {
        const message = t(validationErrors[0]);
        toast.error(message);
        setSyncStatus((current) => ({
          ...current,
          lastMessage: message,
          lastMessageTone: "warning" as const,
        }));
        return false;
      }
      if (adjustedKeys.length > 0) {
        const fields = adjustedKeys
          .map((key) => (FIELD_META[key] ? t(FIELD_META[key].labelKey) : key))
          .join(" · ");
        const message = t("finRulesHook.valuesAdjusted", { fields });
        toast.error(message);
        setSyncStatus((current) => ({
          ...current,
          lastMessage: message,
          lastMessageTone: "warning" as const,
        }));
        return false;
      }
      // Fail fast, before minting anything: a sensitive change under an
      // active gate needs a reason and a second approver. The server
      // checks the reason before consuming the token; mirror that order
      // here so the owner is told what is missing instead of a generic
      // rejection after a round-trip.
      const gateActive = Boolean(
        sanitizedRules.requireSecondApproverForSensitiveRules ||
          savedRules.requireSecondApproverForSensitiveRules,
      );
      // Scoped sensitivity = section keys ∩ sensitive keys (toggling the
      // gate flag alone within Approvals is bootstrap, not sensitive).
      const sensitiveKeys = sectionKeys
        ? sectionKeys.filter((key) =>
            (SENSITIVE_RULE_KEYS as readonly string[]).includes(key),
          )
        : SENSITIVE_RULE_KEYS;
      const sensitiveChanged = sensitiveRulesChanged(
        sanitizedRules,
        savedRules,
        sensitiveKeys,
      );
      if (gateActive && sensitiveChanged) {
        if (!changeReason.trim()) {
          toast.error(t("finRulesHook.reasonRequired"));
          return false;
        }
        if (!approverUsername.trim() || !approverPassword) {
          toast.error(t("finRulesHook.approverRequired"));
          return false;
        }
      }
      // Exchange the second approver's credentials for a purpose-bound
      // token first; the rules payload carries only the token. Only when
      // this save actually needs a co-signer: a stray typo in the
      // approver fields must never abort a non-sensitive save.
      const needsApprover = gateActive && sensitiveChanged;
      let approvalToken: string | undefined;
      if (needsApprover && approverUsername.trim()) {
        const approval = await managerApprovalService.issue(
          approverUsername,
          approverPassword,
          "financial_rules_update",
        );
        approvalToken = approval.approval_token;
      }
      const payloadBase: Record<string, unknown> = sectionKeys
        ? Object.fromEntries(
            sectionKeys.map((key) => [
              key,
              (sanitizedRules as unknown as AnyRecord)[key],
            ]),
          )
        : (sanitizedRules as unknown as Record<string, unknown>);
      const savedData = await saveFinancialRules({
        ...payloadBase,
        expectedVersion: rulesVersion,
        ...(changeReason.trim() ? { reason: changeReason.trim() } : {}),
        ...(approvalToken ? { approvalToken } : {}),
      });
      setChangeReason("");
      setApproverUsername("");
      setApproverPassword("");
      const newVersion = Number(savedData?.version) || rulesVersion + 1;
      setRulesVersion(newVersion);
      // No secondary /business-settings write here: the financial-rules
      // endpoint already fans the grace period (and tax/discount/payment
      // rails) out to the settings row in the same transaction. The extra
      // PUT bumped the shared settings version, so the NEXT save always
      // arrived with a stale expectedVersion and failed with 409.
      const nextSaved = sectionKeys
        ? sanitizeFinancialRules({
            ...savedRules,
            ...Object.fromEntries(
              sectionKeys.map((key) => [
                key,
                (sanitizedRules as unknown as AnyRecord)[key],
              ]),
            ),
          })
        : sanitizedRules;
      setSavedRules(nextSaved);
      // Store the draft as it exists in memory: a scoped save leaves the
      // other sections exactly as they were, so the cache must not carry
      // the full sanitized document.
      const draftAfterSave = sectionKeys
        ? ({
            ...rules,
            ...Object.fromEntries(
              sectionKeys.map((key) => [
                key,
                (sanitizedRules as unknown as AnyRecord)[key],
              ]),
            ),
          } as unknown as FinancialRules)
        : sanitizedRules;
      writeStoredFinancialRules(
        nextSaved,
        diffRuleKeys(draftAfterSave, nextSaved).length
          ? draftAfterSave
          : null,
        newVersion,
        storageUserId,
      );
      invalidateHistory();
      setSyncStatus((current) => ({
        ...current,
        rulesSource: "server",
        lastMessage: "",
        lastMessageTone: "info" as const,
      }));
      toast.success(t("finRulesHook.saveSuccess"));
      return true;
    } catch (error) {
      console.error("Financial rules save error:", error);
      const status =
        (error as { response?: { status?: number } })?.response?.status;
      const code = errorCodeOf(error);
      if (status === 409 || code === "VERSION_CONFLICT") {
        // A version conflict is NOT an offline save: someone else owns the
        // current rules. Keep the edits on screen for review, but never
        // present them as saved and never overwrite the local copy.
        setSyncStatus((current) => ({
          ...current,
          lastMessage: t("finRulesHook.saveConflict"),
          lastMessageTone: "warning" as const,
        }));
        toast.error(t("finRulesHook.saveConflictToast"));
      } else if (code === "SECOND_APPROVER_REQUIRED") {
        setSyncStatus((current) => ({
          ...current,
          lastMessage: t("finRulesHook.secondApproverRequiredToast"),
          lastMessageTone: "warning" as const,
        }));
        toast.error(t("finRulesHook.secondApproverRequiredToast"));
      } else if (code === "CHANGE_REASON_REQUIRED") {
        setSyncStatus((current) => ({
          ...current,
          lastMessage: t("finRulesHook.reasonRequired"),
          lastMessageTone: "warning" as const,
        }));
        toast.error(t("finRulesHook.reasonRequired"));
      } else if (typeof status === "number" && status >= 400) {
        // 403/422/5xx: the server actively refused this payload. Reporting
        // it as "saved locally" would leave the owner believing a tax or
        // payment rule is live when the till never saw it.
        setSyncStatus((current) => ({
          ...current,
          lastMessage: t("finRulesHook.saveRejected"),
          lastMessageTone: "warning" as const,
        }));
        toast.error(t("finRulesHook.saveRejected"));
      } else {
        // No response at all (network down): the local draft is the honest
        // fallback until sync returns. It is stored AS a draft (saved
        // copy untouched) so a reload restores it visibly unsaved.
        writeStoredFinancialRules(
          savedRules,
          rules,
          rulesVersion,
          storageUserId,
        );
        setSyncStatus((current) => ({
          ...current,
          rulesSource: "local",
          lastMessage: t("finRulesHook.savedLocally"),
          lastMessageTone: "warning" as const,
        }));
        toast.error(t("finRulesHook.offlineToast"));
      }
    } finally {
      setSaving(false);
    }
  }

  async function saveRules() {
    await executeSave(undefined);
  }

  /** Commit only one section's keys; other drafts stay unsaved. */
  async function saveSection(sectionId: FinancialRuleSectionId) {
    const section = FINANCIAL_RULE_SECTIONS[sectionId];
    if (!section) return;
    // Which section is in flight, so its own button spins while the
    // others are merely disabled (one PUT at a time, expectedVersion).
    setSavingSection(sectionId);
    try {
      await executeSave(section.keys);
    } finally {
      setSavingSection(null);
    }
  }

  async function exportRules() {
    try {
      await downloadFinancialRulesExport();
      toast.success(t("finRulesHook.exportSuccess"));
    } catch (error) {
      console.error("Financial rules export error:", error);
      toast.error(t("finRulesHook.exportFailed"));
    }
  }

  return {
    loading,
    saving,
    savingSection,
    refreshing,
    activeTab,
    setActiveTab,
    rules,
    savedRules,
    rulesVersion,
    secondApproverRequired,
    hasSensitiveChanges,
    isDirty,
    changeReason,
    setChangeReason,
    approverUsername,
    setApproverUsername,
    approverPassword,
    setApproverPassword,
    syncStatus,
    metrics,
    updateRule,
    updatePaymentMethod,
    discardChanges,
    revertField,
    saveRules,
    saveSection,
    exportRules,
    loadData,
  };
}
