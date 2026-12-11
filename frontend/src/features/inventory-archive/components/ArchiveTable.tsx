import { ChevronLeft, Plus, Minus, Settings } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { cn, formatDateTime, formatNumber } from "@/lib/core/utils";
import type { InventoryLog } from "@/features/inventory-archive";

interface ArchiveTableProps {
  logs: InventoryLog[];
  onOpen: (log: InventoryLog) => void;
}

const TYPE_META = {
  add: {
    icon: Plus,
    cls: "bg-success/10 text-success",
    badge: "success" as const,
    key: "inventoryArchive.add",
  },
  remove: {
    icon: Minus,
    cls: "bg-danger/10 text-danger",
    badge: "danger" as const,
    key: "inventoryArchive.remove",
  },
  auto_from_session: {
    icon: Minus,
    cls: "bg-danger/10 text-danger",
    badge: "danger" as const,
    key: "inventoryArchive.autoFromSession",
  },
  adjust: {
    icon: Settings,
    cls: "bg-info/10 text-info",
    badge: "info" as const,
    key: "inventoryArchive.adjust",
  },
} as const;

/**
 * The ledger itself. A real button in the last cell opens the detail, so
 * the table keeps its row semantics for assistive technology.
 * Mouse users can still click anywhere on the row.
 */
export function ArchiveTable({ logs, onOpen }: ArchiveTableProps) {
  const { t } = useTranslation("owner");

  const creatorOf = (log: InventoryLog) =>
    log.created_by_name && String(log.created_by_name).trim()
      ? String(log.created_by_name)
      : log.created_by_user_id != null
        ? t("inventoryArchive.creatorUser", { id: log.created_by_user_id })
        : t("inventoryArchive.creatorSystem");

  return (
    <>
    <div className="hidden overflow-x-auto rounded-2xl border border-line bg-raised shadow-sm lg:block">
      <table className="w-full min-w-[780px] border-collapse text-start">
        <thead>
          <tr className="border-b border-line bg-sunken/40 text-xs">
            <th scope="col" className="p-3 text-start font-bold text-content-secondary">{t("inventoryArchive.colMovement")}</th>
            <th scope="col" className="p-3 text-start font-bold text-content-secondary">{t("inventoryArchive.colProduct")}</th>
            <th scope="col" className="p-3 text-start font-bold text-content-secondary">{t("inventoryArchive.colChange")}</th>
            <th scope="col" className="p-3 text-start font-bold text-content-secondary">{t("inventoryArchive.colBalance")}</th>
            <th scope="col" className="p-3 text-start font-bold text-content-secondary">{t("inventoryArchive.colUser")}</th>
            <th scope="col" className="p-3 text-start font-bold text-content-secondary">{t("inventoryArchive.colDate")}</th>
            <th scope="col" className="w-24 p-3 text-start font-bold text-content-secondary">
              <span className="sr-only">{t("inventoryArchive.colActions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {logs.map((log) => {
            const meta = TYPE_META[log.type as keyof typeof TYPE_META] ?? TYPE_META.adjust;
            const Icon = meta.icon;
            const change = Number(log.change_amount);
            return (
              <tr
                key={log.id}
                onClick={() => onOpen(log)}
                className="cursor-pointer border-b border-line/60 align-middle text-xs transition-colors last:border-0 odd:bg-sunken/30 hover:bg-accent/5"
              >
                <td className="p-3">
                  <div className="flex items-center gap-2">
                    <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", meta.cls)}>
                      <Icon size={14} strokeWidth={2.2} />
                    </span>
                    <div>
                      <div className="text-xs font-black tabular-nums text-content">
                        {t("inventoryArchive.movementNo", { id: log.id })}
                      </div>
                      <Badge variant={meta.badge} className="mt-0.5 rounded-md px-1.5 py-0 text-xs font-bold">
                        {t(meta.key)}
                      </Badge>
                    </div>
                  </div>
                </td>
                <td className="max-w-[220px] p-3">
                  <div className="truncate text-sm font-bold text-content" title={log.product_name || undefined}>
                    {log.product_name || t("inventoryArchive.unknownProduct", { id: log.product_id })}
                  </div>
                  <div className="truncate text-xs font-medium text-content-secondary">
                    {log.product_category || t("inventoryArchive.unknownCategory")}
                    {log.note ? ` • ${log.note}` : ""}
                  </div>
                </td>
                <td
                  className={cn(
                    "p-3 font-black tabular-nums",
                    change > 0 ? "text-success" : change < 0 ? "text-danger" : "text-content",
                  )}
                >
                  {change > 0 ? "+" : ""}
                  {formatNumber(change)} {log.product_unit || ""}
                </td>
                <td className="p-3 text-xs font-bold tabular-nums text-content-secondary">
                  {log.stock_before != null && log.stock_after != null
                    ? `${formatNumber(log.stock_before)} → ${formatNumber(log.stock_after)}`
                    : t("inventoryArchive.balanceUnknown")}
                </td>
                <td className="p-3 text-xs font-medium text-content">
                  {creatorOf(log)}
                </td>
                <td className="p-3 text-xs font-medium tabular-nums text-content-secondary">
                  {log.created_at ? formatDateTime(log.created_at) : "—"}
                </td>
                <td className="p-3">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(log);
                    }}
                    aria-label={t("inventoryArchive.movementNo", { id: log.id })}
                    className="inline-flex min-h-11 items-center gap-0.5 rounded-lg px-2 text-xs font-bold text-accent transition-colors hover:bg-accent/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                  >
                    {t("inventoryArchive.details")}
                    <ChevronLeft size={14} aria-hidden />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>

    {/* Mobile: the same ledger, stacked — no sideways scrolling to audit a movement. */}
    <div className="divide-y divide-line-subtle overflow-hidden rounded-2xl border border-line bg-raised shadow-sm lg:hidden">
      {logs.map((log) => {
        const meta = TYPE_META[log.type as keyof typeof TYPE_META] ?? TYPE_META.adjust;
        const Icon = meta.icon;
        const change = Number(log.change_amount);
        return (
          <button
            key={log.id}
            type="button"
            onClick={() => onOpen(log)}
            aria-label={t("inventoryArchive.movementNo", { id: log.id })}
            className="flex w-full items-start gap-3 p-4 text-start transition-colors hover:bg-sunken/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
          >
            <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", meta.cls)}>
              <Icon size={15} strokeWidth={2.2} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-black text-content">
                  {log.product_name || t("inventoryArchive.unknownProduct", { id: log.product_id })}
                </span>
                <span
                  className={cn(
                    "shrink-0 text-sm font-black tabular-nums",
                    change > 0 ? "text-success" : change < 0 ? "text-danger" : "text-content",
                  )}
                >
                  {change > 0 ? "+" : ""}
                  {formatNumber(change)} {log.product_unit || ""}
                </span>
              </span>
              <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-content-secondary">
                <Badge variant={meta.badge} className="rounded-md px-1.5 py-0 text-xs font-bold">
                  {t(meta.key)}
                </Badge>
                <span className="tabular-nums">#{log.id}</span>
                <span>{creatorOf(log)}</span>
                <span className="tabular-nums">{log.created_at ? formatDateTime(log.created_at) : "—"}</span>
                {log.stock_before != null && log.stock_after != null && (
                  <span className="tabular-nums">
                    {formatNumber(log.stock_before)} → {formatNumber(log.stock_after)}
                  </span>
                )}
              </span>
              {log.note && (
                <span className="mt-1 block truncate text-xs font-medium text-content-tertiary">
                  {log.note}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
    </>
  );
}

export default ArchiveTable;
