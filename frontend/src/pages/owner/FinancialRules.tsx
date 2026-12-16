import React, { useEffect, useRef, useState } from "react";
import {
  Download,
  FileLock2,
  Receipt,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Undo2,
  Wallet,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  SkeletonCard,
} from "@/components/shared/PremiumUI";
import { ReportShell } from "@/components/shared/ReportShell";
import InlineNotice from "@/components/shared/InlineNotice";


import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/core/utils";
import { Input } from "@/components/ui/input";
import { useBlocker, useSearchParams } from "react-router-dom";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";

import {
  FIELD_META,
  FINANCIAL_RULE_SECTIONS,
  diffArrow,
  formatRuleValue,
  HistoryPanel,
  OverviewPanel,
  PaymentsPanel,
  RulesPanel,
  useFinancialRules,
  validateRulesForSave,
  type FinancialRuleSectionId,
} from "@/features/financial-rules";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";
import { useAuth } from "@/context/AuthContext";


const TABS = [
  { id: "overview", label: "finRules.tabs.overview", icon: TrendingUp },
  { id: "rules", label: "finRules.tabs.rules", icon: Receipt },
  { id: "payments", label: "finRules.tabs.payments", icon: Wallet },
  { id: "audit", label: "finRules.tabs.audit", icon: FileLock2 },
] as const;

export default function FinancialRules() {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const { user } = useAuth();
  // Drafts are per user on a shared terminal, never handed between sessions.
  const storageUserId = user?.id ?? user?.user_id ?? null;
  const {
    loading,
    saving,
    refreshing,
    savingSection,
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
  } = useFinancialRules({ storageUserId });

  // The active tab is shareable/restorable: ?tab=rules reopens exactly
  // where the owner was. URL -> state only reacts to external changes
  // (the ref stops the echo from state -> URL), so clicking a tab never
  // bounces back to the previous value.
  const [searchParams, setSearchParams] = useSearchParams();
  const lastAppliedTabParam = useRef<string | null>(null);
  useEffect(() => {
    const tabParam = searchParams.get("tab");
    if (!tabParam || tabParam === lastAppliedTabParam.current) return;
    lastAppliedTabParam.current = tabParam;
    if (TABS.some((tab) => tab.id === tabParam)) setActiveTab(tabParam);
  }, [searchParams, setActiveTab]);
  useEffect(() => {
    const currentParam = searchParams.get("tab");
    if (currentParam === activeTab) return;
    // The default tab on first paint is not a choice: do not stamp
    // ?tab=overview into a URL that never asked for it.
    if (!currentParam && activeTab === "overview") return;
    lastAppliedTabParam.current = activeTab;
    const next = new URLSearchParams(searchParams);
    next.set("tab", activeTab);
    setSearchParams(next, { replace: true });
  }, [activeTab, searchParams, setSearchParams]);

  // Unsaved-changes guard: in-app navigation asks first (ConfirmDialog
  // below), closing/refreshing the tab warns via beforeunload. Query-only
  // updates (the ?tab sync) are not navigation away: only a pathname
  // change should raise the dialog.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!isDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  // "Reload saved" replaces the draft with the server copy. The
  // navigation blocker does not guard in-page buttons, so the same
  // protection moves here: a dirty draft asks before it is discarded.
  const [reloadConfirmOpen, setReloadConfirmOpen] = useState(false);
  // Undo throws the whole draft away: same confirmation as reload.
  const [undoConfirmOpen, setUndoConfirmOpen] = useState(false);
  function handleReloadSaved() {
    if (isDirty) {
      setReloadConfirmOpen(true);
      return;
    }
    void loadData({ background: true });
  }
  function confirmReloadSaved() {
    setReloadConfirmOpen(false);
    discardChanges();
    void loadData({ background: true });
  }

  // One review ceremony for every save path (dock, section, restore
  // lives in HistoryPanel): sensitive drafts list exactly what changes.
  const [pendingSensitiveSave, setPendingSensitiveSave] =
    useState<{ kind: "full" } | { kind: "section"; id: FinancialRuleSectionId } | null>(
      null,
    );

  // Deep link: switch tab, then focus the exact control once it mounts.
  // Retries briefly (tab content mounts async) and honors reduced motion.
  function jumpToControl(tab: string, controlId?: string) {
    setActiveTab(tab);
    if (!controlId) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let attempts = 0;
    const tryFocus = () => {
      const el = document.getElementById(controlId);
      if (el) {
        el.scrollIntoView({
          block: "center",
          behavior: reduced ? "auto" : "smooth",
        });
        el.focus({ preventScroll: true });
        return;
      }
      if (++attempts < 10) window.setTimeout(tryFocus, 80);
    };
    window.setTimeout(tryFocus, 80);
  }

  // Ctrl/Cmd+S saves through the dock button (disabled state respected).
  useEffect(() => {
    if (!isDirty) return;
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        document.getElementById("dock-save-btn")?.click();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isDirty]);

  // Sensitive saves get a review step listing exactly what will change.
  // If the gate fields are still empty, let saveRules surface its
  // specific "reason/approver required" message directly instead.
  function gateFieldsComplete() {
    return Boolean(
      changeReason.trim() && approverUsername.trim() && approverPassword,
    );
  }
  function focusFirstMissingGateField() {
    const targetId = !changeReason.trim()
      ? "dock-change-reason"
      : !approverUsername.trim()
        ? "dock-approver-username"
        : "dock-approver-password";
    document.getElementById(targetId)?.focus();
  }
  function handleSaveClick() {
    if (secondApproverRequired && hasSensitiveChanges) {
      if (gateFieldsComplete()) {
        setPendingSensitiveSave({ kind: "full" });
        return;
      }
      focusFirstMissingGateField();
    }
    void saveRules();
  }
  function handleSaveSection(id: FinancialRuleSectionId) {
    const sectionSensitive = changedEntries.filter(
      (e) =>
        e.meta?.sensitive &&
        (FINANCIAL_RULE_SECTIONS[id].keys as readonly string[]).includes(e.key),
    );
    if (secondApproverRequired && sectionSensitive.length > 0) {
      if (gateFieldsComplete()) {
        setPendingSensitiveSave({ kind: "section", id });
        return;
      }
      focusFirstMissingGateField();
    }
    void saveSection(id);
  }
  function confirmSensitiveSave() {
    const pending = pendingSensitiveSave;
    setPendingSensitiveSave(null);
    if (pending?.kind === "section") {
      void saveSection(pending.id);
    } else {
      void saveRules();
    }
  }

  if (loading) {
    return (
      <div className="erp-page-container space-y-6 pb-16">
        <div data-stats-grid="true">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <SkeletonCard variant="content" />
        <SkeletonCard variant="content" />
      </div>
    );
  }

  // Lean header: reload/export only. Saving lives in the sticky dock
  // below so it stays reachable at any scroll depth, and the reason /
  // approver fields sit next to the Save they gate — not in the header.
  const headerActions = (
    <>
      <Button
        onClick={handleReloadSaved}
        loading={refreshing}
        disabled={refreshing || saving}
        variant="outline"
        size="sm"
        className="min-h-11 gap-2 font-bold"
      >
        <RefreshCw size={15} className={cn(refreshing && "animate-spin")} aria-hidden="true" />
        {t("finRules.sync")}
      </Button>
      <Button onClick={exportRules} variant="outline" size="sm" className="min-h-11 gap-2 font-bold">
        <Download size={15} aria-hidden="true" />
        {t("finRules.exportLog")}
      </Button>
    </>
  );

  const changedEntries = Object.keys(rules)
    .filter((key) => JSON.stringify(rules[key]) !== JSON.stringify(savedRules[key]))
    .map((key) => ({ key, meta: FIELD_META[key] }));
  const sensitiveChangedEntries = changedEntries.filter((e) => e.meta?.sensitive);
  const validationErrors = validateRulesForSave(rules);

  const commitControls = (
    <>
      {isDirty && (
        <>
          <div className="space-y-1">
            <label htmlFor="dock-change-reason" className="block text-[11px] font-bold text-content-secondary">
              {t("finRules.changeReasonLabel")}
            </label>
            <Input
              id="dock-change-reason"
              value={changeReason}
              onChange={(event) => setChangeReason(event.target.value)}
              placeholder={t("finRules.changeReasonPlaceholder")}
              maxLength={500}
              className="h-11 w-full rounded-xl sm:w-56"
            />
          </div>
          {secondApproverRequired && hasSensitiveChanges && (
            <>
              <div className="space-y-1">
                <label htmlFor="dock-approver-username" className="block text-[11px] font-bold text-content-secondary">
                  {t("finRules.approverUsernameLabel")}
                </label>
                <Input
                  id="dock-approver-username"
                  value={approverUsername}
                  onChange={(event) => setApproverUsername(event.target.value)}
                  placeholder={t("finRules.approverUsernamePlaceholder")}
                  autoComplete="off"
                  maxLength={100}
                  className="h-11 w-full rounded-xl sm:w-44"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="dock-approver-password" className="block text-[11px] font-bold text-content-secondary">
                  {t("finRules.approverPasswordLabel")}
                </label>
                <Input
                  id="dock-approver-password"
                  type="password"
                  value={approverPassword}
                  onChange={(event) => setApproverPassword(event.target.value)}
                  placeholder={t("finRules.approverPasswordPlaceholder")}
                  autoComplete="off"
                  className="h-11 w-full rounded-xl sm:w-44"
                />
              </div>
            </>
          )}
          <Button onClick={() => setUndoConfirmOpen(true)} disabled={saving} variant="ghost" size="sm" className="min-h-11 gap-2 font-bold text-content-secondary">
            <Undo2 size={15} aria-hidden="true" />
            {t("finRules.undo")}
          </Button>
        </>
      )}
      <Button
        id="dock-save-btn"
        onClick={handleSaveClick}
        loading={saving}
        disabled={saving || !isDirty || validationErrors.length > 0}
        title={isDirty ? t("finRules.saveTitleOn") : t("finRules.saveTitleOff")}
        size="sm"
        className="min-h-11 gap-2 px-5 font-black"
      >
        <Save size={15} aria-hidden="true" />
        {t("finRules.save")}
      </Button>
    </>
  );

  // The persistent save dock: one quiet, always-visible answer to
  // "what is changed, where is it, and is it saved?"
  const saveDock = (
    <div className="flex flex-wrap items-center gap-2" role="region" aria-label={t("finRules.dockLabel")}>
      <span aria-live="polite" className="flex items-center gap-1.5 text-xs font-black">
        <span
          className={cn("inline-flex h-2 w-2 rounded-full", isDirty ? "bg-warning" : "bg-success")}
          aria-hidden="true"
        />
        <span className={isDirty ? "text-warning" : "text-success"}>
          {isDirty ? t("finRules.unsavedCount", { count: changedEntries.length }) : t("finRules.savedState")}
        </span>
      </span>
      {changedEntries.length > 0 && (
        // Bounded: a gated draft with many chips must not push the dock
        // over the viewport. Every chip (and its revert) stays reachable.
        <div className="flex max-h-24 max-w-full min-w-0 flex-wrap items-center gap-2 overflow-y-auto overscroll-contain">
          {changedEntries.map(({ key, meta }) => {
        const label = meta ? t(meta.labelKey) : key;
        return (
          <span
            key={key}
            className="inline-flex items-stretch overflow-hidden rounded-lg border border-line bg-sunken/60"
          >
            <button
              type="button"
              onClick={() => jumpToControl(meta?.tab || "overview", meta?.controlId)}
              className="inline-flex min-h-11 items-center px-2 py-1 text-[11px] font-bold text-content-secondary transition-colors hover:text-content-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              {label}
            </button>
            <button
              type="button"
              onClick={() => revertField(key)}
              aria-label={`${t("finRules.revertField")}: ${label}`}
              title={t("finRules.revertField")}
              className="inline-flex min-h-11 min-w-9 items-center justify-center border-s border-line px-1.5 text-content-tertiary transition-colors hover:bg-danger-bg hover:text-danger-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <Undo2 size={12} aria-hidden="true" />
            </button>
          </span>
        );
      })}
        </div>
      )}
      {validationErrors.length > 0 && (
        <span role="alert" className="w-full text-[11px] font-black text-warning">
          {t(validationErrors[0])}
        </span>
      )}
      <div className="ms-auto flex flex-wrap items-center gap-2">{commitControls}</div>
    </div>
  );

  const belowHeader = (
    <>

      {syncStatus.lastMessage ? (
        <InlineNotice
          tone={
            syncStatus.lastMessageTone === "warning" ||
            syncStatus.rulesSource === "local"
              ? "warning"
              : "info"
          }
          className="rounded-2xl border-line/50 shadow-sm"
        >
          {syncStatus.lastMessage}
        </InlineNotice>
      ) : null}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 overflow-x-auto rounded-xl bg-sunken/60 p-1 print:hidden">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id} className="min-h-11 gap-1.5 rounded-lg px-3 py-2 text-xs font-bold">
              <tab.icon size={14} aria-hidden="true" />
              {t(tab.label)}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="overview" className="mt-5">
          <OverviewPanel rules={rules} savedRules={savedRules} metrics={metrics} isDirty={isDirty} t={t} onJump={jumpToControl} />
        </TabsContent>
        <TabsContent value="rules" className="mt-5">
          <RulesPanel rules={rules} savedRules={savedRules} updateRule={updateRule} onSaveSection={handleSaveSection} saving={saving} savingSection={savingSection} t={t} />
        </TabsContent>
        <TabsContent value="payments" className="mt-5">
          <PaymentsPanel rules={rules} updateRule={updateRule} updatePaymentMethod={updatePaymentMethod} t={t} />
        </TabsContent>
        <TabsContent value="audit" className="mt-5">
          <HistoryPanel
            t={t}
            locale={locale}
            currentVersion={rulesVersion}
            currentRules={savedRules as unknown as Record<string, unknown>}
            draftDirty={isDirty}
            onRestored={() => void loadData({ background: true })}
          />
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={blocker.state === "blocked"}
        onOpenChange={(open) => {
          if (!open) blocker.reset?.();
        }}
        title={t("finRules.unsavedLeaveTitle")}
        description={t("finRules.unsavedLeaveDesc")}
        confirmText={t("finRules.confirmAction")}
        cancelText={t("finRules.cancelAction")}
        onConfirm={async () => {
          blocker.proceed?.();
        }}
      />

      <ConfirmDialog
        open={pendingSensitiveSave !== null}
        onOpenChange={(open) => {
          if (!open) setPendingSensitiveSave(null);
        }}
        title={t("finRules.sensitiveTitle")}
        description={t("finRules.sensitiveDesc")}
        confirmText={t("finRules.save")}
        cancelText={t("finRules.cancelAction")}
        onConfirm={confirmSensitiveSave}
      >
        <ul className="max-h-40 space-y-1.5 overflow-y-auto">
          {(pendingSensitiveSave?.kind === "section"
            ? changedEntries.filter(
                (e) =>
                  e.meta?.sensitive &&
                  (
                    FINANCIAL_RULE_SECTIONS[
                      pendingSensitiveSave.id
                    ].keys as readonly string[]
                  ).includes(e.key),
              )
            : sensitiveChangedEntries
          ).map(({ key, meta }) => (
            <li key={key} className="flex flex-wrap items-center gap-2 rounded-lg border border-warning-line bg-warning-bg px-3 py-2 text-sm font-bold text-content">
              <ShieldAlert size={15} className="shrink-0 text-warning" aria-hidden="true" />
              <span>{meta ? t(meta.labelKey) : key}</span>
              <span className="sr-only">{t("finRules.diffBefore")}</span>
              <span className="text-xs font-bold text-danger line-through">
                {formatRuleValue(
                  (savedRules as unknown as Record<string, unknown>)[key],
                  key,
                  t,
                )}
              </span>
              <span aria-hidden="true" className="text-xs text-content-tertiary">
                {diffArrow()}
              </span>
              <span className="sr-only">{t("finRules.diffAfter")}</span>
              <span className="text-xs font-bold text-success">
                {formatRuleValue(
                  (rules as unknown as Record<string, unknown>)[key],
                  key,
                  t,
                )}
              </span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>

      <ConfirmDialog
        open={undoConfirmOpen}
        onOpenChange={(open) => {
          if (!open) setUndoConfirmOpen(false);
        }}
        title={t("finRules.undoConfirmTitle")}
        description={t("finRules.undoConfirmDesc")}
        confirmText={t("finRules.undo")}
        cancelText={t("finRules.cancelAction")}
        onConfirm={() => {
          setUndoConfirmOpen(false);
          discardChanges();
        }}
      />

      <ConfirmDialog
        open={reloadConfirmOpen}
        onOpenChange={(open) => {
          if (!open) setReloadConfirmOpen(false);
        }}
        title={t("finRules.syncDiscardTitle")}
        description={t("finRules.syncDiscardDesc")}
        confirmText={t("finRules.sync")}
        cancelText={t("finRules.cancelAction")}
        onConfirm={confirmReloadSaved}
      />
    </>
  );

  return (
    <ReportShell
      title={t("finRules.title")}
      subtitle={t("finRules.subtitle")}
      icon={ShieldCheck}
      actions={headerActions}
      toolbar={saveDock}
      className="pb-16"
    >
      {belowHeader}
    </ReportShell>
  );
}
