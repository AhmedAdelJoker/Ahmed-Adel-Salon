import { useEffect, useRef } from "react";
import type { TFunction } from "i18next";
import { AlertTriangle, Check, Clock, Eye, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";

import { ageOf } from "@/features/approvals/format";
import type { QueueRow } from "@/features/approvals/types";

interface QueueTableProps {
  rows: QueueRow[];
  selected: Set<string>;
  activeKey: string | null;
  canSelect: (row: QueueRow) => boolean;
  canDecide: (row: QueueRow) => boolean;
  blockedReason: (row: QueueRow) => string;
  onToggle: (row: QueueRow) => void;
  onToggleAll: () => void;
  onOpen: (row: QueueRow) => void;
  onApprove: (row: QueueRow) => void;
  onReject: (row: QueueRow) => void;
  t: TFunction;
}

const HEAD_CELL =
  "whitespace-nowrap px-3 py-2.5 text-start text-[11px] font-bold text-content-tertiary";
const CELL = "px-3 py-3 align-middle";

const badgeVariant = (
  status: string,
): "default" | "success" | "danger" | "secondary" => {
  const value = status.toLowerCase();
  if (["approved", "paid", "audited"].includes(value)) return "success";
  if (["rejected", "cancelled"].includes(value)) return "danger";
  if (
    ["pending", "pending_manager", "pending_owner", "pending_audit", "processing"].includes(value)
  ) {
    return "default";
  }
  return "secondary";
};

export function QueueTable({
  rows,
  selected,
  activeKey,
  canSelect,
  canDecide,
  blockedReason,
  onToggle,
  onToggleAll,
  onOpen,
  onApprove,
  onReject,
  t,
}: QueueTableProps) {
  const selectAllRef = useRef<HTMLInputElement>(null);
  const selectable = rows.filter(canSelect);
  const allSelected = selectable.length > 0 && selectable.every((row) => selected.has(row.key));
  const someSelected = selectable.some((row) => selected.has(row.key));

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected && !allSelected;
  }, [someSelected, allSelected]);

  return (
    <table className="w-full min-w-[780px] border-collapse text-sm">
      <caption className="sr-only">{t("approvals.tableCaption")}</caption>
      <thead>
        <tr className="border-b border-line bg-sunken/60">
          <th scope="col" className={cn(HEAD_CELL, "w-10 pe-0")}>
            <input
              ref={selectAllRef}
              type="checkbox"
              checked={allSelected}
              onChange={onToggleAll}
              disabled={selectable.length === 0}
              aria-label={t("approvals.selectAll")}
              className="h-4 w-4 cursor-pointer rounded border-line accent-[var(--accent-600)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:cursor-not-allowed disabled:opacity-40"
            />
          </th>
          <th scope="col" className={cn(HEAD_CELL, "hidden w-20 sm:table-cell")}>
            {t("approvals.thReference")}
          </th>
          <th scope="col" className={HEAD_CELL}>
            {t("approvals.thOperation")}
          </th>
          <th scope="col" className={cn(HEAD_CELL, "w-32 text-end")}>
            {t("approvals.thAmount")}
          </th>
          <th scope="col" className={cn(HEAD_CELL, "w-28")}>
            {t("approvals.thStatus")}
          </th>
          <th scope="col" className={cn(HEAD_CELL, "w-28")}>
            {t("approvals.thAge")}
          </th>
          <th scope="col" className={cn(HEAD_CELL, "w-[9.5rem] text-end")}>
            {t("approvals.thAction")}
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line-subtle">
        {rows.map((row) => {
          const age = ageOf(row.createdAt, t);
          const selectableRow = canSelect(row);
          const decidable = canDecide(row);
          const reason = decidable ? "" : blockedReason(row);
          return (
            <tr
              key={row.key}
              id={row.key}
              data-active={activeKey === row.key || undefined}
              onClick={(event) => {
                const target = event.target as HTMLElement;
                if (target.closest("button, input, a, select, textarea")) return;
                onOpen(row);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                const target = event.target as HTMLElement;
                if (target.closest("button, input, a, select, textarea")) return;
                event.preventDefault();
                onOpen(row);
              }}
              className={cn(
                "group cursor-pointer transition-colors hover:bg-sunken/60",
                activeKey === row.key && "bg-accent/[0.06] hover:bg-accent/[0.09]",
              )}
            >
              <td className={CELL}>
                <input
                  type="checkbox"
                  checked={selected.has(row.key)}
                  onChange={() => onToggle(row)}
                  disabled={!selectableRow}
                  aria-label={t("approvals.selectRow", { id: row.id })}
                  title={!selectableRow ? reason || undefined : undefined}
                  className="h-4 w-4 cursor-pointer rounded border-line accent-[var(--accent-600)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:cursor-not-allowed disabled:opacity-40"
                />
              </td>
              <td
                className={cn(
                  CELL,
                  "hidden font-mono text-xs font-bold tabular-nums text-content-tertiary sm:table-cell",
                )}
              >
                {row.reference}
              </td>
              <td className={CELL}>
                <div className="max-w-[26rem] truncate text-sm font-extrabold text-content">
                  {row.subject}
                </div>
                <div className="mt-0.5 flex max-w-[26rem] flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-bold text-content-tertiary">
                  <span className="font-mono sm:hidden">{row.reference}</span>
                  <span className="truncate">{row.context}</span>
                  {row.stageLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-warning-content">{row.stageLabel}</span>
                    </>
                  )}
                </div>
              </td>
              <td
                className={cn(
                  CELL,
                  "text-end font-mono text-sm font-bold tabular-nums text-content",
                )}
              >
                {row.amountText}
              </td>
              <td className={CELL}>
                <Badge variant={badgeVariant(row.status)} className="max-w-full truncate">
                  {row.statusLabel}
                </Badge>
              </td>
              <td className={CELL}>
                {age ? (
                  <span
                    title={row.createdAt ?? undefined}
                    className={cn(
                      "inline-flex items-center gap-1 text-[11px] font-bold",
                      age.tone === "late"
                        ? "text-danger"
                        : age.tone === "warn"
                          ? "text-warning-content"
                          : "text-content-tertiary",
                    )}
                  >
                    {age.tone === "late" ? (
                      <AlertTriangle size={12} aria-hidden="true" />
                    ) : (
                      <Clock size={12} aria-hidden="true" />
                    )}
                    {age.text}
                  </span>
                ) : (
                  <span className="text-content-tertiary">—</span>
                )}
              </td>
              <td className={cn(CELL, "text-end")}>
                <div className="flex items-center justify-end gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 min-h-0 text-content-secondary"
                    onClick={() => onOpen(row)}
                    aria-label={t("approvals.openDetails")}
                    title={t("approvals.openDetails")}
                  >
                    <Eye size={15} aria-hidden="true" />
                  </Button>
                  {row.status && canSelect(row) && (
                    <>
                      <Button
                        variant="successSoft"
                        size="sm"
                        className="h-8 min-h-0 px-2"
                        onClick={() => onApprove(row)}
                        disabled={!decidable}
                        title={reason || t("approvals.btnApprove")}
                      >
                        <Check size={14} aria-hidden="true" />
                        <span className="hidden lg:inline">{t("approvals.btnApprove")}</span>
                      </Button>
                      <Button
                        variant="dangerSoft"
                        size="sm"
                        className="h-8 min-h-0 px-2"
                        onClick={() => onReject(row)}
                        disabled={!decidable}
                        title={reason || t("approvals.btnReject")}
                      >
                        <X size={14} aria-hidden="true" />
                        <span className="hidden lg:inline">{t("approvals.btnReject")}</span>
                      </Button>
                    </>
                  )}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
