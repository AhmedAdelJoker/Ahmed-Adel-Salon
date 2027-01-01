import type { InventoryLog } from "@/features/inventory-archive/types";
import { formatDate } from "@/lib/core/utils";
import { buildA4Sheet, escapeHtml, printA4Document } from "@/lib/print/a4";

interface ArchivePrintLabels {
  title: string;
  issuedMeta: (date: string, filter: string) => string;
  filterAll: string;
  movementNo: (id: number) => string;
  colMovement: string;
  colDate: string;
  colType: string;
  colProduct: string;
  colChange: string;
  colBalance: string;
  colUser: string;
  colNote: string;
  /** Deprecated: mixed-unit net quantities are no longer printed. */
  net?: string;
  adds: string;
  removes: string;
  adjusts: string;
  totals: string;
  signatureName: string;
  signatureLine: string;
  system: string;
  user: (id: number) => string;
  typeAdd: string;
  typeRemove: string;
  typeAutoFromSession?: string;
  typeAdjust: string;
}

interface ArchivePrintPayload {
  salonName?: string | null;
  logs: InventoryLog[];
  summary: { total: number; adds: number; removes: number; adjusts?: number; net?: number };
  /** Human-readable applied filter, e.g. "وارد · 01/06 ← 02/06" or "الكل". */
  filterLabel: string;
  locale: string;
  direction: "rtl" | "ltr";
  labels: ArchivePrintLabels;
  issuedAt?: string;
}

/** The rules this document adds on top of the shared sheet. */
const SHEET_CSS = `
@page{margin:15mm}
body{font-size:11px}
.doc{max-width:100%}
table{font-size:9px}
th,td{border:1px solid #e5e7eb;padding:5px 7px}
th{background:#f3f4f6}
tbody tr:nth-child(even){background:#fafafa}
tfoot td{background:#f9fafb}
`;

/** Reflects the exact rows the user sees — an archive nobody can read is an archive nobody audits. */
export function buildArchivePrintHtml(payload: ArchivePrintPayload): string {
  const { salonName, logs, summary, filterLabel, locale, direction, labels, issuedAt } = payload;
  const issued = issuedAt ?? formatDate(new Date().toISOString());
  const typeLabel = (log: InventoryLog): string =>
    log.type === "add"
      ? labels.typeAdd
      : log.type === "auto_from_session" || log.source_type === "session"
        ? labels.typeAutoFromSession ?? labels.typeRemove
        : log.type === "remove"
          ? labels.typeRemove
          : labels.typeAdjust;
  const creatorOf = (log: InventoryLog): string =>
    log.created_by_name && String(log.created_by_name).trim()
      ? String(log.created_by_name)
      : log.created_by_user_id != null
        ? labels.user(log.created_by_user_id)
        : labels.system;

  const rowsHtml = logs
    .map(
      (log) => `<tr><td>${escapeHtml(labels.movementNo(log.id))}</td><td>${escapeHtml(
        log.created_at ? formatDate(log.created_at) : "",
      )}</td><td>${escapeHtml(typeLabel(log))}</td><td>${escapeHtml(
        log.product_name,
      )}</td><td>${escapeHtml(formatAmount(log.change_amount))}</td><td>${
        log.stock_before != null && log.stock_after != null
          ? `${escapeHtml(formatAmount(log.stock_before))} ← ${escapeHtml(formatAmount(log.stock_after))}`
          : "—"
      }</td><td>${escapeHtml(creatorOf(log))}</td><td>${escapeHtml(log.note ?? "")}</td></tr>`,
    )
    .join("");

  const body = `<div class="doc"><div class="stats"><div class="stat"><div class="stat-label">${escapeHtml(
    labels.adds,
  )}</div><div class="stat-value">${escapeHtml(formatAmount(summary.adds))}</div></div><div class="stat"><div class="stat-label">${escapeHtml(
    labels.removes,
  )}</div><div class="stat-value">${escapeHtml(formatAmount(summary.removes))}</div></div><div class="stat"><div class="stat-label">${escapeHtml(
    labels.adjusts,
  )}</div><div class="stat-value">${escapeHtml(formatAmount(summary.adjusts ?? Math.max(0, summary.total - summary.adds - summary.removes)))}</div></div></div><table><thead><tr><th>${escapeHtml(
    labels.colMovement,
  )}</th><th>${escapeHtml(labels.colDate)}</th><th>${escapeHtml(labels.colType)}</th><th>${escapeHtml(
    labels.colProduct,
  )}</th><th>${escapeHtml(labels.colChange)}</th><th>${escapeHtml(labels.colBalance)}</th><th>${escapeHtml(
    labels.colUser,
  )}</th><th>${escapeHtml(labels.colNote)}</th></tr></thead><tbody>${rowsHtml}</tbody><tfoot><tr><td colspan="8">${escapeHtml(
    labels.totals,
  )}: ${escapeHtml(formatAmount(logs.length))}</td></tr></tfoot></table><div class="sig"><div class="sig-block"><div class="sig-line">${escapeHtml(
    labels.signatureName,
  )}</div></div><div class="sig-block"><div class="sig-line">${escapeHtml(
    labels.signatureLine,
  )}</div></div></div></div>`;

  return buildA4Sheet({
    title: labels.title,
    subtitle: salonName ?? undefined,
    meta: labels.issuedMeta(issued, filterLabel || labels.filterAll),
    body,
    locale,
    direction,
    extraCss: SHEET_CSS,
  });
}

function formatAmount(value: unknown): string {
  const n = Number(value ?? 0);
  if (Number.isNaN(n)) return String(value ?? "—");
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/** Pops a print-ready iframe, prints it and cleans up — the shared A4 engine. */
export function printArchiveDocument(payload: ArchivePrintPayload): void {
  printA4Document(buildArchivePrintHtml(payload));
}
