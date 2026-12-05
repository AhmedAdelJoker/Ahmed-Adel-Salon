import { longDayLabel, salonDayKey } from "@/lib/format/salonTime";
import {
  buildA4Sheet,
  escapeHtml,
  printA4Document,
  printMoney,
  printQty,
} from "@/lib/print/a4";

/**
 * The printable inventory ledger.
 *
 * The screen is a ledger the owner may want on paper, so it prints as one: an
 * A4 document built from the rows the screen shows.
 *
 * The SHEET itself comes from the shared print engine (`@/lib/print/a4`):
 * the stylesheet, the `@page` rule, the runtime theme values and the escaping
 * are the app's, so the paper follows the theme the owner is looking at and
 * this file carries no colour literal and no iframe dance of its own. The
 * engine prints from a hidden iframe -- never `window.print()` on the live
 * page, which would print the whole application chrome instead of the ledger.
 */

export type InventoryPrintStatus = "stable" | "low" | "out" | "archived";

export interface InventoryPrintRow {
  name: string;
  sku?: string | null;
  category?: string | null;
  /** Base units on the shelf. */
  quantity: number;
  /** The converted unit label ("جم" / "مل" / "قطعة"). */
  unitLabel: string;
  /** Whole packs, when the product has a pack size. */
  packs?: number | null;
  /** Money on the shelf, at the unit price. */
  value: number;
  status: InventoryPrintStatus;
}

export interface InventoryPrintLabels {
  title: string;
  issuedMeta: (date: string, filter: string) => string;
  filterAll: string;
  colName: string;
  colSku: string;
  colCategory: string;
  colStock: string;
  colPacks: string;
  colValue: string;
  colStatus: string;
  totals: string;
  totalValue: string;
  signatureName: string;
  signatureLine: string;
  statusStable: string;
  statusLow: string;
  statusOut: string;
  statusArchived: string;
}

export interface InventoryPrintPayload {
  rows: InventoryPrintRow[];
  /** What is on screen, in words ("all", "category: زيوت", ...). */
  filterLabel: string;
  /** The interface language, so the paper matches the screen. */
  locale: string;
  /** The reading direction of the interface. */
  direction: "rtl" | "ltr";
  labels: InventoryPrintLabels;
  issuedAt?: string;
}

/** The rows the screen shows, printed as the ledger they are. */
export function buildInventoryPrintHtml(payload: InventoryPrintPayload): string {
  const { rows, filterLabel, locale, direction, labels, issuedAt } = payload;
  const issued = issuedAt ?? longDayLabel(salonDayKey(new Date()));

  const totalValue = rows.reduce((sum, row) => sum + Number(row.value || 0), 0);

  const statusLabel = (status: InventoryPrintStatus): string => {
    switch (status) {
      case "out":
        return labels.statusOut;
      case "low":
        return labels.statusLow;
      case "archived":
        return labels.statusArchived;
      default:
        return labels.statusStable;
    }
  };

  const rowsHtml = rows
    .map(
      (row) =>
        `<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(
          row.sku ?? "",
        )}</td><td>${escapeHtml(row.category ?? "")}</td><td dir="ltr">${escapeHtml(
          printQty(row.quantity),
        )} ${escapeHtml(row.unitLabel)}</td><td dir="ltr">${
          row.packs == null ? "—" : escapeHtml(printQty(row.packs))
        }</td><td dir="ltr">${escapeHtml(
          printMoney(row.value),
        )}</td><td>${escapeHtml(statusLabel(row.status))}</td></tr>`,
    )
    .join("");

  const body = `<div class="stats"><div class="stat"><div class="stat-label">${escapeHtml(
    labels.totals,
  )}</div><div class="stat-value" dir="ltr">${escapeHtml(
    printQty(rows.length),
  )}</div></div><div class="stat"><div class="stat-label">${escapeHtml(
    labels.totalValue,
  )}</div><div class="stat-value" dir="ltr">${escapeHtml(
    printMoney(totalValue),
  )}</div></div></div><table><thead><tr><th>${escapeHtml(
    labels.colName,
  )}</th><th>${escapeHtml(labels.colSku)}</th><th>${escapeHtml(
    labels.colCategory,
  )}</th><th>${escapeHtml(labels.colStock)}</th><th>${escapeHtml(
    labels.colPacks,
  )}</th><th>${escapeHtml(labels.colValue)}</th><th>${escapeHtml(
    labels.colStatus,
  )}</th></tr></thead><tbody>${rowsHtml}</tbody><tfoot><tr><td colspan="6">${escapeHtml(
    labels.totals,
  )}</td><td dir="ltr">${escapeHtml(printMoney(totalValue))}</td></tr></tfoot></table><div class="sig"><div class="sig-block"><div class="sig-line">${escapeHtml(
    labels.signatureName,
  )}</div></div><div class="sig-block"><div class="sig-line">${escapeHtml(
    labels.signatureLine,
  )}</div></div></div>`;

  return buildA4Sheet({
    title: labels.title,
    meta: labels.issuedMeta(issued, filterLabel || labels.filterAll),
    body,
    locale,
    direction,
  });
}

/**
 * Prints the ledger: the shared engine carries the A4 document in a hidden
 * iframe and prints it from there.
 */
export function printInventoryDocument(payload: InventoryPrintPayload): void {
  printA4Document(buildInventoryPrintHtml(payload));
}

export interface PurchaseOrderRow {
  name: string;
  sku?: string | null;
  companyName?: string | null;
  /** Base units on the shelf right now. */
  quantity: number;
  /** The alert threshold the row fell below. */
  minQuantityAlert: number;
  /** Suggested reorder quantity in base units. */
  suggested: number;
  unitLabel: string;
  status: "low" | "out";
}

export interface PurchaseOrderLabels {
  title: string;
  issuedMeta: (date: string, filter: string) => string;
  filterAll: string;
  colName: string;
  colSku: string;
  colSupplier: string;
  colStock: string;
  colSuggested: string;
  colStatus: string;
  totals: string;
  signatureName: string;
  signatureLine: string;
  statusLow: string;
  statusOut: string;
}

export interface PurchaseOrderPayload {
  rows: PurchaseOrderRow[];
  filterLabel: string;
  locale: string;
  direction: "rtl" | "ltr";
  labels: PurchaseOrderLabels;
  issuedAt?: string;
}

/** The reorder sheet: what is short, what to order, in what quantity. */
export function buildPurchaseOrderHtml(payload: PurchaseOrderPayload): string {
  const { rows, filterLabel, locale, direction, labels, issuedAt } = payload;
  const issued = issuedAt ?? longDayLabel(salonDayKey(new Date()));
  const totalSuggested = rows.reduce((sum, row) => sum + Number(row.suggested || 0), 0);

  const rowsHtml = rows
    .map(
      (row) =>
        `<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(
          row.sku ?? "",
        )}</td><td>${escapeHtml(row.companyName ?? "")}</td><td dir="ltr">${escapeHtml(
          printQty(row.quantity),
        )} ${escapeHtml(row.unitLabel)}</td><td dir="ltr">${escapeHtml(
          printQty(row.suggested),
        )} ${escapeHtml(row.unitLabel)}</td><td>${
          row.status === "out" ? escapeHtml(labels.statusOut) : escapeHtml(labels.statusLow)
        }</td></tr>`,
    )
    .join("");

  const body = `<div class="stats"><div class="stat"><div class="stat-label">${escapeHtml(
    labels.totals,
  )}</div><div class="stat-value" dir="ltr">${escapeHtml(
    printQty(rows.length),
  )}</div></div><div class="stat"><div class="stat-label">${escapeHtml(
    labels.colSuggested,
  )}</div><div class="stat-value" dir="ltr">${escapeHtml(
    printQty(totalSuggested),
  )}</div></div></div><table><thead><tr><th>${escapeHtml(
    labels.colName,
  )}</th><th>${escapeHtml(labels.colSku)}</th><th>${escapeHtml(
    labels.colSupplier,
  )}</th><th>${escapeHtml(labels.colStock)}</th><th>${escapeHtml(
    labels.colSuggested,
  )}</th><th>${escapeHtml(labels.colStatus)}</th></tr></thead><tbody>${rowsHtml}</tbody></table><div class="sig"><div class="sig-block"><div class="sig-line">${escapeHtml(
    labels.signatureName,
  )}</div></div><div class="sig-block"><div class="sig-line">${escapeHtml(
    labels.signatureLine,
  )}</div></div></div>`;

  return buildA4Sheet({
    title: labels.title,
    meta: labels.issuedMeta(issued, filterLabel || labels.filterAll),
    body,
    locale,
    direction,
  });
}

/** Prints the reorder sheet through the shared A4 engine. */
export function printPurchaseOrderDocument(payload: PurchaseOrderPayload): void {
  printA4Document(buildPurchaseOrderHtml(payload));
}
