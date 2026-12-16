import React, { useEffect, useState } from "react";
import { ChevronDown, Download, FileLock2, RotateCcw, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/EmptyState";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import InlineNotice from "@/components/shared/InlineNotice";
import { TableCard } from "@/components/shared/TableCard";
import { SkeletonCard } from "@/components/shared/PremiumUI";
import { cn } from "@/lib/core/utils";
import { FIELD_META, SENSITIVE_RULE_KEYS } from "@/features/financial-rules/constants";
import { diffRuleKeys, errorCodeOf } from "@/features/financial-rules/schema";
import { restoreFinancialRules } from "@/features/financial-rules/services/financialRulesService";
import { managerApprovalService } from "@/services/managerApprovalService";
import {
  useFinancialRulesHistory,
  useInvalidateFinancialRulesHistory,
} from "@/features/financial-rules/hooks/useFinancialRulesQuery";
import {
  diffArrow,
  formatDate,
  formatRuleValue,
} from "@/features/financial-rules/utils/format";
import type {
  AnyRecord,
  FinancialRuleVersionRow,
} from "@/features/financial-rules/types";

type TranslateFn = (key: string, options?: Record<string, unknown>) => string;

/**
 * One CSV cell: quoted/escaped, and formula-leading text neutralized so a
 * reason or actor cannot execute when the export is opened in Excel.
 * Signed plain numbers keep their sign (they are data, not formulas).
 */
export function historyCsvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

function rowDiffs(row: FinancialRuleVersionRow) {
  const before = (row.old_values || {}) as AnyRecord;
  const after = (row.new_values || {}) as AnyRecord;
  return diffRuleKeys(before, after).map((key) => ({
    key,
    before: before[key],
    after: after[key],
  }));
}

/**
 * Structured rule-change history (GET /financial-rules/history): who
 * saved, when, with what reason, and the exact before/after diff —
 * replacing the old generic activity-log view that never showed diffs.
 */
function restoreErrorKeyOf(error: unknown): string {
  const code = errorCodeOf(error);
  if (code === "VERSION_CONFLICT") return "finRulesHook.saveConflict";
  if (code === "SECOND_APPROVER_REQUIRED")
    return "finRulesHook.secondApproverRequiredToast";
  if (code === "CHANGE_REASON_REQUIRED") return "finRulesHook.reasonRequired";
  return "finRules.restoreFailed";
}

export function HistoryPanel({
  t,
  locale,
  currentVersion,
  currentRules,
  draftDirty = false,
  onRestored,
}: {
  t: TranslateFn;
  locale: string;
  currentVersion: number;
  /** Live saved rules: the restore dialog diffs against these, not the
   *  target version's own old_values (which may be stale by now). */
  currentRules?: AnyRecord;
  draftDirty?: boolean;
  onRestored?: () => void;
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [pendingRestore, setPendingRestore] =
    useState<FinancialRuleVersionRow | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreErrorKey, setRestoreErrorKey] = useState<string | null>(null);
  const [approverUsername, setApproverUsername] = useState("");
  const [approverPassword, setApproverPassword] = useState("");
  const [restoreReason, setRestoreReason] = useState("");
  const invalidateHistory = useInvalidateFinancialRulesHistory();
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [actor, setActor] = useState("");
  const [debouncedActor, setDebouncedActor] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [limit, setLimit] = useState(30);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchTerm), 300);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedActor(actor), 300);
    return () => window.clearTimeout(timer);
  }, [actor]);
  const { data, isLoading, isFetching, isError, refetch } =
    useFinancialRulesHistory(limit, debouncedQuery, {
      actor: debouncedActor,
      fromDate,
      toDate,
    });

  async function handleRestore() {
    if (!pendingRestore) return;
    setRestoring(true);
    setRestoreErrorKey(null);
    try {
      // Same maker–checker ceremony as a save: when a second approver
      // co-signs, mint their purpose-bound token here and send only it.
      let approvalToken: string | undefined;
      if (restoreNeedsApprover && approverUsername.trim()) {
        const approval = await managerApprovalService.issue(
          approverUsername,
          approverPassword,
          "financial_rules_update",
        );
        approvalToken = approval.approval_token;
      }
      await restoreFinancialRules(pendingRestore.id, {
        expectedVersion: currentVersion,
        reason: restoreReason.trim() || t("finRules.restoreReason"),
        ...(approvalToken ? { approvalToken } : {}),
      });
      setPendingRestore(null);
      setApproverUsername("");
      setApproverPassword("");
      invalidateHistory();
      onRestored?.();
    } catch (error) {
      // Keep the dialog open: the error explains what to fix before retry.
      setRestoreErrorKey(restoreErrorKeyOf(error));
    } finally {
      setRestoring(false);
    }
  }

  // Filtering happens server-side (debounced q/actor + date range);
  // rows arrive page-ready.
  const rows = data || [];
  // What restoring this version really changes: the live saved rules against
  // the target snapshot, not the version's own old_values (stale after later
  // saves). Keys the target did not touch are not part of the restore.
  const restoreDiffs = (() => {
    if (!pendingRestore) return [];
    const target = (pendingRestore.new_values || {}) as AnyRecord;
    if (!Object.keys(target).length) return rowDiffs(pendingRestore);
    const previous = (pendingRestore.old_values || {}) as AnyRecord;
    return Object.keys(target)
      .map((key) => ({
        key,
        // Own-property check, not ??: a live null is a real value.
        before:
          currentRules && key in currentRules ? currentRules[key] : previous[key],
        after: target[key],
      }))
      .filter(
        (diff) => JSON.stringify(diff.before) !== JSON.stringify(diff.after),
      );
  })();
  // The backend gates on the live gate flag OR the target's, so a restore
  // that turns the gate on can still need a co-signer here.
  const restoreGateActive =
    Boolean(currentRules?.requireSecondApproverForSensitiveRules) ||
    Boolean(
      ((pendingRestore?.new_values || {}) as AnyRecord)
        .requireSecondApproverForSensitiveRules,
    );
  const restoreNeedsApprover =
    restoreGateActive &&
    restoreDiffs.some((diff) =>
      (SENSITIVE_RULE_KEYS as readonly string[]).includes(diff.key),
    );
  const hasFilters = Boolean(
    searchTerm || actor || fromDate || toDate,
  );
  function clearFilters() {
    setSearchTerm("");
    setActor("");
    setFromDate("");
    setToDate("");
  }

  // Export exactly what the audit view shows (filtered rows + diffs),
  // as CSV with a BOM so Excel opens Arabic correctly.
  function exportHistoryCsv() {
    const header = [
      t("finRules.thWhen"),
      t("finRules.thActor"),
      t("finRules.thReason"),
      t("finRules.thEdit"),
    ];
    const cell = historyCsvCell;
    const lines = rows.map((row) => {
      const changed = rowDiffs(row)
        .map((diff) => {
          const meta = FIELD_META[diff.key];
          const label = meta ? t(meta.labelKey) : diff.key;
          return `${label}: ${formatRuleValue(diff.before, diff.key, t)} ${diffArrow()} ${formatRuleValue(diff.after, diff.key, t)}`;
        })
        .join(" | ");
      return [
        row.created_at,
        row.changed_by_name || "",
        row.reason || "",
        changed,
      ].map(cell);
    });
    const csv = "\uFEFF" + [header.map(cell), ...lines].map((line) => line.join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `financial_rules_history_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  if (isLoading) {
    return <SkeletonCard variant="content" />;
  }

  return (
    <>
    <TableCard
      title={
        <span className="flex items-center gap-2">
          <Search size={16} className="text-accent" aria-hidden="true" />
          {t("finRules.historyTitle")}
        </span>
      }
      description={t("finRules.historySubtitle")}
      count={rows.length}
      countLabel={t("finRules.historyCount", { count: rows.length })}
      tools={
        <div className="flex w-full flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search
              size={16}
              className="pointer-events-none absolute end-3.5 top-1/2 -translate-y-1/2 text-content-secondary"
              aria-hidden="true"
            />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t("finRules.historySearchPlaceholder")}
              aria-label={t("finRules.historySearchAria")}
              className="h-11 rounded-xl border-line/60 bg-raised pe-10 ps-4 text-xs font-semibold shadow-sm focus-visible:ring-accent/30"
            />
          </div>
          <Input
            value={actor}
            onChange={(e) => setActor(e.target.value)}
            placeholder={t("finRules.historyActorPlaceholder")}
            aria-label={t("finRules.thActor")}
            className="h-11 w-full rounded-xl border-line/60 bg-raised px-4 text-xs font-semibold shadow-sm focus-visible:ring-accent/30 sm:w-44"
          />
          <label className="flex items-center gap-1.5 text-[11px] font-bold text-content-secondary">
            {t("finRules.historyFrom")}
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-11 rounded-xl border-line/60 bg-raised px-3 text-xs font-semibold shadow-sm focus-visible:ring-accent/30"
            />
          </label>
          <label className="flex items-center gap-1.5 text-[11px] font-bold text-content-secondary">
            {t("finRules.historyTo")}
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-11 rounded-xl border-line/60 bg-raised px-3 text-xs font-semibold shadow-sm focus-visible:ring-accent/30"
            />
          </label>
          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              className="min-h-11 gap-1 text-[11px] font-black text-content-secondary"
            >
              <X size={13} aria-hidden="true" />
              {t("finRules.historyClearFilters")}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={exportHistoryCsv}
            disabled={rows.length === 0}
            className="min-h-11 gap-1.5 text-[11px] font-black"
          >
            <Download size={13} aria-hidden="true" />
            {t("finRules.historyExport")}
          </Button>
        </div>
      }
    >
      {isError ? (
        <div className="space-y-3 p-4">
          <InlineNotice tone="warning" className="rounded-xl">
            {t("finRules.historyLoadFailed")}
          </InlineNotice>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            className="min-h-11 gap-2 font-bold"
          >
            {t("finRules.retry")}
          </Button>
        </div>
      ) : (
        <div className="overflow-x-auto p-2">
          <Table>
            <TableHeader>
              <TableRow className="border-line/50 bg-sunken/30 hover:bg-sunken/30">
                <TableHead className="py-3.5 text-start text-xs font-black text-content-secondary">
                  {t("finRules.thWhen")}
                </TableHead>
                <TableHead className="py-3.5 text-start text-xs font-black text-content-secondary">
                  {t("finRules.thActor")}
                </TableHead>
                <TableHead className="py-3.5 text-start text-xs font-black text-content-secondary">
                  {t("finRules.thReason")}
                </TableHead>
                <TableHead className="py-3.5 text-start text-xs font-black text-content-secondary">
                  {t("finRules.thEdit")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-border/50">
              {rows.map((row) => {
                const diffs = rowDiffs(row);
                const expanded = expandedId === row.id;
                return (
                  <React.Fragment key={row.id}>
                    <TableRow className="transition-colors hover:bg-sunken/20">
                      <TableCell className="py-4 text-xs font-bold tabular-nums text-content-secondary" dir="ltr">
                        {formatDate(row.created_at, locale)}
                      </TableCell>
                      <TableCell className="py-4 text-sm font-bold text-content">
                        {row.changed_by_name || "—"}
                      </TableCell>
                      <TableCell className="max-w-xs truncate py-4 text-sm font-medium text-content">
                        {row.reason || t("finRules.noReason")}
                      </TableCell>
                      <TableCell className="py-4">
                        <div className="flex flex-col items-start gap-1.5">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-label={
                            expanded
                              ? t("finRules.collapseChanges")
                              : t("finRules.expandChanges")
                          }
                          onClick={() =>
                            setExpandedId(expanded ? null : row.id)
                          }
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-black text-content-accent transition-colors hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          <Badge variant="outline" className="rounded-lg bg-raised px-2 py-0.5 text-[11px] font-bold">
                            {t("finRules.changesCount", { count: diffs.length })}
                          </Badge>
                          <ChevronDown
                            size={15}
                            aria-hidden="true"
                            className={cn(
                              "transition-transform",
                              expanded && "rotate-180",
                            )}
                          />
                        </button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={draftDirty}
                          title={draftDirty ? t("finRules.restoreWhileDirty") : undefined}
                          onClick={() => {
                            setRestoreErrorKey(null);
                            setRestoreReason(t("finRules.restoreReason"));
                            setPendingRestore(row);
                          }}
                          className="min-h-11 gap-1.5 px-3 text-[11px] font-black"
                        >
                          <RotateCcw size={13} aria-hidden="true" />
                          {t("finRules.restoreAction")}
                        </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    {expanded && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={4} className="bg-sunken/30 py-3">
                          <ul className="space-y-1.5">
                            {diffs.map((diff) => {
                              const meta = FIELD_META[diff.key];
                              return (
                                <li
                                  key={diff.key}
                                  className="flex flex-wrap items-center gap-2 rounded-lg border border-line/50 bg-raised px-3 py-2 text-xs font-bold"
                                >
                                  <span className="text-content">
                                    {meta ? t(meta.labelKey) : diff.key}
                                  </span>
                                  <span className="sr-only">{t("finRules.diffBefore")}</span>
                                  <span className="text-danger line-through">
                                    {formatRuleValue(diff.before, diff.key, t)}
                                  </span>
                                  <span aria-hidden="true" className="text-content-tertiary">
                                    {diffArrow()}
                                  </span>
                                  <span className="sr-only">{t("finRules.diffAfter")}</span>
                                  <span className="text-success">
                                    {formatRuleValue(diff.after, diff.key, t)}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                );
              })}
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="h-64">
                    <EmptyState
                      variant="table"
                      icon={FileLock2}
                      title={t("finRules.historyEmptyTitle")}
                      message={t("finRules.historyEmptyMessage")}
                    />
                    {searchTerm && (
                      <div className="flex justify-center pb-6">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setSearchTerm("")}
                          className="min-h-11 font-bold"
                        >
                          {t("finRules.clearSearch")}
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          {rows.length >= limit && limit < 100 && (
            <div className="flex justify-center p-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={isFetching}
                disabled={isFetching}
                onClick={() => setLimit((current) => Math.min(100, current + 30))}
                className="min-h-11 font-bold"
              >
                {t("finRules.loadMore")}
              </Button>
            </div>
          )}
        </div>
      )}
    </TableCard>

    <ConfirmDialog
      open={pendingRestore !== null}
      onOpenChange={(open) => {
        if (!open && !restoring) setPendingRestore(null);
      }}
      title={t("finRules.restoreTitle")}
      description={t("finRules.restoreDesc")}
      confirmText={t("finRules.restoreAction")}
      cancelText={t("finRules.cancelAction")}
      loading={restoring}
      confirmDisabled={restoreDiffs.length === 0}
      onConfirm={handleRestore}
    >
      <div className="space-y-2">
        {pendingRestore && (
          <div className="space-y-1.5">
            <p className="text-xs font-black text-content">
              {t("finRules.restoreTarget", {
                version: pendingRestore.version,
                date: formatDate(pendingRestore.created_at, locale),
              })}
            </p>
            {restoreDiffs.length === 0 ? (
              <p className="text-xs font-bold text-content-secondary">
                {t("finRules.restoreNoChanges")}
              </p>
            ) : (
            <ul className="max-h-40 space-y-1 overflow-y-auto">
              {restoreDiffs.map((diff) => (
                <li
                  key={diff.key}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-line/50 bg-sunken/40 px-3 py-1.5 text-[11px] font-bold"
                >
                  <span className="text-content">
                    {FIELD_META[diff.key]
                      ? t(FIELD_META[diff.key].labelKey)
                      : diff.key}
                  </span>
                  <span className="sr-only">{t("finRules.diffBefore")}</span>
                  <span className="text-danger line-through">
                    {formatRuleValue(diff.before, diff.key, t)}
                  </span>
                  <span aria-hidden="true" className="text-content-tertiary">
                    {diffArrow()}
                  </span>
                  <span className="sr-only">{t("finRules.diffAfter")}</span>
                  <span className="text-success">
                    {formatRuleValue(diff.after, diff.key, t)}
                  </span>
                </li>
              ))}
            </ul>
            )}
          </div>
        )}
        {restoreErrorKey && (
          <p role="alert" className="text-xs font-bold text-danger">
            {t(restoreErrorKey)}
          </p>
        )}
        <div className="space-y-1">
          <label htmlFor="restore-reason" className="block text-xs font-bold text-content-secondary">
            {t("finRules.restoreReasonLabel")}
          </label>
          <Input
            id="restore-reason"
            value={restoreReason}
            onChange={(e) => setRestoreReason(e.target.value)}
            maxLength={500}
            className="h-11 rounded-xl"
          />
        </div>
        {restoreNeedsApprover && (
          <>
            <div className="space-y-1">
              <label htmlFor="restore-approver-username" className="block text-xs font-bold text-content-secondary">
                {t("finRules.approverUsernameLabel")}
              </label>
              <Input
                id="restore-approver-username"
                value={approverUsername}
                onChange={(e) => setApproverUsername(e.target.value)}
                autoComplete="off"
                maxLength={100}
                className="h-11 rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="restore-approver-password" className="block text-xs font-bold text-content-secondary">
                {t("finRules.approverPasswordLabel")}
              </label>
              <Input
                id="restore-approver-password"
                type="password"
                value={approverPassword}
                onChange={(e) => setApproverPassword(e.target.value)}
                autoComplete="off"
                className="h-11 rounded-xl"
              />
            </div>
            <p className="text-[11px] leading-relaxed text-content-secondary">
              {t("finRules.restoreApproverHint")}
            </p>
          </>
        )}
      </div>
    </ConfirmDialog>
    </>
  );
}
