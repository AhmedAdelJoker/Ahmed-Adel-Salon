import type { InventoryLog } from "@/features/inventory-archive/types";
import { formatDate } from "@/lib/core/utils";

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
  net: string;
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
  typeAdjust: string;
}

interface ArchivePrintPayload {
  salonName?: string | null;
  logs: InventoryLog[];
  summary: { total: number; adds: number; removes: number; net: number };
  /** Human-readable applied filter, e.g. "وارد · 01/06 ← 02/06" or "الكل". */
  filterLabel: string;
  locale: string;
  direction: "rtl" | "ltr";
  labels: ArchivePrintLabels;
  issuedAt?: string;
}

const escapeHtml = (value: unknown): string =>
  String(value ?? "—")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Reflects the exact rows the user sees — an archive nobody can read is an archive nobody audits. */
export function buildArchivePrintHtml(payload: ArchivePrintPayload): string {
  const { salonName, logs, summary, filterLabel, locale, direction, labels, issuedAt } = payload;
  const issued = issuedAt ?? formatDate(new Date().toISOString());
  const typeLabel = (type: string): string =>
    type === "add" ? labels.typeAdd : type === "remove" ? labels.typeRemove : labels.typeAdjust;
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
      )}</td><td>${escapeHtml(typeLabel(log.type))}</td><td>${escapeHtml(
        log.product_name,
      )}</td><td>${escapeHtml(formatAmount(log.change_amount))}</td><td>${
        log.stock_before != null && log.stock_after != null
          ? `${escapeHtml(formatAmount(log.stock_before))} ← ${escapeHtml(formatAmount(log.stock_after))}`
          : "—"
      }</td><td>${escapeHtml(creatorOf(log))}</td><td>${escapeHtml(log.note ?? "")}</td></tr>`,
    )
    .join("");

      const salonLine = salonName
        ? `<div class="salon">${escapeHtml(salonName)}</div>`
        : "";
      return `<!DOCTYPE html><html lang="${escapeHtml(locale)}" dir="${escapeHtml(direction)}"><head><meta charset="utf-8"><title>${escapeHtml(
    labels.title,
  )}</title><style>@page{margin:15mm}body{font-family:"Cairo","Segoe UI",Tahoma,Arial,sans-serif;color:#111827;padding:0;font-size:11px}.doc{max-width:100%}h1{font-size:19px;margin:0 0 2px}.salon{font-size:12px;font-weight:700;color:#4b5563;margin-bottom:12px}.meta{font-size:10px;color:#6b7280;margin:0 0 16px;padding-bottom:10px;border-bottom:2px solid #e5e7eb}.stats{display:flex;gap:14px;margin-bottom:16px}.stat{flex:1;border:1px solid #e5e7eb;border-radius:8px;padding:8px 10px}.stat-label{font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#6b7280}.stat-value{font-size:15px;font-weight:800;margin-top:2px}table{width:100%;border-collapse:collapse;font-size:9px}th,td{border:1px solid #e5e7eb;padding:5px 7px;text-align:start}th{background:#f3f4f6;font-size:8px;text-transform:uppercase;letter-spacing:.06em}tbody tr:nth-child(even){background:#fafafa}tfoot td{font-weight:800;background:#f9fafb}.sig{display:flex;justify-content:space-between;gap:30px;margin-top:36px}.sig-block{flex:1}.sig-line{border-top:1px solid #111827;margin-top:28px;padding-top:4px;font-size:9px;color:#374151}</style></head><body><div class="doc"><h1>${escapeHtml(labels.title)}</h1>${salonLine}<div class="meta">${escapeHtml(
    labels.issuedMeta(issued, filterLabel || labels.filterAll),
  )}</div><div class="stats"><div class="stat"><div class="stat-label">${escapeHtml(
    labels.adds,
  )}</div><div class="stat-value">${escapeHtml(formatAmount(summary.adds))}</div></div><div class="stat"><div class="stat-label">${escapeHtml(
    labels.removes,
  )}</div><div class="stat-value">${escapeHtml(formatAmount(summary.removes))}</div></div><div class="stat"><div class="stat-label">${escapeHtml(
    labels.adjusts,
  )}</div><div class="stat-value">${escapeHtml(formatAmount(Math.max(0, summary.total - summary.adds - summary.removes)))}</div></div><div class="stat"><div class="stat-label">${escapeHtml(
    labels.net,
  )}</div><div class="stat-value">${escapeHtml(formatSigned(summary.net))}</div></div></div><table><thead><tr><th>${escapeHtml(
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
  )}</div></div></div></div></body></html>`;
}

function formatAmount(value: unknown): string {
  const n = Number(value ?? 0);
  if (Number.isNaN(n)) return String(value ?? "—");
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function formatSigned(value: number): string {
  const n = Number(value ?? 0);
  return `${n >= 0 ? "+" : ""}${formatAmount(n)}`;
}

/** Pops a print-ready iframe, prints it and cleans up — the attendance pattern. */
export function printArchiveDocument(payload: ArchivePrintPayload): void {
  const html = buildArchivePrintHtml(payload);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.left = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "none";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);
  try {
    const doc = iframe.contentWindow?.document;
    if (!doc) throw new Error("print document unavailable");
    doc.open();
    doc.write(html);
    doc.close();
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    window.setTimeout(() => iframe.remove(), 2000);
  } catch (error) {
    iframe.remove();
    throw error;
  }
}
